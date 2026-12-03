import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { IMAGES_NAME, IMAGES_SIG_NAME } from '@openldr/core/release-signature';
import { IMAGE_NAMES } from './registry';
import { imagesListText, INSTALL_FILES, parseImagesList, type ImagesList } from './images-list';

// Central management slice 5: what scripts/release.ts adds for Docker installs. The image digests
// exist only once the images are pushed (step 7), so IMAGES is written and signed after that and
// before the tag (step 10). Every decision is here, tested; release.ts only runs the commands.

/** A file at the repo root. When it is there, its text is the release's `manual` reason, and a
 *  Docker install refuses to update itself to that release. */
export const MANUAL_FILE = 'release-manual.txt';

const DIGEST = /^sha256:[0-9a-f]{64}$/;

/** The digest from `docker buildx imagetools inspect <ref> --format '{{json .Manifest}}'`. */
export function digestFromInspect(json: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('docker buildx imagetools inspect did not print JSON.');
  }
  const digest = (parsed as { digest?: unknown } | null)?.digest;
  if (typeof digest !== 'string' || !DIGEST.test(digest)) throw new Error('docker buildx imagetools inspect printed no sha256 digest.');
  return digest;
}

/** The release's IMAGES list. Throws naming an image or install file it has no digest or hash for. */
export function releaseImagesList(version: string, digests: Record<string, string>, fileHashes: Record<string, string>, manual: string | null): ImagesList {
  const images = IMAGE_NAMES.map((name) => {
    const digest = digests[name];
    if (!digest) throw new Error(`no digest for ${name}, so IMAGES cannot be written.`);
    return { name, digest };
  });
  const files = INSTALL_FILES.map((f) => {
    const sha256 = fileHashes[f.asset];
    if (!sha256) throw new Error(`no hash for ${f.asset}, so IMAGES cannot be written.`);
    return { asset: f.asset, sha256 };
  });
  // One line: a reason over several lines would break the line-based IMAGES text (Codex #763).
  const reason = (manual ?? '').replace(/\s+/g, ' ').trim();
  // Sorted as parseImagesList returns them, so a list built here equals the same list read back.
  images.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  files.sort((a, b) => (a.asset < b.asset ? -1 : a.asset > b.asset ? 1 : 0));
  return { version, images, files, manual: reason === '' ? null : reason };
}

/** The Docker assets a release uploads, in order: the install files, then IMAGES and its
 *  signature. A Docker install reads IMAGES first, so it goes up only once its files are there. */
export function dockerAssetNames(): string[] {
  return [...INSTALL_FILES.map((f) => f.asset), IMAGES_NAME, IMAGES_SIG_NAME];
}

/** Docker assets `gh release create` attaches when it makes the release, so an install that reads
 *  the newest release finds them at once. The Docker upload after it must skip them: gh refuses a
 *  name already on the release, and that stopped the 0.1.17 upload. */
export const ATTACHED_AT_CREATE: readonly string[] = ['docker-compose.yml'];

/** The Docker assets to upload after `gh release create`, in upload order. */
export function dockerUploadsAfterCreate(): string[] {
  return dockerAssetNames().filter((n) => !ATTACHED_AT_CREATE.includes(n));
}

/** The Docker assets a published release lacks, from the names `gh release view` reports. */
export function missingDockerAssets(publishedNames: readonly string[]): string[] {
  const published = new Set(publishedNames);
  return dockerAssetNames().filter((n) => !published.has(n));
}

/** The exact text to write and sign. Read back with parseImagesList first: a list that would not
 *  read back the same is refused here, before anything is signed or published (Codex #763). */
export function releaseImagesText(list: ImagesList): string {
  const text = imagesListText(list);
  let back: ImagesList;
  try {
    back = parseImagesList(text);
  } catch (err) {
    throw new Error(`IMAGES does not read back: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (JSON.stringify(back) !== JSON.stringify(list)) throw new Error('IMAGES does not read back as the list that was written.');
  return text;
}

/** Copies one install file into the release folder and returns the SHA-256 of the bytes it wrote,
 *  read once, so IMAGES always describes the file that is uploaded (Codex #765). */
export function stageInstallFile(from: string, to: string): string {
  const bytes = readFileSync(from);
  writeFileSync(to, bytes);
  return createHash('sha256').update(bytes).digest('hex');
}

/** The commands that upload Docker assets by hand: install files first, then IMAGES and its
 *  signature, so a Docker install never finds IMAGES before the files it lists. */
function dockerUploadCommands(version: string, names: readonly string[], outDir: string): string[] {
  const tag = `v${version}`;
  const command = (group: readonly string[]): string =>
    `  gh release upload ${tag} ${group.map((name) => `${outDir}/${tag}/${name}`).join(' ')} --clobber`;
  const order = dockerAssetNames();
  const sorted = [...names].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const last = sorted.filter((n) => n === IMAGES_NAME || n === IMAGES_SIG_NAME);
  const files = sorted.filter((n) => n !== IMAGES_NAME && n !== IMAGES_SIG_NAME);
  return [files, last].filter((g) => g.length > 0).map(command);
}

const dockerFinishByHand = (version: string, names: readonly string[], outDir: string): string[] => [
  'The release and its tag are public and are not rolled back. Upload the files already in the',
  'Docker folder by hand, from the repo root. Do not run the release again first: new files would',
  'not match an IMAGES already on the release.',
  ...dockerUploadCommands(version, names, outDir),
];

/** What to print when Docker assets are missing from the published release. */
export function dockerUploadFailureMessage(version: string, missing: readonly string[], outDir: string): string {
  return [
    `⛔ the release v${version} is public, but these Docker files are not on it:`,
    ...missing.map((name) => `  ${name}`),
    ...dockerFinishByHand(version, missing, outDir),
  ].join('\n');
}

/** What to print when the release could not be read back: the commands for every Docker asset. */
export function dockerUploadUnconfirmedMessage(version: string, outDir: string): string {
  return [
    `⛔ the release v${version} is public, but it could not be read back, so its Docker files could not be confirmed.`,
    ...dockerFinishByHand(version, dockerAssetNames(), outDir),
  ].join('\n');
}

