import { describe, it, expect } from 'vitest';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { RELEASE_PUBLIC_KEYS, RELEASE_SIG_NAME, signReleaseSums, verifyReleaseSums } from './release-signature';

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    pub: Buffer.from(publicKey.export({ type: 'spki', format: 'der' })).toString('base64'),
    priv: new Uint8Array(privateKey.export({ type: 'pkcs8', format: 'der' })),
  };
};
const sums = new TextEncoder().encode('abc123  openldr-desktop-0.1.16-linux-x64.tar.gz\n');

describe('release signature', () => {
  it('signs and verifies with a pair', () => {
    const k = pair();
    expect(verifyReleaseSums(sums, signReleaseSums(sums, k.priv), [k.pub])).toBe(true);
  });

  it('refuses to sign with a key that is not Ed25519', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const der = new Uint8Array(privateKey.export({ type: 'pkcs8', format: 'der' }));
    expect(() => signReleaseSums(sums, der)).toThrow(/Ed25519/);
  });

  it('one changed byte fails', () => {
    const k = pair();
    const sig = signReleaseSums(sums, k.priv);
    const changed = sums.slice(); changed[0] ^= 1;
    expect(verifyReleaseSums(changed, sig, [k.pub])).toBe(false);
  });

  it('a signature from another key fails; a list with the right key after a wrong one passes', () => {
    const a = pair(); const b = pair();
    const sig = signReleaseSums(sums, a.priv);
    expect(verifyReleaseSums(sums, sig, [b.pub])).toBe(false);
    expect(verifyReleaseSums(sums, sig, [b.pub, a.pub])).toBe(true);
  });

  it('an empty list, an empty signature, or one that is not base64 is false and never throws', () => {
    const k = pair();
    const sig = signReleaseSums(sums, k.priv);
    expect(verifyReleaseSums(sums, sig, [])).toBe(false);
    expect(verifyReleaseSums(sums, '', [k.pub])).toBe(false);
    expect(verifyReleaseSums(sums, '%%% not base64 %%%', [k.pub])).toBe(false);
    expect(verifyReleaseSums(sums, sig, ['not a key'])).toBe(false);
  });

  it('names the signature file, and pins only Ed25519 production keys (none until the operator makes one)', () => {
    expect(RELEASE_SIG_NAME).toBe('SHA256SUMS.sig');
    for (const k of RELEASE_PUBLIC_KEYS) {
      const key = createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' });
      expect(key.asymmetricKeyType).toBe('ed25519');
    }
    // The throwaway key made for the slice 4 live check must never be trusted by a real install.
    expect(RELEASE_PUBLIC_KEYS).not.toContain('MCowBQYDK2VwAyEAYgIT/VoC6FeKQk1SRsvn93zT7BsJFbX/UQTtqTQE1Sc=');
  });

  it('with an empty trust list nothing verifies', () => {
    const k = pair();
    expect(verifyReleaseSums(sums, signReleaseSums(sums, k.priv), RELEASE_PUBLIC_KEYS.length === 0 ? [] : ['x'])).toBe(false);
  });
});
