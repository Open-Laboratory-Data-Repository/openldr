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
