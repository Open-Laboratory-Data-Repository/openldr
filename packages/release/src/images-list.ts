import { IMAGE_NAMES } from './registry';

// Central management slice 5: the IMAGES list a release publishes and signs (IMAGES.sig) for Docker
// installs. It names each application image by digest and each install file by its asset name and
// SHA-256. A file never names a path: the installed path comes from INSTALL_FILES below, so a signed
// list cannot write outside the install folder. An optional `manual` line marks a release that
// needs a hand step, and a Docker install then refuses to update itself to it.

export interface ImagesList {
  version: string;
  images: { name: string; digest: string }[];
  files: { asset: string; sha256: string }[];
  manual: string | null;
}

/** Each install file a release ships: where it comes from in the repo, the release asset name, the
 *  path install.sh puts it at (install/install.sh:887-898), and its file mode. */
export const INSTALL_FILES = [
  { source: 'deploy/install/docker-compose.yml', asset: 'docker-compose.yml', installed: 'docker-compose.yml', mode: 0o644 },
  { source: 'deploy/install/docker-compose.updater.yml', asset: 'docker-compose.updater.yml', installed: 'docker-compose.updater.yml', mode: 0o644 },
  { source: 'infra/keycloak/openldr-realm.json', asset: 'openldr-realm.json', installed: 'config/keycloak/openldr-realm.json', mode: 0o644 },
  { source: 'scripts/init-target-db.sql', asset: 'init-target-db.sql', installed: 'config/init-target-db.sql', mode: 0o644 },
  { source: 'scripts/init-keycloak-db.sql', asset: 'init-keycloak-db.sql', installed: 'config/init-keycloak-db.sql', mode: 0o644 },
  { source: 'deploy/install/garage.toml', asset: 'garage.toml', installed: 'config/garage.toml', mode: 0o644 },
  { source: 'deploy/install/renew-cert.sh', asset: 'renew-cert.sh', installed: 'renew-cert.sh', mode: 0o755 },
] as const;

const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const MAX_MANUAL = 500;
const byKey = <T>(key: (x: T) => string) => (a: T, b: T) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);

export function imagesListText(list: ImagesList): string {
  const out = [`version ${list.version}`];
  for (const i of [...list.images].sort(byKey((x) => x.name))) out.push(`image ${i.name} ${i.digest}`);
  for (const f of [...list.files].sort(byKey((x) => x.asset))) out.push(`file ${f.asset} ${f.sha256}`);
  if (list.manual !== null) out.push(`manual ${list.manual}`);
  return `${out.join('\n')}\n`;
}

/** Throws unless the list names one version, every release image once and every install file once. */
export function parseImagesList(text: string): ImagesList {
  let version: string | null = null;
  let manual: string | null = null;
  const images = new Map<string, string>();
  const files = new Map<string, string>();
  const known = new Set<string>(IMAGE_NAMES);
  const assets = new Set<string>(INSTALL_FILES.map((f) => f.asset));
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const [kind, ...rest] = line.split(' ');
    if (kind === 'version') {
      if (version !== null) throw new Error('IMAGES names its version twice.');
      if (rest.length !== 1 || !VERSION.test(rest[0]!)) throw new Error(`IMAGES has a bad version line: ${line.slice(0, 80)}`);
      version = rest[0]!;
    } else if (kind === 'image') {
      const [name, digest] = rest;
      if (rest.length !== 2 || !known.has(name!)) throw new Error(`IMAGES names an image this install does not know: ${String(name).slice(0, 80)}`);
      if (!DIGEST.test(digest!)) throw new Error(`IMAGES has a bad digest for ${name}.`);
      if (images.has(name!)) throw new Error(`IMAGES names ${name} twice.`);
      images.set(name!, digest!);
    } else if (kind === 'file') {
      const [asset, sha] = rest;
      if (rest.length !== 2 || !assets.has(asset!)) throw new Error(`IMAGES names a file this install does not know: ${String(asset).slice(0, 80)}`);
      if (!SHA256.test(sha!)) throw new Error(`IMAGES has a bad hash for ${asset}.`);
      if (files.has(asset!)) throw new Error(`IMAGES names ${asset} twice.`);
      files.set(asset!, sha!);
    } else if (kind === 'manual') {
      if (manual !== null) throw new Error('IMAGES has manual twice.');
      const reason = rest.join(' ').trim();
      if (reason === '' || reason.length > MAX_MANUAL) throw new Error(`IMAGES has a manual reason that is empty or over ${MAX_MANUAL} characters.`);
      manual = reason;
    } else {
      throw new Error(`IMAGES has a line this install does not know: ${line.slice(0, 80)}`);
    }
  }
  if (version === null) throw new Error('IMAGES has no version line.');
  for (const n of known) if (!images.has(n)) throw new Error(`IMAGES does not name ${n}.`);
  for (const a of assets) if (!files.has(a)) throw new Error(`IMAGES does not name ${a}.`);
  return {
    version,
    images: [...images].map(([name, digest]) => ({ name, digest })).sort(byKey((x) => x.name)),
    files: [...files].map(([asset, sha256]) => ({ asset, sha256 })).sort(byKey((x) => x.asset)),
    manual,
  };
}
