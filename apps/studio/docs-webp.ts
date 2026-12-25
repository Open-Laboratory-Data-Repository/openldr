import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Ships the guide screenshots as lossless WebP. The repository keeps PNG, which the capture scripts
 * write and the guides name; only the built files change. As PNG they were 320 MB of the 487 MB
 * desktop download (0.1.30). The dev server serves the PNG files.
 *
 * The first build encodes every screenshot, which takes minutes. Later builds reuse the cache.
 */
export function docsWebp(
  folder = resolve(here, 'src/docs/0.1.0/screenshots'),
  cache = resolve(here, 'node_modules/.cache/docs-webp'),
): Plugin {
  let made: Record<string, string> = {};
  return {
    name: 'docs-webp',
    apply: 'build',
    enforce: 'pre',
    async buildStart() {
      const { stdout } = await promisify(execFile)(process.execPath, [resolve(here, 'docs-webp-encode.mjs'), folder, cache], {
        env: { ...process.env, UV_THREADPOOL_SIZE: String(Math.min(8, availableParallelism())) },
        maxBuffer: 64 * 1024 * 1024,
      });
      made = JSON.parse(stdout) as Record<string, string>;
    },
    async resolveId(source, importer, options) {
      if (!/\.png(\?|$)/.test(source)) return null;
      const found = await this.resolve(source, importer, { ...options, skipSelf: true });
      if (!found) return null;
      const [file, query] = found.id.split('?', 2) as [string, string | undefined];
      if (resolve(dirname(file)) !== resolve(folder)) return null;
      const webp = made[basename(file)];
      if (!webp) this.error(`No WebP was made for ${file}.`);
      return query === undefined ? webp : `${webp}?${query}`;
    },
  };
}
