import { describe, it, expect } from 'vitest';
import { parseSiteJob, parseJobResult, SITE_JOBS_MAX_OPEN } from './site-job';

const ID = '7f0b2c1e-3a4d-4b5c-8d9e-0f1a2b3c4d5e';
const job = (over: Record<string, unknown> = {}) => ({
  id: ID, kind: 'add_user', username: 'ana', role: 'lab-technician', name: 'Ana M', email: 'ana@example.org',
  requestedBy: 'it-admin', requestedAt: '2026-11-30T12:00:00.000Z', ...over,
});
const result = (over: Record<string, unknown> = {}) => ({
  jobId: ID, outcome: 'done', by: 'site-admin', at: '2026-11-30T13:00:00.000Z', error: null, temporaryPassword: 'Abc23defGhj45kmn', ...over,
});

describe('parseSiteJob', () => {
  it('reads a job of each kind', () => {
    expect(parseSiteJob(job())).toEqual(job());
    expect(parseSiteJob(job({ kind: 'disable_user', role: null, name: null, email: null }))).toMatchObject({ kind: 'disable_user', role: null });
    expect(parseSiteJob(job({ kind: 'reset_password', role: null, name: null, email: null }))).toMatchObject({ kind: 'reset_password' });
  });

  it('add_user needs a role; the other kinds take no role, name or email', () => {
    expect(parseSiteJob(job({ role: null }))).toBeNull();
    expect(parseSiteJob(job({ kind: 'disable_user', name: null, email: null }))).toBeNull();
    expect(parseSiteJob(job({ kind: 'reset_password', role: null, name: 'x', email: null }))).toBeNull();
  });

  it('an add_user with no name or email is fine', () => {
    expect(parseSiteJob(job({ name: null, email: null }))).toMatchObject({ name: null, email: null });
  });

  it('refuses a bad username', () => {
    expect(parseSiteJob(job({ username: '' }))).toBeNull();
    expect(parseSiteJob(job({ username: 'a\nb' }))).toBeNull();
    expect(parseSiteJob(job({ username: 'a‮b' }))).toBeNull();
    expect(parseSiteJob(job({ username: 'x'.repeat(101) }))).toBeNull();
    expect(parseSiteJob(job({ username: ' ana' }))).toBeNull();
    expect(parseSiteJob(job({ username: 'x'.repeat(100) }))).not.toBeNull();
  });

  it('refuses an id that is not a UUID, an unknown kind, a bad time and long fields', () => {
    expect(parseSiteJob(job({ id: 'job-1' }))).toBeNull();
    expect(parseSiteJob(job({ kind: 'delete_user' }))).toBeNull();
    expect(parseSiteJob(job({ requestedAt: 'yesterday' }))).toBeNull();
    expect(parseSiteJob(job({ name: 'x'.repeat(201) }))).toBeNull();
    expect(parseSiteJob(job({ role: 'x'.repeat(101) }))).toBeNull();
    expect(parseSiteJob('nope')).toBeNull();
  });

  it('reads an id in any case as lowercase, as Postgres returns it', () => {
    expect(parseSiteJob(job({ id: ID.toUpperCase() }))!.id).toBe(ID);
    expect(parseJobResult(result({ jobId: ID.toUpperCase() }))!.jobId).toBe(ID);
  });

  it('holds at most 50 open jobs per site', () => {
    expect(SITE_JOBS_MAX_OPEN).toBe(50);
  });
});

describe('parseJobResult', () => {
  it('reads done, declined and failed', () => {
    expect(parseJobResult(result())).toEqual({ ...result(), note: null });
    expect(parseJobResult(result({ outcome: 'done', temporaryPassword: null }))).toMatchObject({ temporaryPassword: null });
    expect(parseJobResult(result({ outcome: 'declined', temporaryPassword: null }))).toMatchObject({ outcome: 'declined' });
    expect(parseJobResult(result({ outcome: 'failed', error: 'no role lab-technician at this site', temporaryPassword: null }))).toMatchObject({ outcome: 'failed' });
  });

  it('a password only on done, an error only on failed', () => {
    expect(parseJobResult(result({ outcome: 'declined' }))).toBeNull();
    expect(parseJobResult(result({ outcome: 'failed', error: 'x' }))).toBeNull();
    expect(parseJobResult(result({ error: 'x' }))).toBeNull();
    expect(parseJobResult(result({ outcome: 'failed', error: null, temporaryPassword: null }))).toBeNull();
  });

  it('a note only on done, for a partial outcome; older senders without one read as null', () => {
    expect(parseJobResult(result({ note: 'signed out failed: provider unreachable' }))).toMatchObject({ note: 'signed out failed: provider unreachable' });
    expect(parseJobResult(result())).toMatchObject({ note: null });
    expect(parseJobResult(result({ outcome: 'failed', error: 'x', temporaryPassword: null, note: 'y' }))).toBeNull();
    expect(parseJobResult(result({ note: 'x'.repeat(2001) }))).toBeNull();
  });

  it('refuses an error over 2000 characters and a bad time or id', () => {
    expect(parseJobResult(result({ outcome: 'failed', error: 'x'.repeat(2001), temporaryPassword: null }))).toBeNull();
    expect(parseJobResult(result({ at: '0' }))).toBeNull();
    expect(parseJobResult(result({ jobId: 'x' }))).toBeNull();
    expect(parseJobResult(result({ temporaryPassword: '' }))).toBeNull();
  });
});
