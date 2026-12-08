import { z } from 'zod';
import type { Questionnaire } from 'fhir/r4';
import { fromQuestionnaire } from './from-questionnaire';

// Publish and the questionnaire export walk `fields` and `sections`, so a schema without both
// lists answered 500 later (demo.4 item 2). Only the lists are checked, not each field: the
// studio fills a field's missing keys when it loads a form (builderModel.ts), and older stored
// forms rely on that.
const formSchemaInput = z
  .object({
    fields: z.array(z.record(z.unknown())),
    sections: z.array(z.record(z.unknown())),
  })
  .passthrough();

/** The body the server accepts to create or update a form. */
export const FormCreateInputSchema = z.object({
  name: z.string().min(1),
  versionLabel: z.string().nullish(),
  fhirResourceType: z.string().nullish(),
  fhirVersion: z.string().nullish(),
  fhirProfileUrl: z.string().nullish(),
  facilityId: z.string().nullish(),
  status: z.string().optional(),
  active: z.boolean().optional(),
  schema: formSchemaInput,
  targetPages: z.array(z.string()).nullish(),
});

/** The create body built from an imported form file. */
export interface FormImportInput {
  name: string;
  versionLabel: string | null;
  fhirResourceType: string | null;
  targetPages: string[];
  schema: unknown;
}

function isQuestionnaire(value: unknown): value is Questionnaire {
  return !!value && typeof value === 'object' && (value as { resourceType?: unknown }).resourceType === 'Questionnaire';
}

/** A Questionnaire file Import cannot read. Studio and the CLI show it as a refused file. */
export class FormImportError extends Error {
  constructor(message = 'This Questionnaire cannot be read: its items or extensions are not in the shape Export writes.') {
    super(message);
    this.name = 'FormImportError';
  }
}

/** The lists fromQuestionnaire walks: items (and their nested items) with a text linkId, and
 *  extensions, each a list when present. */
function hasReadableItems(value: unknown): boolean {
  const listOrAbsent = (v: unknown) => v === undefined || Array.isArray(v);
  const itemOk = (it: unknown): boolean => {
    if (!it || typeof it !== 'object') return false;
    const i = it as { linkId?: unknown; item?: unknown; extension?: unknown; answerOption?: unknown };
    return typeof i.linkId === 'string' && listOrAbsent(i.extension) && listOrAbsent(i.answerOption)
      && listOrAbsent(i.item) && ((i.item as unknown[] | undefined) ?? []).every(itemOk);
  };
  const q = value as { item?: unknown; extension?: unknown };
  return listOrAbsent(q.extension) && listOrAbsent(q.item) && ((q.item as unknown[] | undefined) ?? []).every(itemOk);
}

function isImportableSchema(value: unknown): value is { name: string; fhirResourceType?: string | null; versionLabel?: string | null; targetPages?: string[] | null } {
  if (!value || typeof value !== 'object') return false;
  return typeof (value as { name?: unknown }).name === 'string';
}

/**
 * Reshape a parsed form file into the create body, or null when the file has no name. A
 * Questionnaire that is not in the shape Export writes throws FormImportError. The whole
 * file becomes the schema. A file without a `targetPages` list targets the Forms page. Studio's
 * Import and `openldr forms import` both use it, so a file imports the same way in each.
 */
export function formCreateFromImport(raw: unknown): FormImportInput | null {
  // I7 of the Dec 8 CLI run: Export saves a FHIR Questionnaire, so Import takes that file too. It is
  // named after its title, else its name. A Questionnaire carries no target pages: it targets Forms.
  if (isQuestionnaire(raw)) {
    const name = [raw.title, raw.name].find((n): n is string => typeof n === 'string' && n.trim() !== '');
    if (!name) return null;
    if (!hasReadableItems(raw)) throw new FormImportError();
    let parsed: ReturnType<typeof fromQuestionnaire>;
    try {
      parsed = fromQuestionnaire(raw);
    } catch {
      // A JSON extension (cardinality, visibility) that does not parse.
      throw new FormImportError();
    }
    const schema = { ...parsed, name: name.trim() };
    return { name: schema.name, versionLabel: schema.versionLabel ?? null, fhirResourceType: schema.fhirResourceType ?? null, targetPages: ['forms'], schema };
  }
  if (!isImportableSchema(raw)) return null;
  return {
    name: raw.name,
    versionLabel: raw.versionLabel ?? null,
    fhirResourceType: raw.fhirResourceType ?? null,
    targetPages: Array.isArray(raw.targetPages) ? raw.targetPages : ['forms'],
    schema: raw,
  };
}
