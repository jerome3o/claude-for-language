/** Image byte helpers shared by uploads (picture hunts, chat photos, card pictures). */

/**
 * JPEG with the metadata segments (EXIF incl. GPS, XMP, comments) taken out.
 * The apps already re-encode photos without them; this is the server's belt
 * and braces. Other formats pass through unchanged.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let o = 2;
  while (o + 4 <= bytes.length) {
    if (bytes[o] !== 0xff) return bytes; // not a clean marker stream: leave it alone
    const marker = bytes[o + 1];
    if (marker === 0xda) {
      parts.push(bytes.subarray(o));
      break;
    }
    const len = (bytes[o + 2] << 8) | bytes[o + 3];
    const segment = bytes.subarray(o, o + 2 + len);
    // APP1 (EXIF / XMP), APP2–APP15 except APP14 (Adobe colour), COM
    const drop = (marker >= 0xe1 && marker <= 0xef && marker !== 0xee) || marker === 0xfe;
    if (!drop) parts.push(segment);
    o += 2 + len;
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** PNG chunks that carry metadata (EXIF incl. GPS, text / XMP in iTXt) — never pixels. */
const PNG_METADATA_CHUNKS = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);

/**
 * PNG without its metadata chunks (eXIf, tEXt, iTXt — where XMP lives —, zTXt, tIME). Chunks are copied as
 * they are (each keeps its CRC); anything malformed is returned unchanged rather than guessed at.
 */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return bytes;
  const keep: Uint8Array[] = [bytes.subarray(0, 8)];
  let o = 8;
  let dropped = false;
  while (o + 12 <= bytes.length) {
    const len = ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
    const end = o + 12 + len;
    if (end > bytes.length) return bytes; // truncated: leave it alone
    const type = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
    if (PNG_METADATA_CHUNKS.has(type)) dropped = true;
    else keep.push(bytes.subarray(o, end));
    o = end;
    if (type === 'IEND') break;
  }
  if (!dropped) return bytes;
  return concat(keep);
}

/**
 * WebP without its EXIF and XMP chunks (the VP8X flags that announce them cleared, the RIFF size fixed).
 * Anything malformed is returned unchanged.
 */
export function stripWebpMetadata(bytes: Uint8Array): Uint8Array {
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return bytes;
  const keep: Uint8Array[] = [];
  let o = 12;
  let dropped = false;
  while (o + 8 <= bytes.length) {
    const size = (bytes[o + 4] | (bytes[o + 5] << 8) | (bytes[o + 6] << 16) | (bytes[o + 7] << 24)) >>> 0;
    const end = o + 8 + size + (size & 1);
    if (o + 8 + size > bytes.length) return bytes;
    const fourcc = tag(o);
    if (fourcc === 'EXIF' || fourcc === 'XMP ') dropped = true;
    else keep.push(bytes.subarray(o, Math.min(end, bytes.length)));
    o = end;
  }
  if (!dropped) return bytes;
  const body = concat(keep);
  // VP8X: bit 3 = EXIF present, bit 2 = XMP present.
  if (body.length >= 9 && String.fromCharCode(body[0], body[1], body[2], body[3]) === 'VP8X') {
    body[8] &= ~0x0c;
  }
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.subarray(0, 12));
  const riff = 4 + body.length;
  out[4] = riff & 0xff;
  out[5] = (riff >>> 8) & 0xff;
  out[6] = (riff >>> 16) & 0xff;
  out[7] = (riff >>> 24) & 0xff;
  out.set(body, 12);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

/**
 * The request body, read at most `max` bytes (a chunked body has no Content-Length to check first):
 * null when it is bigger — the caller answers 413 without holding more than `max + 1` bytes.
 */
export async function readBodyCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array | null> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return concat(chunks);
}
