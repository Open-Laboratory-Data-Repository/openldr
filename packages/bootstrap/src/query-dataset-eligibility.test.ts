import { describe, expect, it } from 'vitest';
import { queryDatasetEligibility } from './query-dataset-eligibility';

const q = (over: Partial<{ id: string; connectorId: string; params: unknown[] }> = {}) => ({ id: 'cq_1', connectorId: 'wh', params: [] as unknown[], ...over });
const ctx = (over: Partial<Parameters<typeof queryDatasetEligibility>[1]> = {}) => ({
  warehouseConnectorId: 'wh', engine: 'postgres' as const, packQueryIds: new Set<string>(), centralQueryIds: new Set<string>(), builtinQueryIds: new Set<string>(), ...over,
});

describe('which saved queries may become a dataset', () => {
  it('a_query_a_person_made_on_the_warehouse_with_no_parameters_may', () => {
    expect(queryDatasetEligibility(q(), ctx())).toEqual({ ok: true });
  });
  it('refuses_on_a_warehouse_that_is_not_postgres_first', () => {
    expect(queryDatasetEligibility(q({ params: [{ name: 'from' }] }), ctx({ engine: 'mssql' }))).toEqual({ ok: false, reason: 'engine' });
  });
  it('refuses_a_query_from_central', () => {
    expect(queryDatasetEligibility(q(), ctx({ centralQueryIds: new Set(['cq_1']) }))).toEqual({ ok: false, reason: 'central' });
  });
  it('refuses_a_query_from_a_pack', () => {
    expect(queryDatasetEligibility(q(), ctx({ packQueryIds: new Set(['cq_1']) }))).toEqual({ ok: false, reason: 'pack' });
  });
  it('refuses_a_query_on_another_connector_or_when_there_is_no_warehouse_connector', () => {
    expect(queryDatasetEligibility(q({ connectorId: 'mssql-src' }), ctx())).toEqual({ ok: false, reason: 'connector' });
    expect(queryDatasetEligibility(q(), ctx({ warehouseConnectorId: null }))).toEqual({ ok: false, reason: 'connector' });
  });
  it('refuses_a_query_with_parameters_last', () => {
    expect(queryDatasetEligibility(q({ params: [{ name: 'from' }] }), ctx())).toEqual({ ok: false, reason: 'parameters' });
  });
});

describe('a built-in query cannot become a dataset (final review)', () => {
  it('refuses_a_query_the_install_ships_because_an_upgrade_rewrites_its_sql', () => {
    expect(queryDatasetEligibility(q({ id: 'q-facilities' }), ctx({ builtinQueryIds: new Set(['q-facilities']) }))).toEqual({ ok: false, reason: 'builtin' });
  });
});
