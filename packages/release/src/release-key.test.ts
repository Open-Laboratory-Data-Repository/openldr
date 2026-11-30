import { describe, it, expect } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { verifyReleaseSums } from '@openldr/core';
import { releaseKeyRefusal, signedSums } from './release-key';

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    pub: Buffer.from(publicKey.export({ type: 'spki', format: 'der' })).toString('base64'),
    priv: new Uint8Array(privateKey.export({ type: 'pkcs8', format: 'der' })),
  };
};
const read = (files: Record<string, Uint8Array>) => (p: string): Uint8Array => {
  const f = files[p];
  if (!f) throw new Error('ENOENT');
  return f;
};

describe('releaseKeyRefusal', () => {
  const k = pair();
  it('is null for a readable key whose public half is trusted', () => {
    expect(releaseKeyRefusal({ keyFile: '/k', read: read({ '/k': k.priv }), trusted: [k.pub] })).toBeNull();
  });
  it('refuses an unset, unreadable, or not-a-key file, naming pnpm release:keygen', () => {
    for (const keyFile of [undefined, '', '/missing']) {
      expect(releaseKeyRefusal({ keyFile, read: read({ '/k': k.priv }), trusted: [k.pub] })).toMatch(/release:keygen/);
    }
    expect(releaseKeyRefusal({ keyFile: '/k', read: read({ '/k': new Uint8Array([1, 2, 3]) }), trusted: [k.pub] })).toMatch(/release:keygen/);
  });
  it('refuses when no production key is trusted yet', () => {
    expect(releaseKeyRefusal({ keyFile: '/k', read: read({ '/k': k.priv }), trusted: [] })).toMatch(/no release key is trusted/);
  });
  it('refuses a key whose public half is not trusted', () => {
    expect(releaseKeyRefusal({ keyFile: '/k', read: read({ '/k': k.priv }), trusted: [pair().pub] })).toMatch(/not in packages\/core\/src\/release-keys.ts/);
  });
});

describe('signedSums', () => {
  const sums = new TextEncoder().encode('aa  openldr-desktop-0.1.16-linux-x64.tar.gz\n');
  it('signs and the result verifies against the trusted list', () => {
    const k = pair();
    const sig = signedSums(sums, k.priv, [k.pub]);
    expect(verifyReleaseSums(sums, sig, [k.pub])).toBe(true);
  });
  it('throws when the trusted list does not verify it', () => {
    const k = pair();
    expect(() => signedSums(sums, k.priv, [pair().pub])).toThrow(/does not verify/);
  });
});
