import { z } from 'zod';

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

function isImportableSchema(value: unknown): value is { name: string; fhirResourceType?: string | null; versionLabel?: string | null; targetPages?: string[] | null } {
  if (!value || typeof value !== 'object') return false;
  return typeof (value as { name?: unknown }).name === 'string';
}

/**
 * Reshape a parsed form file into the create body, or null when the file has no name. The whole
 * file becomes the schema. A file without a `targetPages` list targets the Forms page. Studio's
 * Import and `openldr forms import` both use it, so a file imports the same way in each.
 */
export function formCreateFromImport(raw: unknown): FormImportInput | null {
  if (!isImportableSchema(raw)) return null;
  return {
    name: raw.name,
    versionLabel: raw.versionLabel ?? null,
    fhirResourceType: raw.fhirResourceType ?? null,
    targetPages: Array.isArray(raw.targetPages) ? raw.targetPages : ['forms'],
    schema: raw,
  };
}
