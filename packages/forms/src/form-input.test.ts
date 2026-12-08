import { describe, expect, it } from 'vitest'
import { FormImportError, formCreateFromImport } from './form-input'
import { toQuestionnaire } from './to-questionnaire'
import { makeField, makeSchema } from './__fixtures__/forms'
import type { FormSchema } from './schema/form-schema'

// I7 of the Dec 8 CLI run: Export saves the form as a FHIR Questionnaire, and Import refused that
// same file ("Import JSON must include a name field").

const form = makeSchema({
  id: 'req',
  name: 'Example request form',
  fhirResourceType: 'ServiceRequest',
  fields: [
    makeField({ id: 'num', displayLabel: 'Requisition', fieldType: 'text', order: 0 }),
    makeField({ id: 'tests', displayLabel: 'Tests', fieldType: 'reference', order: 1, entriesList: true }),
  ],
})

describe('formCreateFromImport', () => {
  it('takes the Questionnaire file that Export saves, named after its title', () => {
    const input = formCreateFromImport(JSON.parse(JSON.stringify(toQuestionnaire(form))))
    expect(input).not.toBeNull()
    expect(input!.name).toBe('Example request form')
    expect(input!.fhirResourceType).toBe('ServiceRequest')
    expect(input!.targetPages).toEqual(['forms'])
    const fields = (input!.schema as FormSchema).fields.map((f) => [f.id, f.displayLabel, f.fieldType, f.entriesList ?? false])
    expect(fields).toEqual(form.fields.map((f) => [f.id, f.displayLabel, f.fieldType, f.entriesList ?? false]))
  })

  it('uses the Questionnaire name when it has no title', () => {
    const q = { ...toQuestionnaire(form), title: undefined, name: 'ExampleForm' }
    const input = formCreateFromImport(JSON.parse(JSON.stringify(q)))!
    expect(input.name).toBe('ExampleForm')
    expect((input.schema as FormSchema).fields.map((f) => f.id)).toEqual(['num', 'tests'])
  })

  it('refuses a Questionnaire with neither a title nor a name', () => {
    const q = { ...toQuestionnaire(form), title: undefined }
    expect(formCreateFromImport(JSON.parse(JSON.stringify(q)))).toBeNull()
    expect(formCreateFromImport({ resourceType: 'Questionnaire', title: '  ' })).toBeNull()
  })

  it('refuses a malformed Questionnaire with a FormImportError, not a crash', () => {
    // Codex review of Task 5: fromQuestionnaire expects lists and parses JSON extensions.
    const notAList = { resourceType: 'Questionnaire', title: 'Broken', item: 'not a list' }
    const badExtension = {
      resourceType: 'Questionnaire', title: 'Broken',
      item: [{ linkId: 'a', type: 'string', text: 'A', extension: [{ url: 'urn:corlix:questionnaire:cardinality', valueString: '{ not json' }] }],
    }
    for (const q of [notAList, badExtension]) {
      expect(() => formCreateFromImport(q)).toThrow(FormImportError)
    }
  })

  it('imports a .form.json definition as before', () => {
    const input = formCreateFromImport({ ...form, targetPages: ['lab'] })
    expect(input).toEqual({ name: 'Example request form', versionLabel: null, fhirResourceType: 'ServiceRequest', targetPages: ['lab'], schema: { ...form, targetPages: ['lab'] } })
    expect(formCreateFromImport({ fields: [] })).toBeNull()
  })
})
