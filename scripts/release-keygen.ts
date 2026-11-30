// Makes the release key (central management slice 4). Run it once, on a machine kept offline:
//   pnpm release:keygen <out-folder>
// It writes the private key to <out-folder>/openldr-release-key.pkcs8 (mode 0600) and prints the
// public key. The private file signs every release's SHA256SUMS and must never be committed,
// copied to a server, or used as a marketplace publisher key.

import { createHash, generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const out = process.argv[2];
if (!out) {
  console.error('Usage: pnpm release:keygen <out-folder>');
  process.exit(1);
}
const dir = resolve(out);
const file = join(dir, 'openldr-release-key.pkcs8');
if (existsSync(file)) {
  console.error(`${file} already exists. Nothing was written. Move it away first if you mean to replace it.`);
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const spki = publicKey.export({ type: 'spki', format: 'der' });
writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'der' }), { mode: 0o600, flag: 'wx' });

console.log(`Private key: ${file}`);
console.log('Keep it offline. A release reads it from OPENLDR_RELEASE_KEY_FILE.');
console.log('');
console.log('Public key (paste it into packages/core/src/release-keys.ts):');
console.log(Buffer.from(spki).toString('base64'));
console.log(`Fingerprint (SHA-256): ${createHash('sha256').update(spki).digest('hex')}`);
