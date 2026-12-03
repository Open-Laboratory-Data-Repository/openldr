import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IMAGES_NAME, IMAGES_SIG_NAME } from '@openldr/core/release-signature';
import { IMAGE_NAMES } from './registry';
import { INSTALL_FILES, parseImagesList, imagesListText } from './images-list';
import { ATTACHED_AT_CREATE, digestFromInspect, dockerAssetNames, dockerUploadsAfterCreate, MANUAL_FILE, missingDockerAssets, releaseImagesList, releaseImagesText, dockerUploadFailureMessage, dockerUploadUnconfirmedMessage, stageInstallFile } from './release-images';

// Central management slice 5: what the release adds for Docker installs after the images are pushed.

const hex = (c: string) => c.repeat(64);
const digests = Object.fromEntries(IMAGE_NAMES.map((n) => [n, `sha256:${hex('1')}`]));
const hashes = Object.fromEntries(INSTALL_FILES.map((f) => [f.asset, hex('a')]));

describe('release images for Docker installs', () => {
  it('does not upload again a file gh release create already attached (0.1.17 stopped on it)', () => {
    expect(ATTACHED_AT_CREATE).toEqual(['docker-compose.yml']);
    const after = dockerUploadsAfterCreate();
    expect(after).not.toContain('docker-compose.yml');
    // Everything else still goes up, IMAGES and its signature last.
    expect([...ATTACHED_AT_CREATE, ...after].sort()).toEqual([...dockerAssetNames()].sort());
    expect(after.slice(-2)).toEqual([IMAGES_NAME, IMAGES_SIG_NAME]);
  });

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

  it('a failed or unconfirmed Docker upload names the Docker files, files first and IMAGES last (Codex #765)', () => {
    const failed = dockerUploadFailureMessage('0.1.16', ['IMAGES.sig', 'garage.toml', 'IMAGES'], 'dist/docker');
    expect(failed).toContain('Docker files');
    const cmds = failed.split('\n').filter((l) => l.includes('gh release upload'));
    expect(cmds).toEqual([
      '  gh release upload v0.1.16 dist/docker/v0.1.16/garage.toml --clobber',
      '  gh release upload v0.1.16 dist/docker/v0.1.16/IMAGES dist/docker/v0.1.16/IMAGES.sig --clobber',
    ]);
    const unconfirmed = dockerUploadUnconfirmedMessage('0.1.16', 'dist/docker');
    expect(unconfirmed).toContain('could not be read back');
    const all = unconfirmed.split('\n').filter((l) => l.includes('gh release upload'));
    expect(all).toHaveLength(2);
    expect(all[1]).toContain('IMAGES.sig');
    for (const f of INSTALL_FILES) expect(all[0]).toContain(`/${f.asset}`);
  });

  it('stages an install file by writing the very bytes it hashes (Codex #765)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'openldr-stage-'));
    const src = join(dir, 'garage.toml.src');
    writeFileSync(src, 'replication_factor = 1\n');
    const sha = stageInstallFile(src, join(dir, 'garage.toml'));
    expect(sha).toBe(createHash('sha256').update(readFileSync(join(dir, 'garage.toml'))).digest('hex'));
  });
});
