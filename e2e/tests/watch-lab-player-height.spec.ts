import { test, expect, type BrowserType, type LaunchOptions } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 📺 Watch, the Lab app's black picture (docs/WATCH.md "The black picture"): on Jerome's Pixel the YouTube
 * iframe was 443 × 0 px (`watch.player_ready { frame_w: 443, frame_h: 0 }`). Compose's AndroidView gave the
 * WebView WRAP_CONTENT LayoutParams, and Chromium's WebView answers a WRAP_CONTENT height with Blink's
 * ForceZeroLayoutHeight: the page is laid out in a viewport 0 px tall, so `height:100%` is 0.
 *
 * Headless Chromium has a real viewport and never showed it; `--blink-settings=forceZeroLayoutHeight=true`
 * turns on the same Blink setting, which reproduces the collapse exactly. This spec loads the Lab app's
 * embed page (pulled out of YouTubePlayer.kt, so it tests what ships) under that setting with a stand-in
 * YouTube API (no YouTube frame, no network): the player must still be the WebView's full height. A copy
 * of the old page's CSS shows the setting really collapses percentage heights (so the check can't pass
 * by accident). Needs no app server.
 */

const KT = resolve(__dirname, '../../android-lab/app/src/main/java/dev/jeromeswannack/chineselearning/lab/ui/watch/YouTubePlayer.kt');
const BASE = 'https://chinese-learning-2x9.pages.dev/';
const W = 443;
const H = 249;

/** The page YouTubePage.html builds, with its Kotlin templates filled in. */
function labPage(): string {
  const src = readFileSync(KT, 'utf8');
  const start = src.indexOf('return """') + 'return """'.length;
  const html = src.slice(start, src.indexOf('"""', start))
    .replace(/\$videoId/g, 'dQw4w9WgXcQ').replace(/\$start/g, '0')
    .replace(/\$origin/g, BASE.replace(/\/$/, '')).replace(/\$r/g, '1.00');
  expect(html).not.toMatch(/\$[a-zA-Z]/);
  return html;
}

