import { describe, expect, it } from 'vitest';
import { IMAGE_NAMES } from './registry';
import { imagesListText, INSTALL_FILES, parseImagesList, type ImagesList } from './images-list';

// Central management slice 5: the signed IMAGES list a Docker install updates from. Every image
// and every install file must be named exactly once, and a file is named only by its asset name.

const hex = (c: string) => c.repeat(64);
const full = (over: Partial<ImagesList> = {}): ImagesList => ({
  version: '0.1.16',
  images: IMAGE_NAMES.map((name, i) => ({ name, digest: `sha256:${hex(String(i))}` })),
  files: INSTALL_FILES.map((f, i) => ({ asset: f.asset, sha256: hex('abcdef'[i % 6]!) })),
  manual: null,
  ...over,
});
const lines = (l: ImagesList) => imagesListText(l).trimEnd().split('\n');
const without = (l: ImagesList, prefix: string) => `${lines(l).filter((x) => !x.startsWith(prefix)).join('\n')}\n`;

describe('the IMAGES list', () => {
  it('round-trips through its text', () => {
    const l = full({ manual: 'Set GARAGE_ADMIN_TOKEN in .env first, as the upgrading guide says.' });
    expect(parseImagesList(imagesListText(l))).toEqual(parseImagesList(imagesListText(full({ manual: l.manual }))));
    expect(parseImagesList(imagesListText(l)).manual).toBe(l.manual);
    expect(parseImagesList(imagesListText(full())).manual).toBeNull();
  });

  it('writes the version first, then images and files sorted, then manual', () => {
    const out = lines(full({ manual: 'by hand' }));
    expect(out[0]).toBe('version 0.1.16');
    expect(out.at(-1)).toBe('manual by hand');
    const images = out.filter((x) => x.startsWith('image ')).map((x) => x.split(' ')[1]!);
    expect(images).toEqual([...images].sort());
  });

  it('refuses a file that is not an allowed asset name (Review Focus 2)', () => {
    for (const bad of ['../.env', '/etc/passwd', 'config/garage.toml', '.env']) {
      expect(() => parseImagesList(`${imagesListText(full()).trimEnd()}\nfile ${bad} ${hex('a')}\n`)).toThrow();
    }
  });

  it('refuses an unknown image, a short digest, and a short file hash', () => {
    const t = imagesListText(full()).trimEnd();
    expect(() => parseImagesList(`${t}\nimage openldr-evil sha256:${hex('1')}\n`)).toThrow(/openldr-evil/);
    expect(() => parseImagesList(t.replace(/image openldr-api sha256:[0-9a-f]+/, 'image openldr-api sha256:abc'))).toThrow();
    expect(() => parseImagesList(t.replace(/file garage\.toml [0-9a-f]+/, 'file garage.toml abc'))).toThrow();
  });

  it('refuses a list with an image, a file or the version missing, or named twice', () => {
    const l = full();
    expect(() => parseImagesList(without(l, 'version '))).toThrow(/version/);
    expect(() => parseImagesList(without(l, 'image openldr-updater '))).toThrow(/openldr-updater/);
    expect(() => parseImagesList(without(l, 'file garage.toml '))).toThrow(/garage\.toml/);
    const t = imagesListText(l);
    const api = lines(l).find((x) => x.startsWith('image openldr-api '))!;
    expect(() => parseImagesList(`${t}${api}\n`)).toThrow(/twice/);
    expect(() => parseImagesList(`${t}version 0.1.17\n`)).toThrow(/twice/);
  });

  it('refuses an unknown line, a version that is not X.Y.Z, and a manual reason over 500 characters', () => {
    const t = imagesListText(full());
    expect(() => parseImagesList(`${t}run rm -rf /\n`)).toThrow();
    expect(() => parseImagesList(t.replace('version 0.1.16', 'version ../0.1.16'))).toThrow();
    expect(() => parseImagesList(`${t}manual ${'x'.repeat(501)}\n`)).toThrow();
  });

  it('lists the updater as a release image', () => {
    expect(IMAGE_NAMES).toContain('openldr-updater');
  });

  it('maps each asset to its installed path, never outside the install folder', () => {
    expect(INSTALL_FILES.find((f) => f.asset === 'garage.toml')?.installed).toBe('config/garage.toml');
    expect(INSTALL_FILES.find((f) => f.asset === 'renew-cert.sh')?.mode).toBe(0o755);
    for (const f of INSTALL_FILES) expect(f.installed).not.toMatch(/^\/|\.\./);
  });
});
