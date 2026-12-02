import { describe, expect, it } from 'vitest';
import type { AppSettingRecord, AppSettingStore } from '@openldr/db';
import { getSyncConfig, setSyncConfig, readSigningKeys, setSyncIntervalOnly } from './sync-settings';

function fakeStore(initial: Record<string, string> = {}): AppSettingStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async get(key: string): Promise<AppSettingRecord | null> {
      const value = data.get(key);
      return value == null ? null : { key, value, updatedAt: new Date(0), updatedBy: null };
    },
    async getAll() {
      return [...data.entries()].map(([key, value]) => ({ key, value, updatedAt: new Date(0), updatedBy: null }));
    },
    async set(key: string, value: string) {
      data.set(key, value);
    },
  };
}

const encrypt = (plain: string) => `enc:${plain}`;

const fullInput = {
  enabled: true,
  mode: 'push' as const,
  centralUrl: 'https://central.example.org',
  siteId: 'lab-01',
  oidcIssuer: 'https://auth.example.org',
  clientId: 'lab-client',
  clientSecret: 's3cr3t',
  intervalMinutes: 30,
};

describe('sync settings (discrete keys)', () => {
  it('returns disabled defaults when nothing is stored', async () => {
    expect(await getSyncConfig(fakeStore())).toEqual({
      enabled: false,
      mode: 'bidirectional',
      centralUrl: '',
      siteId: '',
      oidcIssuer: '',
      clientId: '',
      clientSecretSet: false,
      intervalMinutes: 15,
      liveLink: false,
      signingKeySet: false,
      centralPublicKey: '',
    });
  });

  it('round-trips liveLink, and a save without it keeps the stored value', async () => {
    const store = fakeStore();
    await setSyncConfig(store, { ...fullInput, liveLink: true }, 'tester', encrypt);
    expect(store.data.get('sync.live_link')).toBe('true');
    expect((await getSyncConfig(store)).liveLink).toBe(true);
    await setSyncConfig(store, fullInput, 'tester', encrypt);
    expect((await getSyncConfig(store)).liveLink).toBe(true);
    await setSyncConfig(store, { ...fullInput, liveLink: false }, 'tester', encrypt);
    expect((await getSyncConfig(store)).liveLink).toBe(false);
  });

  it('writes all seven non-secret discrete keys + the encrypted secret, never the plaintext', async () => {
    const store = fakeStore();
    const view = await setSyncConfig(store, fullInput, 'tester', encrypt);

    expect(store.data.get('sync.enabled')).toBe('true');
    expect(store.data.get('sync.mode')).toBe('push');
    expect(store.data.get('sync.central_url')).toBe('https://central.example.org');
    expect(store.data.get('sync.site_id')).toBe('lab-01');
    expect(store.data.get('sync.oidc_issuer')).toBe('https://auth.example.org');
    expect(store.data.get('sync.client_id')).toBe('lab-client');
    expect(store.data.get('sync.interval_minutes')).toBe('30');
    // secret is sealed, never plaintext
    expect(store.data.get('sync.client_secret')).toBe('enc:s3cr3t');
    expect(store.data.get('sync.client_secret')).not.toContain('s3cr3t'.padStart(7));

    // the returned view carries clientSecretSet, never the value
    expect(view.clientSecretSet).toBe(true);
    expect(view).not.toHaveProperty('clientSecret');
    expect(JSON.stringify(view)).not.toContain('s3cr3t');
    expect(JSON.stringify(view)).not.toContain('enc:s3cr3t');
  });

  it('preserves an existing secret when clientSecret is absent', async () => {
    const store = fakeStore({ 'sync.client_secret': 'enc:old-secret' });
    const { clientSecret: _omit, ...noSecret } = fullInput;
    const view = await setSyncConfig(store, noSecret, 'tester', encrypt);
    expect(store.data.get('sync.client_secret')).toBe('enc:old-secret');
    expect(view.clientSecretSet).toBe(true);
  });

  it('preserves an existing secret when clientSecret is blank', async () => {
    const store = fakeStore({ 'sync.client_secret': 'enc:old-secret' });
    const view = await setSyncConfig(store, { ...fullInput, clientSecret: '' }, 'tester', encrypt);
    expect(store.data.get('sync.client_secret')).toBe('enc:old-secret');
    expect(view.clientSecretSet).toBe(true);
  });

  it('getSyncConfig reflects secret presence but never returns the value', async () => {
    const store = fakeStore({ 'sync.client_secret': 'enc:whatever' });
    const view = await getSyncConfig(store);
    expect(view.clientSecretSet).toBe(true);
    expect(JSON.stringify(view)).not.toContain('whatever');
  });

  it('round-trips the non-secret fields through get', async () => {
    const store = fakeStore();
    await setSyncConfig(store, fullInput, 'tester', encrypt);
    const view = await getSyncConfig(store);
    expect(view).toEqual({
      enabled: true,
      mode: 'push',
      centralUrl: 'https://central.example.org',
      siteId: 'lab-01',
      oidcIssuer: 'https://auth.example.org',
      clientId: 'lab-client',
      clientSecretSet: true,
      intervalMinutes: 30,
      liveLink: false,
      signingKeySet: false,
      centralPublicKey: '',
    });
  });

  it('rejects enabling sync without required credentials', async () => {
    await expect(
      setSyncConfig(fakeStore(), { enabled: true, centralUrl: '', siteId: 'lab-01' }, 'tester', encrypt),
    ).rejects.toThrow();
  });

  it('rejects a non-http central URL', async () => {
    await expect(
      setSyncConfig(fakeStore(), { centralUrl: 'ftp://nope' }, 'tester', encrypt),
    ).rejects.toThrow();
  });

  it('rejects a non-http oidc issuer', async () => {
    await expect(
      setSyncConfig(fakeStore(), { oidcIssuer: 'ftp://nope' }, 'tester', encrypt),
    ).rejects.toThrow();
  });

  it('encrypts the signing private key + write-only in the view, and round-trips the public key', async () => {
    const store = fakeStore();
    const view = await setSyncConfig(
      store,
      { ...fullInput, signingPrivateKey: 'priv-der-hex', centralPublicKey: 'pub-der-hex' },
      'tester',
      encrypt,
    );
    // Private key sealed (passed through the injected encrypt), never stored raw.
    expect(store.data.get('sync.signing_private_key')).toBe('enc:priv-der-hex');
    // Public key stored plaintext (it is not a secret).
    expect(store.data.get('sync.central_public_key')).toBe('pub-der-hex');
    // View: boolean only for the private key, readable value for the public key.
    expect(view.signingKeySet).toBe(true);
    expect(view.centralPublicKey).toBe('pub-der-hex');
    expect(view).not.toHaveProperty('signingPrivateKey');
    expect(JSON.stringify(view)).not.toContain('priv-der-hex');
    expect(JSON.stringify(view)).not.toContain('enc:priv-der-hex');
  });

  it('preserves an existing signing private key when signingPrivateKey is absent or blank', async () => {
    const store = fakeStore({ 'sync.signing_private_key': 'enc:old-priv' });
    // Absent.
    await setSyncConfig(store, fullInput, 'tester', encrypt);
    expect(store.data.get('sync.signing_private_key')).toBe('enc:old-priv');
    // Blank.
    const view = await setSyncConfig(store, { ...fullInput, signingPrivateKey: '' }, 'tester', encrypt);
    expect(store.data.get('sync.signing_private_key')).toBe('enc:old-priv');
    expect(view.signingKeySet).toBe(true);
  });

  it('preserves the pinned central public key when centralPublicKey is absent (unrelated save)', async () => {
    const store = fakeStore({ 'sync.central_public_key': 'pinned-pub-der-hex' });
    // A Studio settings save whose input omits centralPublicKey must NOT wipe the enrollment-pinned key.
    const view = await setSyncConfig(store, fullInput, 'tester', encrypt);
    expect(store.data.get('sync.central_public_key')).toBe('pinned-pub-der-hex');
    expect(view.centralPublicKey).toBe('pinned-pub-der-hex');
  });

  it('clears the central public key when centralPublicKey is explicitly blank', async () => {
    const store = fakeStore({ 'sync.central_public_key': 'pinned-pub-der-hex' });
    const view = await setSyncConfig(store, { ...fullInput, centralPublicKey: '' }, 'tester', encrypt);
    expect(store.data.get('sync.central_public_key')).toBe('');
    expect(view.centralPublicKey).toBe('');
  });

  it('readSigningKeys decrypts the private key + returns public key/site id', async () => {
    const decrypt = (blob: string) => blob.replace(/^enc:/, '');
    const store = fakeStore({
      'sync.signing_private_key': 'enc:priv-der-hex',
      'sync.central_public_key': 'pub-der-hex',
      'sync.site_id': 'lab-01',
    });
    expect(await readSigningKeys(store, decrypt)).toEqual({
      signingPrivateKey: 'priv-der-hex',
      centralPublicKey: 'pub-der-hex',
      siteId: 'lab-01',
    });
  });

  it('readSigningKeys returns nulls when the keys are unset', async () => {
    const decrypt = (blob: string) => blob.replace(/^enc:/, '');
    expect(await readSigningKeys(fakeStore(), decrypt)).toEqual({
      signingPrivateKey: null,
      centralPublicKey: null,
      siteId: null,
    });
  });

  // Design 2026-11-26: a lab's records from before it was linked get its site id when it is saved.
  it('stamps the lab\'s earlier records with the saved site id, and says how many', async () => {
    const calls: string[] = [];
    const view = await setSyncConfig(fakeStore(), fullInput, 'tester', encrypt, {
      stampEarlierRecords: async (siteId) => { calls.push(siteId); return 227; },
    });
    expect(calls).toEqual(['lab-01']);
    expect(view.stampedEarlierRecords).toBe(227);
  });

  it('a stamping failure keeps the save and says it failed', async () => {
    const store = fakeStore();
    const view = await setSyncConfig(store, fullInput, 'tester', encrypt, { stampEarlierRecords: async () => { throw new Error('db down'); } });
    expect(view.stampFailed).toBe(true);
    expect(view).toMatchObject({ siteId: 'lab-01' });
    expect(store.data.get('sync.site_id')).toBe('lab-01');
  });

  it('says nothing when no earlier record needed a site id', async () => {
    const zero = await setSyncConfig(fakeStore(), fullInput, 'tester', encrypt, { stampEarlierRecords: async () => 0 });
    expect(zero).not.toHaveProperty('stampedEarlierRecords');
  });
});

// Central management slice 2 (Codex Task 6 finding 4): a plan changes the interval and nothing else.
describe('setSyncIntervalOnly', () => {
  it('writes only the interval key, so a concurrent edit of another sync setting is kept', async () => {
    const writes: [string, string][] = [];
    const store = { get: async () => undefined, set: async (k: string, v: string) => { writes.push([k, v]); } } as never;
    await setSyncIntervalOnly(store, 30, 'u1');
    expect(writes).toEqual([['sync.interval_minutes', '30']]);
  });

  it('refuses a value outside 1 to 1440', async () => {
    const store = { get: async () => undefined, set: async () => undefined } as never;
    await expect(setSyncIntervalOnly(store, 0, null)).rejects.toThrow();
    await expect(setSyncIntervalOnly(store, 1441, null)).rejects.toThrow();
  });
});
