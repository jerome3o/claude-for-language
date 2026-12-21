/**
 * 🖼 Pictures for a board page (shared/calls/boardItems.ts, docs/VIDEO_CALLS.md "Pictures and link cards on the
 * board"): the device makes the picture small before it goes anywhere — at most BOARD_IMAGE_MAX_SIDE px on its
 * long side, re-encoded as JPEG (PNG when it has transparency; EXIF / GPS never survive a canvas) — then
 * POST /api/calls/:id/board-images stores it (the server sniffs the bytes and refuses anything that isn't a
 * raster picture). Failures come back as a sentence for the placeholder ("You're offline…"), never a hang.
 */

import { BOARD_IMAGE_MAX_BYTES, BOARD_IMAGE_MAX_SIDE } from '@shared/calls';
import { uploadBoardImage } from '../../api/calls';

export interface PreparedImage {
  blob: Blob;
  width: number;
  height: number;
}

/** Upload attempts give up after this long (the placeholder then says so, with Retry). */
export const BOARD_UPLOAD_TIMEOUT_MS = 45_000;

export class BoardImageProblem extends Error {}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall through to <img> (some formats only decode there) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new BoardImageProblem('That file isn’t a picture this device can open');
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Does the picture use transparency? (Checked on a small copy: a PNG logo keeps its see-through background.) */
function hasAlpha(source: CanvasImageSource, w: number, h: number): boolean {
  const c = document.createElement('canvas');
  const s = Math.min(1, 64 / Math.max(w, h));
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

/** Downscale and re-encode a picture for the board. */
export async function prepareBoardImage(file: Blob): Promise<PreparedImage> {
  if (file.type && !file.type.startsWith('image/')) throw new BoardImageProblem('Only pictures can go on the board');
  if (file.type === 'image/svg+xml') throw new BoardImageProblem('SVG drawings can’t go on the board — paste a photo or screenshot');
  const img = await decode(file);
  try {
    if (!img.width || !img.height) throw new BoardImageProblem('That picture’s size can’t be read');
    let scale = Math.min(1, BOARD_IMAGE_MAX_SIDE / Math.max(img.width, img.height));
    const keepAlpha = /png|webp|gif/.test(file.type) && hasAlpha(img.source, img.width, img.height);
    for (let attempt = 0; attempt < 4; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new BoardImageProblem('This device couldn’t prepare the picture');
      if (!keepAlpha) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
      const blob = keepAlpha ? await toBlob(canvas, 'image/png') : await toBlob(canvas, 'image/jpeg', attempt === 0 ? 0.85 : 0.75);
      if (!blob) throw new BoardImageProblem('This device couldn’t prepare the picture');
      if (blob.size <= BOARD_IMAGE_MAX_BYTES) return { blob, width: canvas.width, height: canvas.height };
      scale *= 0.75;
    }
    throw new BoardImageProblem('That picture is too big even made smaller');
  } finally {
    img.close();
  }
}

/** A failed upload in words for the placeholder. */
export function uploadProblem(err: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'You’re offline — tap Retry once you’re back online';
  if (err instanceof BoardImageProblem) return err.message;
  const status = (err as { status?: number }).status;
  if (status === 413) return 'That picture is too big (5 MB at most)';
  if (status === 415) return 'Only photos and pictures (JPEG, PNG or WebP) can go on the board';
  if (status === 409) return 'This call has ended';
  if (status === 429) return 'This call has as many pictures as it can hold';
  if ((err as Error)?.name === 'AbortError' || (err as Error)?.message === 'timeout') return 'The upload took too long — check the connection and Retry';
  return err instanceof Error && err.message && err.message !== 'Failed to fetch' ? err.message : 'Couldn’t upload it — check the connection and Retry';
}

/** Upload with a time limit (a stalled connection fails visibly instead of spinning forever). */
export async function sendBoardImage(callId: string, image: PreparedImage): Promise<{ key: string; width: number; height: number }> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      uploadBoardImage(callId, image.blob),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), BOARD_UPLOAD_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The images among a clipboard / drop's files (at most `max`). */
export function imageFiles(list: FileList | File[] | null | undefined, max = 4): File[] {
  if (!list) return [];
  return Array.from(list).filter((f) => f.type.startsWith('image/') && f.type !== 'image/svg+xml').slice(0, max);
}
