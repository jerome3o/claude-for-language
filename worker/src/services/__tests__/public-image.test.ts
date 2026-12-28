import { describe, expect, it } from 'vitest';
import { UnsafeImageError, publicImageBytes } from '../image-bytes';
import { sniffImage } from '../picture-hunt';
import { metadataPicture, type MetadataPicture } from './metadata-pictures';

const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** 🌍 Name It: the public copy of a photo carries the pixels and nothing else (docs/NAME_IT.md "The picture"). */
describe('publicImageBytes', () => {
  const good: MetadataPicture[] = ['jpeg', 'progressive', 'cmyk', 'png', 'webp', 'webpAlpha'];
  it.each(good)('%s: every hidden thing is gone, the picture is the same size', (kind) => {
    const before = metadataPicture(kind);
    expect(text(before)).toContain('SECRET');
    expect(text(before)).toMatch(/SECRET-GPS|SECRET-MAKE/);
    const after = publicImageBytes(before);
    expect(text(after)).not.toContain('SECRET');
    expect(text(after)).not.toMatch(/Exif|xmpmeta|adobe:ns|Photoshop|8BIM|ICC_PROFILE|EXIF|XMP |ICCP|iCCP|eXIf|tEXt|zTXt|iTXt|tIME|pHYs|ftyp/);
    expect(sniffImage(after)).toEqual({ ...sniffImage(before)!, width: 24, height: 16 });
    // Clean already: nothing more to take.
    expect(publicImageBytes(after)).toEqual(after);
  });
  it('ends where the picture ends, whatever follows it', () => {
    const jpeg = publicImageBytes(metadataPicture('jpeg'));
    expect([...jpeg.subarray(-2)]).toEqual([0xff, 0xd9]);
    expect(text(publicImageBytes(metadataPicture('png'))).slice(-8, -4)).toBe('IEND');
    const webp = publicImageBytes(metadataPicture('webp'));
    expect(new DataView(webp.buffer).getUint32(4, true)).toBe(webp.length - 8);
  });
  it('a WebP header no longer announces what is not there; transparency stays', () => {
    const flags = (b: Uint8Array) => b[text(b).indexOf('VP8X') + 8];
    expect(flags(metadataPicture('webp')) & 0x2c).not.toBe(0);
    expect(flags(publicImageBytes(metadataPicture('webp')))).toBe(0);
    expect(flags(publicImageBytes(metadataPicture('webpAlpha')))).toBe(0x10);
  });
  it('what can’t be taken apart is refused, never passed through', () => {
    const jpeg = metadataPicture('jpeg');
    const png = metadataPicture('png');
    for (const bad of [
      new Uint8Array(0), new Uint8Array([1, 2, 3]), new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), new TextEncoder().encode('GIF89a..........'),
      jpeg.subarray(0, 700), jpeg.subarray(0, 60), png.subarray(0, 300), metadataPicture('webp').subarray(0, 200), metadataPicture('webpMoving'),
    ]) expect(() => publicImageBytes(bad)).toThrow(UnsafeImageError);
  });
});
