import { test, expect, APIRequestContext, Browser, Page } from '@playwright/test';
import { pressJoin } from './fixtures/calls';

/**
 * 🎧 Noise cancellation (docs/VIDEO_CALLS.md "Noise cancellation"): Strong runs our own network in an
 * AudioWorklet between my mic and what is sent. What must hold, checked on what the OTHER browser receives:
 * muted is silence in every mode and through every switch; the mic is never lost when Strong can't run; my
 * recording keeps the standard mic; nothing is left open afterwards.
 *
 * Chromium's fake microphone beeps twice a second, so "she hears me" is received energy above nothing.
 */

const API = process.env.E2E_API_URL || 'http://localhost:8787';

test.use({
  actionTimeout: 15_000,
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  },
});

async function api<T = unknown>(request: APIRequestContext, path: string, opts: { method?: 'GET' | 'POST'; token?: string; data?: unknown } = {}): Promise<T> {
  const res = await request.fetch(`${API}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    data: opts.data === undefined ? undefined : JSON.stringify(opts.data),
  });
  if (!res.ok()) throw new Error(`${opts.method ?? 'GET'} ${path} → ${res.status()} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

async function seedUser(request: APIRequestContext, tag: string, name: string): Promise<{ id: string; email: string; token: string }> {
  const email = `noise-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.e2e`;
  const r = await api<{ user: { id: string }; session_token: string }>(request, '/api/test/auth', { method: 'POST', data: { email, name } });
  return { id: r.user.id, email, token: r.session_token };
}

interface Spy {
  mics: MediaStreamTrack[];
  pcs: RTCPeerConnection[];
  contexts: AudioContext[];
  recorded: string[];
}

/** Keep what the page opens: microphones, peer connections, audio contexts with a worklet, recorded tracks. */
function spy() {
  const s: Spy = { mics: [], pcs: [], contexts: [], recorded: [] };
  (window as unknown as { __spy: Spy }).__spy = s;
  const md = navigator.mediaDevices;
  const gum = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    const stream = await gum(c);
    s.mics.push(...stream.getAudioTracks());
    return stream;
  };
  const Pc = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Pc {
    constructor(c?: RTCConfiguration) {
      super(c);
      s.pcs.push(this);
    }
  };
  const add = AudioWorklet.prototype.addModule;
  const Ctx = window.AudioContext;
  window.AudioContext = class extends Ctx {
    constructor(o?: AudioContextOptions) {
      super(o);
      if (o?.sampleRate === 48000) s.contexts.push(this);
    }
  };
  AudioWorklet.prototype.addModule = add;
  const Rec = window.MediaRecorder;
  window.MediaRecorder = class extends Rec {
    constructor(stream: MediaStream, o?: MediaRecorderOptions) {
      super(stream, o);
      s.recorded.push(...stream.getAudioTracks().map((t) => t.id));
    }
  };
}

async function openAs(browser: Browser, token: string): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 412, height: 915 } });
  await ctx.addInitScript(spy);
  const page = await ctx.newPage();
  await page.goto(`/?session_token=${token}`);
  await page.locator('.header').waitFor({ timeout: 30000 });
  return page;
}

async function twoPeople(browser: Browser, request: APIRequestContext) {
  const tutor = await seedUser(request, 'tutor', '明慧 Minghui');
  const student = await seedUser(request, 'student', 'Jerome');
  const rel = await api<{ data: { id: string } }>(request, '/api/relationships', { method: 'POST', token: tutor.token, data: { recipient_email: student.email, role: 'tutor' } });
  await api(request, `/api/relationships/${rel.data.id}/accept`, { method: 'POST', token: student.token });
  const call = await api<{ call: { id: string } }>(request, '/api/calls', { method: 'POST', token: tutor.token, data: { relationship_id: rel.data.id } });
  return { me: await openAs(browser, student.token), her: await openAs(browser, tutor.token), callId: call.call.id };
}

const connected = (page: Page) =>
  expect.poll(() => page.getByTestId('remote-video').evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 30000 }).toBeGreaterThan(0);

