// Converts the guide screenshots to lossless WebP, into a cache folder.
//
//   node docs-webp-encode.mjs <folder of PNG files> <cache folder>
//
// Prints one JSON object on stdout: PNG file name -> WebP path. docs-webp.ts runs it in a process of
// its own, because the encoder's thread count can only be set before Node starts.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const [from, cache] = process.argv.slice(2);
if (!from || !cache) throw new Error('Usage: node docs-webp-encode.mjs <folder of PNG files> <cache folder>');

// Lossless keeps every pixel that can be seen. Only the hidden colour under fully transparent
// pixels may change. A higher effort takes longer and saves nothing measurable here.
// The colour profile is kept: without it sharp converts the colours to sRGB, which changes them.
const OPTIONS = { lossless: true, effort: 2 };
const names = readdirSync(from).filter((n) => n.endsWith('.png')).sort();
const made = {};
let next = 0;

async function work() {
  while (next < names.length) {
    const name = names[next++];
    const png = readFileSync(join(from, name));
    // The key covers the options and the encoder, so a change to either encodes again.
    const key = createHash('sha256').update(JSON.stringify([OPTIONS, 'keep-icc', sharp.versions.webp])).update(png).digest('hex').slice(0, 32);
    const dir = join(cache, key);
    const out = join(dir, name.replace(/\.png$/, '.webp'));
    if (!existsSync(out)) {
      mkdirSync(dir, { recursive: true });
      const partial = `${out}.${process.pid}.partial`;
      writeFileSync(partial, await sharp(png).keepIccProfile().webp(OPTIONS).toBuffer());
      renameSync(partial, out); // a stopped build never leaves half a file under the real name
    }
    made[name] = out;
  }
}

await Promise.all(Array.from({ length: Number(process.env.UV_THREADPOOL_SIZE) || 4 }, work));
process.stdout.write(JSON.stringify(made));
