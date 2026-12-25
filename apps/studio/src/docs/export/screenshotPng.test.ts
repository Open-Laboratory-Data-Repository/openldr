import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../screenshots', () => ({ resolveImg: (s: string) => (s === 'none.png' ? null : `/a/${s}`) }));

import { isWebp, screenshotPng } from './screenshotPng';

const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([4, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const answer = (bytes: Uint8Array, ok = true) =>
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok, arrayBuffer: async () => bytes.slice().buffer })));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('screenshotPng', () => {
  it('tells WebP from PNG by the bytes', () => {
    expect(isWebp(WEBP)).toBe(true);
    expect(isWebp(PNG)).toBe(false);
    expect(isWebp(WEBP.slice(0, 8))).toBe(false);
  });

  it('returns a PNG as it is', async () => {
    answer(PNG);
    expect(await screenshotPng('x.png')).toEqual(PNG);
  });

  it('turns a WebP into a PNG of the same size', async () => {
    answer(WEBP);
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 5120, height: 3200, close })));
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage, fillRect } as never);
    let size: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type) {
      size = [this.width, this.height];
      expect(type).toBe('image/png');
      done({ arrayBuffer: async () => PNG.slice().buffer } as Blob);
    });
    expect(await screenshotPng('x.png')).toEqual(PNG);
    expect(size).toEqual([5120, 3200]);
    expect(getContext).toHaveBeenCalledWith('2d', { alpha: false });
    expect(fillRect.mock.invocationCallOrder[0]).toBeLessThan(drawImage.mock.invocationCallOrder[0]!);
    expect(drawImage).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it('returns null for an unknown name, a failed request, and a WebP the browser cannot read', async () => {
    expect(await screenshotPng('none.png')).toBeNull();
    answer(PNG, false);
    expect(await screenshotPng('x.png')).toBeNull();
    answer(WEBP);
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('bad image'); }));
    expect(await screenshotPng('x.png')).toBeNull();
  });
});