/** What this page received of the other mic over `ms`: its loudness (RMS), from the receiver's own statistics. */
async function heard(page: Page, ms = 1500): Promise<number> {
  return page.evaluate(async (ms) => {
    const s = (window as unknown as { __spy: Spy }).__spy;
    const read = async () => {
      const pc = s.pcs.filter((p) => p.connectionState === 'connected').at(-1)!;
      const mic = pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio')!;
      let e = 0;
      let d = 0;
      (await mic.receiver.getStats()).forEach((r) => {
        if (r.type === 'inbound-rtp') {
          e = r.totalAudioEnergy;
          d = r.totalSamplesDuration;
        }
      });
      return { e, d };
    };
    const a = await read();
    await new Promise((r) => setTimeout(r, ms));
    const b = await read();
    return Math.sqrt(Math.max(0, b.e - a.e) / Math.max(1e-6, b.d - a.d));
  }, ms);
}

/** Is the track on the wire the microphone itself (Standard) or a cleaned copy (Strong)? */
const sentIsMic = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __spy: Spy }).__spy;
    const pc = s.pcs.filter((p) => p.connectionState === 'connected').at(-1)!;
    const t = pc.getTransceivers().find((x) => x.sender.track?.kind === 'audio')!.sender.track!;
    return s.mics.some((m) => m.id === t.id);
  });

const openContexts = (page: Page) => page.evaluate(() => (window as unknown as { __spy: Spy }).__spy.contexts.filter((c) => c.state !== 'closed').length);
const liveMics = (page: Page) => page.evaluate(() => (window as unknown as { __spy: Spy }).__spy.mics.filter((t) => t.readyState === 'live').length);

async function openDevices(page: Page) {
  await page.getByLabel('More').click();
  await page.getByTestId('menu-devices').click();
  await expect(page.getByTestId('noise-setting')).toBeVisible();
}
const closeDevices = (page: Page) => page.getByTestId('devices-sheet').getByLabel('Close').click();

const HEARD = 0.002;
const SILENT = 0.0002;

