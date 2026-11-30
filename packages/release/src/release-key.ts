import { createPrivateKey, createPublicKey } from 'node:crypto';
import { signReleaseSums, verifyReleaseSums } from '@openldr/core';

// Central management slice 4: the release key, checked before a release does anything public, and
// used to sign SHA256SUMS once the pack has written it. Pure apart from the `read` it is given.

const KEYGEN = 'Make one with `pnpm release:keygen <folder>` on an offline machine, then set OPENLDR_RELEASE_KEY_FILE to its file.';

/** Why this release cannot sign, or null. `trusted` is RELEASE_PUBLIC_KEYS. */
export function releaseKeyRefusal(input: { keyFile: string | undefined; read(path: string): Uint8Array; trusted: readonly string[] }): string | null {
  if (!input.keyFile) return `OPENLDR_RELEASE_KEY_FILE is not set, so SHA256SUMS cannot be signed. ${KEYGEN}`;
  if (input.trusted.length === 0) {
    return 'no release key is trusted yet: packages/core/src/release-keys.ts is empty, so no install would accept this release. Paste the public key that `pnpm release:keygen` printed into that file first.';
  }
  let spki: string;
  try {
    const key = createPrivateKey({ key: Buffer.from(input.read(input.keyFile)), format: 'der', type: 'pkcs8' });
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('not Ed25519');
    spki = Buffer.from(createPublicKey(key).export({ type: 'spki', format: 'der' })).toString('base64');
  } catch {
    return `OPENLDR_RELEASE_KEY_FILE does not hold a readable Ed25519 release key. ${KEYGEN}`;
  }
  if (!input.trusted.includes(spki)) {
    return 'the release key in OPENLDR_RELEASE_KEY_FILE is not in packages/core/src/release-keys.ts, so no install would accept what it signs.';
  }
  return null;
}

/** Signs SHA256SUMS and checks the signature against the trusted list before returning it, so a
 *  release never publishes a signature its own installs would refuse. */
export function signedSums(sums: Uint8Array, privateKeyPkcs8Der: Uint8Array, trusted: readonly string[]): string {
  const sig = signReleaseSums(sums, privateKeyPkcs8Der);
  if (!verifyReleaseSums(sums, sig, trusted)) throw new Error('the new SHA256SUMS.sig does not verify against packages/core/src/release-keys.ts');
  return sig;
}
