import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

// Central management slice 4: a release signs its SHA256SUMS file with the release key (Ed25519),
// and an install checks that signature against the keys it pins before it trusts any archive hash.
// Not in pure.ts: this uses node:crypto, and pure.ts must stay safe for the browser.

export { RELEASE_PUBLIC_KEYS } from './release-keys';

/** The signature file published beside SHA256SUMS. */
export const RELEASE_SIG_NAME = 'SHA256SUMS.sig';

/** Central management slice 5: the list a Docker install updates from, and its signature. */
export const IMAGES_NAME = 'IMAGES';
export const IMAGES_SIG_NAME = 'IMAGES.sig';

/** Signs the exact bytes of SHA256SUMS. Returns the signature in base64. */
export function signReleaseSums(sums: Uint8Array, privateKeyPkcs8Der: Uint8Array): string {
  const key = createPrivateKey({ key: Buffer.from(privateKeyPkcs8Der), format: 'der', type: 'pkcs8' });
  // verifyReleaseSums only trusts Ed25519, so a signature made with anything else could never verify.
  if (key.asymmetricKeyType !== 'ed25519') throw new Error(`the release key must be Ed25519, not ${key.asymmetricKeyType ?? 'unknown'}`);
  return sign(null, Buffer.from(sums), key).toString('base64');
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** True when one of the pinned keys signed these exact bytes. Never throws: a bad key, a bad
 *  signature or an empty list is simply false. */
export function verifyReleaseSums(sums: Uint8Array, signatureBase64: string, publicKeysSpkiBase64: readonly string[]): boolean {
  const text = signatureBase64.trim();
  if (text === '' || !BASE64.test(text)) return false;
  const signature = Buffer.from(text, 'base64');
  for (const k of publicKeysSpkiBase64) {
    try {
      const key = createPublicKey({ key: Buffer.from(k, 'base64'), format: 'der', type: 'spki' });
      if (key.asymmetricKeyType !== 'ed25519') continue;
      if (verify(null, Buffer.from(sums), key, signature)) return true;
    } catch {
      // Not a key: try the next one.
    }
  }
  return false;
}