test('Strong: chosen before joining, she hears me through it; muted stays silent through every switch; nothing is left open', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const { me, her, callId } = await twoPeople(browser, request);

  await me.goto(`/calls/${callId}`);
  await expect(me.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await me.getByTestId('open-devices').click();
  await expect(me.getByTestId('noise-standard')).toBeChecked();
  await me.getByTestId('noise-strong').check();
  await expect(me.getByTestId('noise-setting')).toContainText('can’t remove other people talking');
  // Remembered on this device; nothing runs before the call.
  expect(await me.evaluate(() => JSON.parse(localStorage.getItem('call-devices-v1')!).noise)).toBe('strong');
  expect(await openContexts(me)).toBe(0);
  await closeDevices(me);
  await pressJoin(me);

  await her.goto(`/calls/${callId}`);
  await expect(her.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await pressJoin(her);
  await connected(her);
  await connected(me);

  await openDevices(me);
  await expect(me.getByTestId('noise-setting')).toHaveAttribute('data-active', 'strong', { timeout: 15000 });
  expect(await sentIsMic(me)).toBe(false);
  await expect.poll(() => heard(her), { timeout: 20000 }).toBeGreaterThan(HEARD);
  // My recording is made from the microphone itself.
  const rec = await me.evaluate(() => {
    const s = (window as unknown as { __spy: Spy }).__spy;
    return { n: s.recorded.length, mic: s.recorded.every((id) => s.mics.some((m) => m.id === id)) };
  });
  expect(rec).toEqual({ n: 1, mic: true });

  // Mute in Strong: nothing arrives, and still nothing while the mode goes back and forth and the mic is chosen anew.
  await closeDevices(me);
  await me.getByTestId('call-mic').click();
  await me.waitForTimeout(700); // what was already on its way
  expect(await heard(her, 2000)).toBeLessThan(SILENT);
  const through = heard(her, 9000);
  await openDevices(me);
  await me.getByTestId('noise-standard').check();
  await me.waitForTimeout(500);
  await me.getByTestId('noise-strong').check();
  await expect(me.getByTestId('noise-setting')).toHaveAttribute('data-active', 'strong', { timeout: 15000 });
  await me.waitForTimeout(500);
  const other = await me.getByTestId('device-audio').evaluate((s: HTMLSelectElement) => [...s.options].map((o) => o.value).find((v) => v !== s.value)!);
  await me.getByTestId('device-audio').selectOption(other);
  await expect.poll(() => liveMics(me)).toBe(1);
  await expect(me.getByTestId('noise-setting')).toHaveAttribute('data-active', 'strong', { timeout: 15000 });
  expect(await through).toBeLessThan(SILENT);
  await closeDevices(me);
  await me.getByTestId('call-mic').click();
  await expect.poll(() => heard(her), { timeout: 15000 }).toBeGreaterThan(HEARD);

  // Many switches: one audio engine at a time, none in Standard.
  await openDevices(me);
  for (let i = 0; i < 4; i++) {
    await me.getByTestId('noise-standard').check();
    await me.getByTestId('noise-strong').check();
  }
  await expect(me.getByTestId('noise-setting')).toHaveAttribute('data-active', 'strong', { timeout: 15000 });
  await expect.poll(() => openContexts(me)).toBe(1);
  await me.getByTestId('noise-standard').check();
  await expect.poll(() => openContexts(me)).toBe(0);
  // replaceTrack and the engine's close both finish later, in either order.
  await expect.poll(() => sentIsMic(me)).toBe(true);
  await expect.poll(() => heard(her), { timeout: 15000 }).toBeGreaterThan(HEARD);
  await me.getByTestId('noise-strong').check();
  await expect(me.getByTestId('noise-setting')).toHaveAttribute('data-active', 'strong', { timeout: 15000 });
  await closeDevices(me);

  // Leave: the microphone and the audio engine close.
  await me.getByLabel('More').click();
  await me.getByTestId('menu-leave').click();
  await expect(me.getByTestId('call-left')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => liveMics(me)).toBe(0);
  await expect.poll(() => openContexts(me)).toBe(0);
});

test('Strong can\'t start: a note, and she still hears me on Standard — also when it breaks in the call', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const { me, her, callId } = await twoPeople(browser, request);
  // Only the download of the weights (the dev server also serves their address as a module under that name).
  await me.route(/gtcrn.*\.bin/, (r) => (r.request().resourceType() === 'fetch' ? r.abort() : r.continue()));
  await me.evaluate(() => localStorage.setItem('call-devices-v1', JSON.stringify({ noise: 'strong' })));
  await me.goto(`/calls/${callId}`);
  await expect(me.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await pressJoin(me);
  await her.goto(`/calls/${callId}`);
  await expect(her.getByTestId('join-call')).toBeEnabled({ timeout: 20000 });
  await pressJoin(her);
  await connected(her);
  await expect(me.getByTestId('noise-fallback-toast')).toContainText('your mic is on Standard');
  await expect.poll(() => heard(her), { timeout: 20000 }).toBeGreaterThan(HEARD);
  expect(await sentIsMic(me)).toBe(true);
  expect(await openContexts(me)).toBe(0);

  // The network is back: Try again.
  await me.unroute(/gtcrn.*\.bin/);
  await openDevices(me);
  await expect(me.getByTestId('noise-fallback')).toBeVisible();
  await me.getByTestId('noise-retry').click();
  await expect(me.getByTestId('noise-setting')).toHaveAttribute('data-active', 'strong', { timeout: 15000 });
  await expect(me.getByTestId('noise-fallback')).toHaveCount(0);

  // The audio engine dies in the middle of the call.
  await me.evaluate(() => (window as unknown as { __spy: Spy }).__spy.contexts.at(-1)!.close());
  await expect(me.getByTestId('noise-fallback')).toContainText('stopped, so your mic is on Standard', { timeout: 10000 });
  expect(await sentIsMic(me)).toBe(true);
  await expect.poll(() => heard(her), { timeout: 15000 }).toBeGreaterThan(HEARD);
});
