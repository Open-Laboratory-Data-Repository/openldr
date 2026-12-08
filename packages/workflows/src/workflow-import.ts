import { isSecretRef, mapSecretFields } from './secret-fields';

/** The create body studio sends when a workflow file is imported. */
export interface WorkflowCreateInput {
  id: string;
  name: string;
  description: string | null;
  definition: { nodes: unknown[]; edges: unknown[] };
  enabled: boolean;
  createdBy: null;
}

function isImportable(value: unknown): value is { name: string; description?: string | null; enabled?: boolean; definition: { nodes: unknown[]; edges: unknown[] } } {
  if (!value || typeof value !== 'object') return false;
  const v = value as { name?: unknown; definition?: unknown };
  if (typeof v.name !== 'string') return false;
  const def = v.definition as { nodes?: unknown; edges?: unknown } | undefined;
  return !!def && Array.isArray(def.nodes) && Array.isArray(def.edges);
}

/**
 * Reshape a parsed workflow file into the create body, or null when the file has no name or no
 * definition with nodes and edges arrays. A file that omits `enabled` imports enabled.
 */
export function workflowCreateFromImport(raw: unknown, id: string): WorkflowCreateInput | null {
  if (!isImportable(raw)) return null;
  return {
    id,
    name: raw.name,
    description: raw.description ?? null,
    definition: raw.definition,
    enabled: raw.enabled ?? true,
    createdBy: null,
  };
}

/**
 * Drop every stored-secret reference (`{ secretRef }`) from a definition read from a file. A
 * reference names a row of the workflow it was exported from, so an imported copy would use, and
 * lose, that workflow's secret. Plaintext secrets stay and are sealed on save. Studio's Import and
 * `openldr workflows import` both call this. Returns the fields dropped, as `<nodeId>.data.secret`.
 */
export function dropSecretRefs<T>(definition: T): { definition: T; dropped: string[] } {
  const dropped: string[] = [];
  const out = mapSecretFields(definition, (f) => { if (isSecretRef(f.value)) { dropped.push(f.path); f.set(undefined); } }) as T;
  return { definition: out, dropped };
}

/** What kinds of secret a list of dropped fields held, in plain words, for the import message. */
export function droppedSecretKinds(dropped: string[]): string[] {
  const kinds: string[] = [];
  if (dropped.some((p) => p.endsWith('.data.secret'))) kinds.push('webhook secret');
  if (dropped.some((p) => p.endsWith('.data.config.headers'))) kinds.push('HTTP auth headers');
  return kinds;
}

/**
 * The create body for an imported file, with stored-secret references dropped. When any were
 * dropped the workflow is imported disabled, so a schedule or listener does not start without the
 * credentials it needs. Null when the file has no name or no definition, as workflowCreateFromImport.
 */
export function workflowImportWithoutSecrets(raw: unknown, id: string): { input: WorkflowCreateInput; dropped: string[] } | null {
  const input = workflowCreateFromImport(raw, id);
  if (!input) return null;
  const { definition, dropped } = dropSecretRefs(input.definition);
  return { input: { ...input, definition, enabled: dropped.length > 0 ? false : input.enabled }, dropped };
}
