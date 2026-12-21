import { Kysely } from 'kysely';
import { createEventBus } from '@openldr/adapter-event-bus';
import type { Config } from '@openldr/config';
import { createLogger } from '@openldr/core';
import {
  createInternalDb,
  createFhirStore,
  createMigrator,
  persistResources,
  createAppSettingsStore,
  referenceCapture,
  internalMigrations,
  externalMigrations,
  type ExternalSchema,
  type Provenance,
  createJobInterruptionStore, type JobInterruptionStore,
  createRoleStore,
} from '@openldr/db';
import { capabilityBackfillEvents, createCapabilityCatalog, createPluginPermissionSync } from './capability-catalog';
import { recordAuditEvent } from './record-audit';
import { createValidationStrictness } from './validation-settings';
import {
  acceptPayload,
  handleIngestEvent,
  defaultConverters,
  createBatchStore,
  registryResolver,
  chainResolvers,
  sweepStuckBatches,
  type AcceptInput,
  type BatchStore,
  type Converter,
} from '@openldr/ingest';
import { createPluginStore, type PluginRuntime } from '@openldr/plugins';

/** Three event leases: a batch this quiet with no live event has no delivery left to carry it on. */
const STUCK_BATCH_MS = 15 * 60_000;
const STUCK_SWEEP_EVERY_MS = 60_000;
import { createAuditStore, safeRecord } from '@openldr/audit';
import { createPluginRegistry } from './plugin-registry';
import type { EventingPort } from '@openldr/ports';
import { selectTargetStore } from './target-store';
import { createBlobFromConfig } from './s3-config';

export interface IngestContext {
  accept(input: AcceptInput): Promise<{ batchId: string; blobKey: string }>;
  drain(): Promise<{ processed: number; failed: number }>;
  startWorker(): { stop(): Promise<void> };
  batches: BatchStore;
  /** Each batch's recorded interruptions (design 2026-11-18-interrupted-jobs). */
  jobInterruptions: JobInterruptionStore;
  plugins: PluginRuntime;
  eventing: EventingPort;
  republish(batch: { batch_id: string; blob_key: string; source: string | null; converter: string; config?: Record<string, string> | null }): Promise<void>;
  queueStats(): Promise<Record<string, number>>;
  migrateAll(): Promise<void>;
  close(): Promise<void>;
}

export async function createIngestContext(cfg: Config): Promise<IngestContext> {
  const logger = createLogger({ level: cfg.LOG_LEVEL });
  const internal = createInternalDb(cfg.INTERNAL_DATABASE_URL);
  const { store: externalStore, engine } = selectTargetStore(cfg);
  const externalDb = externalStore.db as unknown as Kysely<ExternalSchema>;
  const blob = createBlobFromConfig(cfg);
  const eventing = createEventBus({ url: cfg.INTERNAL_DATABASE_URL });

  const fhirStore = createFhirStore(internal.db);
  const appSettings = createAppSettingsStore(internal.db, referenceCapture);
  const validationStrictness = createValidationStrictness(appSettings);
  const persist = async (resources: unknown[], provenance: Provenance) =>
    persistResources({ fhirStore, logger }, resources, provenance, {
      level: await validationStrictness.get(),
      resolveServiceRequest: (id: string) => fhirStore.exists('ServiceRequest', id),
    });
  const converters = defaultConverters();
  const batches = createBatchStore(internal.db);
  const jobInterruptions = createJobInterruptionStore(internal.db);
  const audit = createAuditStore(internal.db);

  // The CLI installs, updates, enables and rolls back plugins through this context, so the
  // Administrator gets an installed plugin's permissions here too, as in the app context (ruling
  // 4). Without it a CLI install left lab_admin without them, and the plugin's page hidden from
  // the admin, until the server next booted.
  const capabilityCatalog = createCapabilityCatalog({ plugins: createPluginStore(internal.db), logger });
  const roles = createRoleStore(internal.db, { catalogKeys: () => capabilityCatalog.keys() });
  const permissionSync = createPluginPermissionSync({
    catalog: capabilityCatalog,
    roles,
    record: async (actorName, granted) => {
      for (const details of capabilityBackfillEvents(granted)) {
        await recordAuditEvent({ audit, logger }, { actorType: 'system', actorId: null, actorName }, details);
      }
    },
  });
  const plugins = createPluginRegistry({
    blob, internalDb: internal.db, logger, audit, devAllowUnsigned: cfg.MARKETPLACE_DEV_ALLOW_UNSIGNED,
    onChange: permissionSync.onChange,
  });

  const pluginResolver = { resolve: (id: string): Promise<Converter | undefined> => plugins.load(id) };
  const resolver = chainResolvers(registryResolver(converters), pluginResolver);

  await eventing.subscribe('ingest.received', (event) =>
    handleIngestEvent(
      {
        blob, persist, resolver, batches, logger,
        interruptions: { store: jobInterruptions, now: () => new Date() },
        audit: (e) => safeRecord(audit, logger, e),
        onBatchDone: (info) => eventing.publish({ type: 'ingest.batch.done', payload: info }),
      },
      event,
    ),
  );

  const internalMigrator = createMigrator(internal.db, internalMigrations);
  const externalMigrator = createMigrator(externalDb, externalMigrations(engine));
  let closePromise: Promise<void> | undefined;

  return {
    accept: (input) => acceptPayload({ blob, eventing, batches, logger }, input),
    drain: () => eventing.drain(),
    startWorker: () => {
      const worker = eventing.startWorker();
      // A batch whose event ran out of attempts is marked interrupted, so it does not sit at
      // processing for ever (design 2026-11-18-interrupted-jobs, review R9).
      const sweep = () => {
        void sweepStuckBatches({ batches, interruptions: jobInterruptions, olderThanMs: STUCK_BATCH_MS })
          .then((n) => { if (n > 0) logger.warn({ count: n }, 'ingest batches marked interrupted after their event ran out of attempts'); })
          .catch(() => undefined);
      };
      sweep();
      const timer = setInterval(sweep, STUCK_SWEEP_EVERY_MS);
      timer.unref?.();
      return { async stop() { clearInterval(timer); await worker.stop(); } };
    },
    batches,
    jobInterruptions,
    eventing,
    plugins,
    async republish(batch) {
      await eventing.publish({ type: 'ingest.received', payload: { batchId: batch.batch_id, blobKey: batch.blob_key, source: batch.source ?? 'cli', converter: batch.converter, config: batch.config ?? null } });
    },
    queueStats: () => eventing.stats(),
    async migrateAll() {
      await internalMigrator.migrateToLatest();
      await externalMigrator.migrateToLatest();
    },
    close() {
      closePromise ??= (async () => {
        await eventing.close();
        await Promise.allSettled([internal.close(), externalStore.close()]);
      })();
      return closePromise;
    },
  };
}
