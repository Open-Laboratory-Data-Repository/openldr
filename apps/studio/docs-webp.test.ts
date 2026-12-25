// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { docsWebp } from './docs-webp';

const encoder = join(dirname(fileURLToPath(import.meta.url)), 'docs-webp-encode.mjs');
let root: string;
const W = 160, H = 90;
// Noise, with alpha: any lossy step would change it. Alpha is never 0, because the hidden colour
// under a fully transparent pixel is not kept.
const pixels = Buffer.from(Array.from({ length: W * H * 4 }, (_, i) => Math.max((i * 7919 + ((i * i) % 251)) % 256, i % 4 === 3 ? 1 : 0)));

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'docs-webp-'));
  mkdirSync(join(root, 'shots'));
  const png = await sharp(pixels, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  writeFileSync(join(root, 'shots/guide.png'), png);
  writeFileSync(join(root, 'other.png'), png);
  writeFileSync(join(root, 'main.js'), `
    export const shots = import.meta.glob('./shots/*.png', { eager: true, query: '?url', import: 'default' });
    export { default as other } from './other.png?url';`);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const run = () => build({
  root, configFile: false, logLevel: 'silent', base: '/studio/',
  plugins: [docsWebp(join(root, 'shots'), join(root, 'cache'))],
  build: { outDir: 'dist', assetsInlineLimit: 0, rollupOptions: { input: join(root, 'main.js'), preserveEntrySignatures: 'strict' } },
});
const files = () => readdirSync(join(root, 'dist'), { recursive: true, encoding: 'utf8' });

describe('docsWebp', () => {
  it('ships a screenshot as WebP under its PNG name, pixel for pixel, and leaves other PNG files alone', async () => {
    await run();
    const webp = files().filter((f) => f.endsWith('.webp'));
    expect(webp).toHaveLength(1);
    expect(files().filter((f) => f.endsWith('.png'))).toHaveLength(1);
    const js = readFileSync(join(root, 'dist', files().find((f) => /\.m?js$/.test(f))!), 'utf8');
    expect(js).toContain('./shots/guide.png');
    expect(js).toContain(webp[0]!.split(/[\\/]/).pop());
    const back = await sharp(join(root, 'dist', webp[0]!)).ensureAlpha().raw().toBuffer();
    expect(back.equals(pixels)).toBe(true);
  });

  it('keeps a colour profile and does not convert the colours', async () => {
    const shots = join(root, 'p3');
    mkdirSync(shots);
    const opaque = Buffer.from(pixels.filter((_, i) => i % 4 !== 3));
    const png = await sharp(opaque, { raw: { width: W, height: H, channels: 3 } }).withIccProfile('p3', { attach: true }).png().toBuffer();
    writeFileSync(join(shots, 'phone.png'), png);
    const { stdout } = await promisify(execFile)(process.execPath, [encoder, shots, join(root, 'p3-cache')]);
    const webp = readFileSync((JSON.parse(stdout) as Record<string, string>)['phone.png']!);
    const raw = (b: Buffer) => sharp(b).keepIccProfile().raw().toBuffer();
    expect((await sharp(png).metadata()).icc).toBeDefined();
    expect((await sharp(webp).metadata()).icc).toEqual((await sharp(png).metadata()).icc);
    expect((await raw(webp)).equals(await raw(png))).toBe(true);
  });

  it('reuses the cache on the next build', async () => {
    const cached = () => readdirSync(join(root, 'cache'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.webp'));
    const before = cached().map((f) => statSync(join(root, 'cache', f)).mtimeMs);
    expect(before).toHaveLength(1);
    await run();
    expect(cached().map((f) => statSync(join(root, 'cache', f)).mtimeMs)).toEqual(before);
  });
});
