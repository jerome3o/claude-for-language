/**
 * 🌍 Map quiz — sharing: the phone's share sheet when there is one, else the clipboard (else a hidden textarea).
 * Returns how it went, for the toast.
 */
export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

export function canShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the old way
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function shareOrCopy(text: string, opts: { title?: string; url?: string } = {}): Promise<ShareOutcome> {
  if (canShare()) {
    try {
      await navigator.share(opts.url && !text.includes(opts.url) ? { title: opts.title, text, url: opts.url } : { title: opts.title, text });
      return 'shared';
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
      // Not allowed here (desktop, an iframe…): copy instead.
    }
  }
  return (await copyText(text)) ? 'copied' : 'failed';
}
