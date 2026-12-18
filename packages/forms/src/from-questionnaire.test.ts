import { describe, it, expect } from 'vitest'
import type { Questionnaire, ValueSet } from 'fhir/r4'
import { fromQuestionnaire } from './from-questionnaire'
import { EXT_CORLIX_FIELD_TYPE } from './extensions'

describe('fromQuestionnaire — parsing', () => {
  it('reconstructs schema identity and status', () => {
    const q: Questionnaire = {
      resourceType: 'Questionnaire',
      id: 'form-9',
      title: 'Screening',
      status: 'active',
    }
    const model = fromQuestionnaire(q)
    expect(model.id).toBe('form-9')
    expect(model.name).toBe('Screening')
    expect(model.status).toBe('published') // active → published
  })

  it('reconstructs a scalar field with defaults', () => {
    const q: Questionnaire = {
      resourceType: 'Questionnaire',
      id: 'f',
      title: 'F',
      status: 'draft',
      item: [{ linkId: 'a', text: 'Age', type: 'decimal' }],
    }
    const f = fromQuestionnaire(q).fields[0]
    expect(f.id).toBe('a')
    expect(f.displayLabel).toBe('Age')
    expect(f.fieldType).toBe('number') // decimal → number
    expect(f.required).toBe(false)
    expect(f.enabled).toBe(true)
    expect(f.order).toBe(0)
    expect(f.fhirPath).toBeNull()
    expect(f.cardinality).toEqual({ min: 0, max: '1' })
  })

  it('restores the original field type from the Corlix extension', () => {
    const q: Questionnaire = {
      resourceType: 'Questionnaire',
      id: 'f',
      title: 'F',
      status: 'draft',
      item: [
        {
          linkId: 'p',
          text: 'Phone',
          type: 'string',
          extension: [{ url: EXT_CORLIX_FIELD_TYPE, valueString: 'phone' }],
        },
      ],
    }
    expect(fromQuestionnaire(q).fields[0].fieldType).toBe('phone')
  })
})

describe('fromQuestionnaire — contained value sets', () => {
  // `openldr forms export` puts each list's codes in a contained ValueSet and points the item at it
  // with "#id", as FHIR asks for a contained resource. Import must read the list's own url back.
  it('reads answerValueSet "#id" as the contained ValueSet url', () => {
    const q: Questionnaire = {
      resourceType: 'Questionnaire',
      id: 'f',
      title: 'F',
      status: 'draft',
      contained: [{
        resourceType: 'ValueSet', id: 'vs-1', url: 'urn:openldr:valueset:country', status: 'active',
        expansion: { timestamp: '2026-12-18T00:00:00Z', total: 1, contains: [{ system: 'urn:iso:std:iso:3166', code: 'TZA', display: 'Tanzania' }] },
      } as ValueSet],
      item: [
        { linkId: 'country', text: 'Country', type: 'string', answerValueSet: '#vs-1' },
        { linkId: 'other', text: 'Other', type: 'string', answerValueSet: '#nope' },
      ],
    }
    const fields = fromQuestionnaire(q).fields
    expect(fields[0].valueSetUrl).toBe('urn:openldr:valueset:country')
    expect(fields[0].valueSetOptions).toBeUndefined()
    // A "#id" with no contained ValueSet behind it is kept as written.
    expect(fields[1].valueSetUrl).toBe('#nope')
  })
})
