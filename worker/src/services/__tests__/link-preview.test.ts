import { describe, it, expect, vi } from 'vitest';
import { e2eLinkPreview, fetchLinkPreview, parseLinkPreview, safePreviewUrl } from '../link-preview';

describe('link previews', () => {
  it('refuses URLs that must not be fetched', () => {
    for (const u of ['ftp://x.com/a', 'http://localhost/', 'http://127.0.0.1/', 'http://10.0.0.1/', 'http://192.168.1.2/', 'http://172.20.0.1/',
      'http://169.254.169.254/latest', 'http://[::1]/', 'http://user:pw@x.com/', 'http://x.com:8080/', 'http://printer.local/', 'not a url', 'http://intranet/']) {
      expect(safePreviewUrl(u), u).toBeNull();
    }
    expect(safePreviewUrl('https://en.wikipedia.org/wiki/Tea')?.hostname).toBe('en.wikipedia.org');
    expect(safePreviewUrl('http://8.8.8.8/')).not.toBeNull();
  });

  it('reads Open Graph, falls back to Twitter / <title> / the host, and resolves the image', () => {
    const html = `<html><head><title>Ignored</title>
      <meta property="og:title" content="Chinese cuisine &amp; tea">
      <meta name='description' content='Plain description'>
      <meta property="og:description" content="Cuisines of China – a &quot;huge&quot; topic">
      <meta property="og:image" content="/img/dish.jpg"></head><body></body></html>`;
    expect(parseLinkPreview(html, 'https://www.example.com/food')).toEqual({
      url: 'https://www.example.com/food',
      title: 'Chinese cuisine & tea',
      description: 'Cuisines of China – a "huge" topic',
      image: 'https://www.example.com/img/dish.jpg',
      site_name: 'example.com',
    });
    expect(parseLinkPreview('<title> 汉语  学习 </title><meta name="twitter:image" content="javascript:alert(1)">', 'https://a.cn/')).toEqual({
      url: 'https://a.cn/', title: '汉语 学习', description: null, image: null, site_name: 'a.cn',
    });
    expect(parseLinkPreview('<p>no title</p>', 'https://a.cn/')).toBeNull();
  });

  it('fetches HTML, takes images as their own preview, and gives up quietly', async () => {
    const page = new Response('<head><meta property="og:title" content="Hi"><meta property="og:site_name" content="Site"></head>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    const f = vi.fn(async () => page) as unknown as typeof fetch;
    expect(await fetchLinkPreview('https://x.com/a', f)).toMatchObject({ title: 'Hi', site_name: 'Site' });
    const img = vi.fn(async () => new Response('x', { headers: { 'Content-Type': 'image/png' } })) as unknown as typeof fetch;
    expect(await fetchLinkPreview('https://x.com/a.png', img)).toMatchObject({ image: 'https://x.com/a.png', title: null });
    expect(await fetchLinkPreview('https://x.com/a', vi.fn(async () => new Response('nope', { status: 404 })) as unknown as typeof fetch)).toBeNull();
    expect(await fetchLinkPreview('https://x.com/a', vi.fn(async () => { throw new Error('down'); }) as unknown as typeof fetch)).toBeNull();
    const never = vi.fn();
    expect(await fetchLinkPreview('http://127.0.0.1/', never as unknown as typeof fetch)).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });

  it('checks every redirect hop: a public page redirecting to a private address is never fetched', async () => {
    const seen: string[] = [];
    const f = vi.fn(async (u: string) => {
      seen.push(u);
      if (u === 'https://x.com/a') return new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest' } });
      return new Response('<title>secret</title>', { headers: { 'Content-Type': 'text/html' } });
    }) as unknown as typeof fetch;
    expect(await fetchLinkPreview('https://x.com/a', f)).toBeNull();
    expect(seen).toEqual(['https://x.com/a']);

    const ok = vi.fn(async (u: string) => u === 'https://x.com/old'
      ? new Response(null, { status: 301, headers: { Location: '/new' } })
      : new Response('<title>New page</title>', { headers: { 'Content-Type': 'text/html' } })) as unknown as typeof fetch;
    expect(await fetchLinkPreview('https://x.com/old', ok)).toMatchObject({ url: 'https://x.com/new', title: 'New page' });

    const loop = vi.fn(async () => new Response(null, { status: 302, headers: { Location: 'https://x.com/a' } })) as unknown as typeof fetch;
    expect(await fetchLinkPreview('https://x.com/a', loop)).toBeNull();
  });

  it('YouTube links take their card from oEmbed + the public thumbnail, else the page as before', async () => {
    const link = 'https://www.youtube.com/watch?v=abcdEFGhijk&list=PLLGT0cEMIAze5tmNSlEvUKo-abcdefg&index=5';
    const seen: string[] = [];
    const oembed = vi.fn(async (u: string) => {
      seen.push(u);
      return Response.json({ title: '中文听力 &amp; 练习', author_name: 'Example Channel', thumbnail_url: 'https://i.ytimg.com/vi/x/hqdefault.jpg' });
    }) as unknown as typeof fetch;
    expect(await fetchLinkPreview(link, oembed)).toEqual({
      url: link,
      title: '中文听力 & 练习',
      description: 'Example Channel',
      image: 'https://i.ytimg.com/vi/abcdEFGhijk/mqdefault.jpg',
      site_name: 'YouTube',
    });
    expect(seen).toEqual([`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=abcdEFGhijk')}`]);
    // oEmbed has nothing (a made-up / private video): the page's own tags, as for any link.
    const fallback = vi.fn(async (u: string) => u.includes('/oembed')
      ? new Response('Not Found', { status: 404 })
      : new Response('<title>Some video - YouTube</title>', { headers: { 'Content-Type': 'text/html' } })) as unknown as typeof fetch;
    expect(await fetchLinkPreview('https://youtu.be/abcdEFGhijk', fallback)).toMatchObject({ title: 'Some video - YouTube' });
  });
});

describe('link previews: SSRF edge cases (Dec 2026)', () => {
  it('a trailing dot, internal-only names and reserved ranges are refused', () => {
    for (const u of [
      'http://localhost./', 'http://LOCALHOST/', 'http://printer.local./', 'http://metadata.google.internal/', 'http://nas.lan/',
      'http://router.home.arpa/', 'http://2130706433/', 'http://0x7f.1/', 'http://127.1/', 'http://0177.0.0.1/', 'http://127.0.0.1./',
      'http://[::ffff:127.0.0.1]/', 'http://198.18.0.1/', 'http://192.0.0.1/', 'http://100.100.100.100/', 'http://0.0.0.0/', 'http://255.255.255.255/',
      'javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'https://a.com:4443/',
    ]) {
      expect(safePreviewUrl(u), u).toBeNull();
    }
    expect(safePreviewUrl('https://www.bilibili.com/video/x')?.hostname).toBe('www.bilibili.com');
  });

  it('a redirect to a trailing-dot localhost is never followed', async () => {
    const seen: string[] = [];
    const f = vi.fn(async (u: string) => {
      seen.push(u);
      return new Response(null, { status: 301, headers: { Location: 'http://localhost./admin' } });
    }) as unknown as typeof fetch;
    expect(await fetchLinkPreview('https://x.com/a', f)).toBeNull();
    expect(seen).toEqual(['https://x.com/a']);
  });

  it('the E2E stand-in never fetches and answers only safe URLs', () => {
    expect(e2eLinkPreview('https://www.example.com/tea')).toMatchObject({ title: 'Preview of example.com', site_name: 'example.com', image: null });
    expect(e2eLinkPreview('https://example.com/no-preview')).toBeNull();
    expect(e2eLinkPreview('http://127.0.0.1/')).toBeNull();
  });
});
