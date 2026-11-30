import { describe, expect, it } from 'vitest';
import { IMAGES_NAME, IMAGES_SIG_NAME } from '@openldr/core/release-signature';
import { IMAGE_NAMES } from './registry';
import { INSTALL_FILES, parseImagesList, imagesListText } from './images-list';
import { digestFromInspect, dockerAssetNames, MANUAL_FILE, missingDockerAssets, releaseImagesList, releaseImagesText } from './release-images';

// Central management slice 5: what the release adds for Docker installs after the images are pushed.

const hex = (c: string) => c.repeat(64);
const digests = Object.fromEntries(IMAGE_NAMES.map((n) => [n, `sha256:${hex('1')}`]));
const hashes = Object.fromEntries(INSTALL_FILES.map((f) => [f.asset, hex('a')]));

describe('release images for Docker installs', () => {
  it('reads the digest out of `docker buildx imagetools inspect --format {{json .Manifest}}`', () => {
    const inspect = JSON.stringify({
      schemaVersion: 2,
      mediaType: 'application/vnd.oci.image.index.v1+json',
      digest: `sha256:${hex('b')}`,
      size: 1609,
      manifests: [{ digest: `sha256:${hex('c')}`, platform: { architecture: 'amd64', os: 'linux' } }],
    });
    expect(digestFromInspect(inspect)).toBe(`sha256:${hex('b')}`);
    expect(() => digestFromInspect('{"digest":"sha256:abc"}')).toThrow();
    expect(() => digestFromInspect('not json')).toThrow();
  });

  it('builds a list that parses, and refuses one with an image or a file missing', () => {
    const list = releaseImagesList('0.1.16', digests, hashes, null);
    expect(parseImagesList(imagesListText(list))).toEqual(list);
    const noUpdater = { ...digests };
    delete noUpdater['openldr-updater'];
    expect(() => releaseImagesList('0.1.16', noUpdater, hashes, null)).toThrow(/openldr-updater/);
    const noGarage = { ...hashes };
    delete noGarage['garage.toml'];
    expect(() => releaseImagesList('0.1.16', digests, noGarage, null)).toThrow(/garage\.toml/);
  });

  it('carries the manual reason when the release has one', () => {
    expect(releaseImagesList('0.1.16', digests, hashes, ' New .env key needed. \n').manual).toBe('New .env key needed.');
    expect(releaseImagesList('0.1.16', digests, hashes, '   ').manual).toBeNull();
    expect(MANUAL_FILE).toBe('release-manual.txt');
  });

  it('uploads the install files first and IMAGES with its signature last', () => {
    const names = dockerAssetNames();
    expect(names.slice(-2)).toEqual([IMAGES_NAME, IMAGES_SIG_NAME]);
    expect(names).toEqual(expect.arrayContaining(INSTALL_FILES.map((f) => f.asset)));
    expect(missingDockerAssets(['IMAGES', 'docker-compose.yml'])).toContain(IMAGES_SIG_NAME);
    expect(missingDockerAssets(names)).toEqual([]);
  });

  it('a manual reason over several lines becomes one line, and the text is read back before it is signed (Codex #763)', () => {
    const list = releaseImagesList('0.1.16', digests, hashes, 'Set GARAGE_ADMIN_TOKEN first.\nThen run the guide.\r\n');
    expect(list.manual).toBe('Set GARAGE_ADMIN_TOKEN first. Then run the guide.');
    const text = releaseImagesText(list);
    expect(parseImagesList(text)).toEqual(list);
    expect(() => releaseImagesText({ ...list, manual: 'two\nlines' })).toThrow(/read back/);
  });
});