/** The page before the fix: percentage heights all the way down. */
const OLD_PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;padding:0;background:#000;width:100%;height:100%;overflow:hidden}#p{position:absolute;top:0;left:0;width:100%;height:100%}</style>
</head><body><div id="p"></div><script>
var player=null;
function onYouTubeIframeAPIReady(){
 player=new YT.Player('p',{videoId:'dQw4w9WgXcQ',width:'100%',height:'100%',events:{onReady:function(){var f=document.querySelector('iframe');LabWatch.onReady(f?f.clientWidth:0,f?f.clientHeight:0,innerHeight);}}});
}
</script><script src="https://www.youtube.com/iframe_api"></script></body></html>`;

/** Stand-in for https://www.youtube.com/iframe_api: an empty iframe sized like YouTube's (attributes). */
const STAND_IN_API = `
window.YT = { Player: function (id, o) {
  var el = typeof id === 'string' ? document.getElementById(id) : id;
  var f = document.createElement('iframe');
  f.id = el.id; f.setAttribute('width', o.width); f.setAttribute('height', o.height); f.src = 'about:blank';
  el.parentNode.replaceChild(f, el);
  var p = this;
  p.getIframe = function () { return f; };
  p.setSize = function (w, h) { f.setAttribute('width', w); f.setAttribute('height', h); };
  ['playVideo', 'pauseVideo', 'seekTo', 'setPlaybackRate'].forEach(function (k) { p[k] = function () {}; });
  p.getCurrentTime = function () { return 0; }; p.getDuration = function () { return 60; };
  p.getPlayerState = function () { return 1; }; p.getVideoData = function () { return { title: '' }; };
  setTimeout(function () { o.events.onReady({ target: p }); }, 30);
} };
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();`;

type Sizes = { ready: [number, number, number]; later: [number, number, number] | null };

type Launch = { browserType: BrowserType; launchOptions: LaunchOptions };

/** A browser of its own (the setting is a launch switch), with the project's launch options. */
function launch({ browserType, launchOptions }: Launch, zeroLayoutHeight: boolean) {
  return browserType.launch({
    ...launchOptions,
    args: [...(launchOptions.args ?? []), ...(zeroLayoutHeight ? ['--blink-settings=forceZeroLayoutHeight=true'] : [])],
  });
}

async function playerSize(l: Launch, html: string, zeroLayoutHeight: boolean, waitForLater: boolean): Promise<Sizes> {
  const browser = await launch(l, zeroLayoutHeight);
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      w.__ready = null;
      w.__later = null;
      w.LabWatch = {
        onReady: (a: number, b: number, c: number) => { w.__ready = [a, b, c]; },
        onSize: (a: number, b: number, c: number) => { w.__later = [a, b, c]; },
        onTick() {}, onError() {}, onScriptError() {},
      };
    });
    await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: STAND_IN_API }));
    await page.route(BASE, (r) => r.fulfill({ contentType: 'text/html', body: html }));
    await page.route(/^(?!https:\/\/(www\.youtube\.com\/iframe_api|chinese-learning-2x9\.pages\.dev\/$))/, (r) => r.abort());
    await page.goto(BASE);
    await page.waitForFunction(() => (window as unknown as { __ready: unknown }).__ready, null, { timeout: 5000 });
    if (waitForLater) await page.waitForFunction(() => (window as unknown as { __later: unknown }).__later, null, { timeout: 6000 });
    return await page.evaluate(() => {
      const w = window as unknown as { __ready: [number, number, number]; __later: [number, number, number] | null };
      return { ready: w.__ready, later: w.__later };
    });
  } finally {
    await browser.close();
  }
}

test.describe('Watch: the Lab app player is never 0 px tall', () => {
  test('the old page collapses to 0 px under a WRAP_CONTENT WebView (the bug, reproduced)', async ({ playwright, launchOptions }) => {
    const l = { browserType: playwright.chromium, launchOptions };
    expect((await playerSize(l, OLD_PAGE, false, false)).ready.slice(0, 2)).toEqual([W, H]);
    expect((await playerSize(l, OLD_PAGE, true, false)).ready.slice(0, 2)).toEqual([W, 0]);
  });

  test('the Lab page keeps the full height, at ready and 3 s later', async ({ playwright, launchOptions }) => {
    const l = { browserType: playwright.chromium, launchOptions };
    const zero = await playerSize(l, labPage(), true, true);
    expect(zero.ready[0]).toBe(W);
    expect(zero.ready[1]).toBe(H);
    expect(zero.later?.slice(0, 2)).toEqual([W, H]);
    const normal = await playerSize(l, labPage(), false, false);
    expect(normal.ready.slice(0, 2)).toEqual([W, H]);
  });

  test('the size Kotlin pushes wins (labSize → setSize in px)', async ({ playwright, launchOptions }) => {
    const browser = await launch({ browserType: playwright.chromium, launchOptions }, true);
    try {
      const page = await browser.newPage({ viewport: { width: W, height: H } });
      await page.addInitScript(() => {
        (window as unknown as Record<string, unknown>).LabWatch = { onReady() {}, onSize() {}, onTick() {}, onError() {}, onScriptError() {} };
      });
      await page.route('https://www.youtube.com/iframe_api', (r) => r.fulfill({ contentType: 'text/javascript', body: STAND_IN_API }));
      await page.route(BASE, (r) => r.fulfill({ contentType: 'text/html', body: labPage() }));
      await page.goto(BASE);
      await page.waitForFunction(() => document.querySelector('iframe'));
      const size = await page.evaluate(() => {
        (window as unknown as { labSize: (w: number, h: number) => void }).labSize(400, 225);
        const f = document.querySelector('iframe') as HTMLIFrameElement;
        return [f.clientWidth, f.clientHeight, Number(f.getAttribute('height'))];
      });
      expect(size).toEqual([400, 225, 225]);
    } finally {
      await browser.close();
    }
  });
});
