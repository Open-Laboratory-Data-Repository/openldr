import { resolveImg } from '../screenshots';

/** True for a WebP file: "RIFF", four size bytes, then "WEBP". */
export function isWebp(bytes: Uint8Array): boolean {
  const at = (o: number, s: string) => [...s].every((c, i) => bytes[o + i] === c.charCodeAt(0));
  return bytes.length >= 12 && at(0, 'RIFF') && at(8, 'WEBP');
}

async function webpToPng(bytes: Uint8Array): Promise<Uint8Array | null> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/webp' }));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    // Opaque, on white like the page: the browser then writes an RGB PNG, which jsPDF embeds as it is.
    // One with an alpha channel it decodes in JavaScript, which is slow at 5120 x 3200.
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    return png ? new Uint8Array(await png.arrayBuffer()) : null;
  } finally {
    bitmap.close();
  }
}

/** A screenshot's bytes as PNG, which is what the PDF and Word writers take; null if unavailable.
 *  The build ships screenshots as WebP; the dev server has the PNG itself. */
export async function screenshotPng(src: string): Promise<Uint8Array | null> {
  const url = resolveImg(src);
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return isWebp(bytes) ? await webpToPng(bytes) : bytes;
  } catch {
    return null;
  }
}
