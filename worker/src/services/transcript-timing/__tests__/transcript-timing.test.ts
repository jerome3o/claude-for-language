/**
 * Checking a transcript's timing (docs/PODCASTS.md "Checking the timing"), the way Jerome asked:
 * make an audio file whose words are known, cut the snippets where the transcript says the words
 * are, transcribe them again and see whether the text is the same — and where it really is.
 *
 * The file is a synthetic VBR MP3 (real frame headers, silent payloads) whose every frame carries
 * its own index in its last bytes. The stand-in transcriber reads those indices out of the bytes
 * it is given, so it only "hears" the words that are really inside the cut: a wrong cut gives the
 * wrong text. It hears the known lines at their stored times shifted by an injected offset /
 * drift, and the check must find exactly that.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import transcriptTimingRoutes from '../../../routes/transcript-timing';
import { emptyFrame, readFrameHeader, xingFrame, type Mp3Format } from '../../audio-lessons/mp3';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { episodeIdFor, insertEpisode, updateEpisode } from '../../podcasts/store';
import { insertVideo, updateVideo } from '../../watch/store';
import { estimateOffset, fitDrift, hanOnly, heardChars, lcsPairs, pickSamples, summarizeTiming, textSimilarity, type TimingSample } from '../compare';
import { clipRange, describeMp3, indexMp3, NotMp3Error, seekErrorMs, timeAtByte } from '../mp3-index';
import {
  createTimingCheck,
  getTimingCheck,
  parseResult,
  predictedOffset,
  runTimingCheckJob,
  standInClipTranscriber,
  standInVideoReader,
  timingCheckView,
  type ClipTranscriber,
  type TimingCheckMessage,
} from '../job';

// ---------------------------------------------------------------- the pure comparison

describe('comparing a stored line with what was heard', () => {
  it('compares Han characters only: simplified, numbers as hanzi, punctuation / Latin ignored', () => {
    expect(hanOnly('你好，世界！OK')).toBe('你好世界');
    expect(hanOnly('我們有3個人')).toBe('我们有三个人');
    expect(textSimilarity('我们今天去公园。', '我们今天去公园')).toBe(1);
    expect(textSimilarity('我们今天去公园。', '我們今天去公園')).toBe(1);
    expect(textSimilarity('我们今天去公园', '今天去')).toBeCloseTo((2 * 3) / 10, 5);
    expect(textSimilarity('', '')).toBe(1);
    expect(textSimilarity('你好', '')).toBe(0);
    expect(lcsPairs([...'abcd'], [...'xbxd'])).toEqual([[1, 1], [3, 3]]);
  });

  it('finds where a line is heard inside a wider window (median of the matched characters)', () => {
    const stored = { start_ms: 10_000, end_ms: 12_000, text: '我今天很高兴' };
    // Heard 700 ms later, with a neighbour's words around it.
    const heard = heardChars([
      { text: '对了', start_ms: 9000, end_ms: 9800 },
      ...[...'我今天很高兴'].map((ch, k) => ({ text: ch, start_ms: 10_700 + k * 333.3, end_ms: 10_700 + (k + 1) * 333.3 })),
      { text: '你呢', start_ms: 13_000, end_ms: 13_600 },
    ]);
    const est = estimateOffset(stored, heard);
    expect(est.coverage).toBe(1);
    expect(Math.abs(est.offset_ms! - 700)).toBeLessThanOrEqual(5);
    // Too little of it heard → no offset.
    expect(estimateOffset(stored, heardChars([{ text: '我', start_ms: 0, end_ms: 100 }])).offset_ms).toBeNull();
  });

  it('picks samples spread over the whole episode by time, skipping very short lines', () => {
    const segs = Array.from({ length: 100 }, (_, i) => ({ start_ms: i * 10_000, text: i % 10 === 3 ? '嗯。' : '这是一个比较长的句子。' }));
    const picked = pickSamples(segs, 12);
    expect(picked).toHaveLength(12);
    expect(picked[0]).toBe(0);
    expect(picked[picked.length - 1]).toBe(99);
    expect(picked.some((i) => i % 10 === 3)).toBe(false);
    expect(pickSamples(segs.slice(0, 5), 12)).toEqual([0, 1, 2, 4]);
  });

  it('fits the drift (ms per minute) through the offsets', () => {
    const pts = Array.from({ length: 10 }, (_, k) => ({ at_ms: k * 120_000, offset_ms: 300 + 1000 * (k * 2) }));
    const fit = fitDrift(pts)!;
    expect(fit.drift_ms_per_min).toBe(1000);
    expect(fit.intercept_ms).toBe(300);
    expect(fit.offset_start_ms).toBe(300);
    expect(fit.offset_end_ms).toBe(300 + 18_000);
    expect(fitDrift([{ at_ms: 0, offset_ms: 1 }])).toBeNull();
  });

  it('says aligned / constant offset / drifting / unreliable', () => {
    const mk = (offset: (t: number) => number | null, sim = 0.95): TimingSample[] =>
      Array.from({ length: 12 }, (_, k) => ({ index: k, start_ms: k * 60_000, end_ms: k * 60_000 + 8000, stored: 'x', heard: 'x', similarity: sim, offset_ms: offset(k * 60_000) }));
    expect(summarizeTiming(mk(() => 60)).verdict).toBe('aligned');
    const c = summarizeTiming(mk(() => -800));
    expect(c.verdict).toBe('constant_offset');
    expect(c.median_offset_ms).toBe(-800);
    expect(c.explanation).toMatch(/speech comes before its text/);
    const d = summarizeTiming(mk((t) => -t / 60));
    expect(d.verdict).toBe('drifting');
    expect(d.drift_ms_per_min).toBe(-1000);
    expect(d.explanation).toMatch(/AHEAD/);
    expect(summarizeTiming(mk(() => null)).verdict).toBe('unreliable');
    expect(summarizeTiming(mk((t) => (t < 300_000 ? 0 : null))).verdict).toBe('unreliable'); // found in fewer than half
    // Low similarity of the exact cuts alone is a symptom, not unreliability.
    expect(summarizeTiming(mk(() => 0, 0.2)).verdict).toBe('aligned');
  });

  it('centres the next window on the offsets found so far', () => {
    expect(predictedOffset([], 5000)).toBe(0);
    const s = (start: number, off: number | null): TimingSample => ({ index: 0, start_ms: start, end_ms: start + 1, stored: '', heard: '', similarity: 1, offset_ms: off });
    expect(predictedOffset([s(0, 500)], 60_000)).toBe(500);
    expect(predictedOffset([s(0, 0), s(60_000, 1000), s(90_000, null)], 120_000)).toBe(2000);
  });
});

// ---------------------------------------------------------------- a synthetic MP3 with frame markers

const FMT: Mp3Format = { version: 3, sampleRate: 48_000, channelMode: 3 }; // MPEG-1, 48 kHz: 24 ms frames, sizes exact (3 × kbps bytes)
const FRAME_MS = 24;

function markedFrame(kbps: number, index: number): Uint8Array {
  const f = emptyFrame(kbps, FMT);
  new DataView(f.buffer).setUint32(f.length - 4, index);
  return f;
}

interface Synth {
  bytes: Uint8Array;
  frames: number;
  /** Byte offset of each audio frame. */
  offsets: number[];
}

/** `ms` of audio; `kbpsAt(k)` picks each frame's bitrate; optional ID3v2 tag + Xing table in front. */
function synthMp3(ms: number, kbpsAt: (k: number) => number, opts: { id3?: number; xing?: boolean } = {}): Synth {
  const n = Math.round(ms / FRAME_MS);
  const frames = Array.from({ length: n }, (_, k) => markedFrame(kbpsAt(k), k));
  const rel: number[] = [];
  let audio = 0;
  for (const f of frames) {
    rel.push(audio);
    audio += f.length;
  }
  const head: Uint8Array[] = [];
  if (opts.id3) {
    const tag = new Uint8Array(10 + opts.id3);
    tag.set([0x49, 0x44, 0x33, 4, 0, 0]);
    const s = opts.id3;
    tag.set([(s >> 21) & 0x7f, (s >> 14) & 0x7f, (s >> 7) & 0x7f, s & 0x7f], 6);
    head.push(tag);
  }
  if (opts.xing) head.push(xingFrame(n, audio, rel, FMT));
  const headLen = head.reduce((a, b) => a + b.length, 0);
  const bytes = new Uint8Array(headLen + audio);
  let o = 0;
  for (const h of head) {
    bytes.set(h, o);
    o += h.length;
  }
  for (const f of frames) {
    bytes.set(f, o);
    o += f.length;
  }
  return { bytes, frames: n, offsets: rel.map((r) => r + headLen) };
}

/** The frame indices inside a cut (read from the markers). */
function markersIn(b: Uint8Array): number[] {
  const out: number[] = [];
  for (let o = 0; o + 4 <= b.length; ) {
    const h = readFrameHeader(b, o);
    if (!h) throw new Error(`not a frame at ${o}`);
    out.push(new DataView(b.buffer, b.byteOffset + o + h.size - 4, 4).getUint32(0));
    o += h.size;
  }
  return out;
}

async function* chunked(b: Uint8Array, size: number): AsyncGenerator<Uint8Array> {
  for (let o = 0; o < b.length; o += size) yield b.subarray(o, o + size);
}

/** VBR like speech: 32 kbps in pauses, 96–192 kbps while talking. */
const speechKbps = (k: number) => ((k >> 6) % 5 === 0 ? 32 : [96, 128, 160, 192][(k >> 3) % 4]);

describe('indexing and cutting an MP3 by time', () => {
  it('walks every frame of a chunked stream: ID3 tag, Xing table, VBR', async () => {
    const s = synthMp3(60_000, speechKbps, { id3: 3000, xing: true });
    const ix = await indexMp3(chunked(s.bytes, 777));
    expect(ix.offsets).toEqual(s.offsets);
    expect(ix.frameMs).toBe(FRAME_MS);
    expect(ix.id3Bytes).toBe(3010);
    expect(ix.xing?.toc).toHaveLength(100);
    expect(ix.xing?.frames).toBe(s.frames + 1);
    const d = describeMp3(ix);
    expect(d).toMatchObject({ format: 'mp3', vbr: true, frames: s.frames, duration_ms: 60_000, junk_bytes: 0 });
    expect(Object.keys(d.bitrates_kbps).sort()).toEqual(['128', '160', '192', '32', '96']);
    // The same from a ReadableStream.
    const ix2 = await indexMp3(new Blob([s.bytes]).stream());
    expect(ix2.offsets).toEqual(s.offsets);
    await expect(indexMp3(chunked(new Uint8Array(5000), 100))).rejects.toBeInstanceOf(NotMp3Error);
  });

  it('cuts exactly the frames that hold [start, end] — no padding', async () => {
    const s = synthMp3(120_000, speechKbps);
    const ix = await indexMp3(chunked(s.bytes, 4096));
    for (const [a, b] of [[0, 1000], [61_230, 69_870], [100_000, 100_010], [119_000, 125_000]]) {
      const r = clipRange(ix, a, b);
      const got = markersIn(s.bytes.subarray(r.byteStart, r.byteEnd));
      const first = Math.floor(a / FRAME_MS);
      const last = Math.min(s.frames - 1, Math.ceil(b / FRAME_MS) - 1);
      expect(got[0]).toBe(first);
      expect(got[got.length - 1]).toBe(last);
      expect(got).toHaveLength(last - first + 1);
      expect(r.startMs).toBe(first * FRAME_MS);
      expect(r.startMs).toBeLessThanOrEqual(a);
      expect(r.endMs).toBeGreaterThanOrEqual(Math.min(b, s.frames * FRAME_MS));
    }
  });

  it('measures how far a bitrate-arithmetic seek lands on VBR (and that CBR lands exactly)', async () => {
    const cbr = await indexMp3(chunked(synthMp3(300_000, () => 128).bytes, 65_536));
    for (const t of [0, 10_000, 150_000, 299_000]) expect(Math.abs(seekErrorMs(cbr, t).cbr)).toBeLessThanOrEqual(FRAME_MS);

    // First frame 32 kbps, then mostly speech: a CBR seek from the first frame's bitrate lands far too EARLY.
    const vbr = await indexMp3(chunked(synthMp3(300_000, speechKbps).bytes, 65_536));
    const at = (t: number) => seekErrorMs(vbr, t).cbr;
    expect(at(240_000)).toBeLessThan(-100_000);
    expect(Math.abs(at(240_000))).toBeGreaterThan(Math.abs(at(60_000)));
    // Loud first frame (an intro jingle at 192 kbps), quieter talk after: lands LATE = the speech gets ahead of the text.
    const loudFirst = await indexMp3(chunked(synthMp3(300_000, (k) => (k === 0 ? 192 : speechKbps(k))).bytes, 65_536));
    expect(seekErrorMs(loudFirst, 120_000).cbr).toBeGreaterThan(10_000);
    // With a Xing table it is far closer — but not exact.
    const toc = await indexMp3(chunked(synthMp3(300_000, speechKbps, { xing: true }).bytes, 65_536));
    const e = seekErrorMs(toc, 200_000);
    expect(e.toc).not.toBeNull();
    expect(Math.abs(e.toc!)).toBeLessThan(Math.abs(e.cbr));
    expect(timeAtByte(vbr, 0)).toBe(0);
  });
});

// ---------------------------------------------------------------- the job, end to end

const SENTENCES = ['我们今天去公园散步', '你周末一般做什么呢', '我常常在家看书学习', '有时候我去咖啡馆坐坐', '他说马上就到家了', '明天想跟同学去图书馆', '晚上十点以前一定回家', '这个菜好香啊快吃吧'];

/** A 10-minute episode: a line every 10 s, 7.2 s long, distinct neighbours. */
function episodeLines(ms = 600_000) {
  const out: Array<{ i: number; start_ms: number; end_ms: number; text: string; speaker: string | null; lang: 'zh'; pinyin: null; english: null }> = [];
  for (let t = 1000, i = 0; t + 8000 < ms; t += 10_000, i++) out.push({ i, start_ms: t, end_ms: t + 7200, text: `${SENTENCES[i % SENTENCES.length]}。`, speaker: '1', lang: 'zh', pinyin: null, english: null });
  return out;
}

/** The stand-in that hears only what is inside the BYTES it gets (the frame markers), with an injected offset. */
function hearingFromBytes(lines: ReturnType<typeof episodeLines>, offsetAt: (ms: number) => number): ClipTranscriber {
  const inner = standInClipTranscriber(lines, offsetAt);
  return async (bytes, mime) => {
    const m = markersIn(bytes);
    return inner(bytes, mime, { startMs: m[0] * FRAME_MS, endMs: (m[m.length - 1] + 1) * FRAME_MS });
  };
}

function memBucket() {
  const objects = new Map<string, Uint8Array>();
  const bucket = {
    async put(key: string, bytes: Uint8Array) {
      objects.set(key, bytes);
    },
    async get(key: string, opts?: { range?: { offset: number; length: number } }) {
      const o = objects.get(key);
      if (!o) return null;
      const part = opts?.range ? o.slice(opts.range.offset, opts.range.offset + opts.range.length) : o;
      return { body: new Blob([part]).stream(), arrayBuffer: async () => part.slice().buffer };
    },
  };
  return { bucket: bucket as unknown as R2Bucket, objects };
}

describe('runTimingCheckJob — a podcast episode', () => {
  let db: SqliteD1;
  let env: Record<string, unknown>;
  let id: string;
  let requeued: TimingCheckMessage[];
  const requeue = async (msg: TimingCheckMessage) => {
    requeued.push(msg);
  };
  const lines = episodeLines();

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.exec("INSERT INTO users (id, email, name) VALUES ('admin', 'a@example.com', 'A')");
    const feed = { feed_url: 'https://feeds.example.com/show.rss', title: 'Show', image_url: null };
    const ep = { guid: 'ep-1', title: 'Episode 1', published_at: null, duration_s: 600, enclosure_url: 'https://cdn.example.com/ep1.mp3', enclosure_type: 'audio/mpeg', enclosure_bytes: null, image_url: null, description: '', link: null };
    id = await episodeIdFor(feed.feed_url, ep.guid);
    await insertEpisode(db, id, feed, ep, 'admin', 'https://api.example.com');
    const store = memBucket();
    const mp3 = synthMp3(600_000, speechKbps);
    await store.bucket.put(`podcast-episodes/${id}.mp3`, mp3.bytes as never);
    await updateEpisode(db, id, { status: 'ready', audio_key: `podcast-episodes/${id}.mp3`, audio_mime: 'audio/mpeg', duration_ms: 600_000, segments_json: JSON.stringify(lines) });
    env = { DB: db, AUDIO_BUCKET: store.bucket };
    requeued = [];
  });

  const run = async (offsetAt: (ms: number) => number) => {
    const check = await createTimingCheck(db, 'podcast', id, 12, 'admin');
    const transcriber = hearingFromBytes(lines, offsetAt);
    expect(await runTimingCheckJob(env as never, check.id, { transcriber, transcriberName: 'stand-in', requeue })).toBe('done');
    const row = (await getTimingCheck(db, check.id))!;
    expect(row.status).toBe('done');
    return { row, result: parseResult(row.result_json)!, transcriber };
  };

  it('aligned: every cut hears its own line', async () => {
    const { result } = await run(() => 0);
    expect(result.samples).toHaveLength(12);
    expect(result.samples[0].start_ms).toBe(1000);
    expect(result.samples[11].start_ms).toBe(lines[lines.length - 1].start_ms);
    for (const s of result.samples) {
      expect(s.similarity).toBe(1);
      expect(s.heard).toBe(s.stored);
      expect(Math.abs(s.offset_ms!)).toBeLessThanOrEqual(30);
    }
    expect(result.summary).toMatchObject({ verdict: 'aligned', usable_offsets: 12 });
    expect(result.provider).toBe('stand-in');
    expect(result.file).toMatchObject({ format: 'mp3', vbr: true, xing: null });
    expect(result.player_seek!.cbr_max_abs_ms).toBeGreaterThan(1000);
  });

  it('detects a constant offset of 800 ms', async () => {
    const { result } = await run(() => 800);
    expect(result.summary!.verdict).toBe('constant_offset');
    expect(Math.abs(result.summary!.median_offset_ms! - 800)).toBeLessThanOrEqual(30);
    expect(Math.abs(result.summary!.drift_ms_per_min!)).toBeLessThan(20);
  });

  it('detects a drift of 1 s per minute — the speech getting further ahead of the text', async () => {
    const { result } = await run((ms) => -ms / 60);
    const s = result.summary!;
    expect(s.verdict).toBe('drifting');
    expect(Math.abs(s.drift_ms_per_min! + 1000)).toBeLessThanOrEqual(30);
    expect(s.offset_end_ms! - s.offset_start_ms!).toBeLessThan(-8000);
    expect(s.usable_offsets).toBe(12);
    // The late exact cuts no longer hear their own line.
    expect(result.samples[11].similarity!).toBeLessThan(0.5);
    expect(s.explanation).toMatch(/AHEAD/);
  });

  it('checkpoints and resumes when a delivery runs long', async () => {
    const check = await createTimingCheck(db, 'podcast', id, 6, 'admin');
    let t = 0;
    const now = () => (t += 50_000);
    expect(await runTimingCheckJob(env as never, check.id, { transcriber: hearingFromBytes(lines, () => 0), requeue, now })).toBe('continue');
    expect(requeued).toEqual([{ kind: 'timing_check', checkId: check.id }]);
    const mid = parseResult((await getTimingCheck(db, check.id))!.result_json)!;
    expect(mid.samples.length).toBeGreaterThan(0);
    expect(mid.samples.length).toBeLessThan(6);
    expect(await runTimingCheckJob(env as never, check.id, { transcriber: hearingFromBytes(lines, () => 0), requeue })).toBe('done');
    const view = timingCheckView((await getTimingCheck(db, check.id))!);
    expect((view.samples as unknown[]).length).toBe(6);
    expect(view.summary).toMatchObject({ verdict: 'aligned' });
  });

  it('fails readably for a non-MP3 copy, and is skipped once finished', async () => {
    await updateEpisode(db, id, { audio_mime: 'audio/mp4', audio_key: `podcast-episodes/${id}.m4a` });
    const check = await createTimingCheck(db, 'podcast', id, 12, 'admin');
    expect(await runTimingCheckJob(env as never, check.id, { transcriber: hearingFromBytes(lines, () => 0), requeue })).toBe('failed');
    const row = (await getTimingCheck(db, check.id))!;
    expect(row.error).toMatch(/Only MP3/);
    expect(await runTimingCheckJob(env as never, check.id, { requeue })).toBe('skipped');
  });
});

describe('runTimingCheckJob — a Watch video', () => {
  it('reads the clips through the video reader and finds a constant offset', async () => {
    const db = await createSqliteD1();
    db.raw.exec("INSERT INTO users (id, email, name) VALUES ('admin', 'a@example.com', 'A')");
    await insertVideo(db, { id: 'dQw4w9WgXcQ', title: 'Ep', channel: null, duration_ms: 600_000, userId: 'admin' });
    const lines = episodeLines().map((l) => ({ i: l.i, start_ms: l.start_ms, end_ms: l.end_ms, zh: l.text, speaker: null, pinyin: null, english: null }));
    await updateVideo(db, 'dQw4w9WgXcQ', { status: 'ready', lines_json: JSON.stringify(lines) });
    const check = await createTimingCheck(db, 'video', 'dQw4w9WgXcQ', 8, 'admin');
    const out = await runTimingCheckJob({ DB: db } as never, check.id, { videoReader: standInVideoReader(lines, () => -1200), requeue: async () => {} });
    expect(out).toBe('done');
    const r = parseResult((await getTimingCheck(db, check.id))!.result_json)!;
    expect(r.samples).toHaveLength(8);
    expect(r.provider).toBe('fake');
    expect(r.summary!.verdict).toBe('constant_offset');
    expect(Math.abs(r.summary!.median_offset_ms! + 1200)).toBeLessThanOrEqual(30);
  });
});

describe('the admin routes', () => {
  async function setup(isAdmin = true) {
    const db = await createSqliteD1();
    db.raw.exec("INSERT INTO users (id, email, name) VALUES ('admin', 'a@example.com', 'A'), ('jerome', 'j@example.com', 'J')");
    const feed = { feed_url: 'https://feeds.example.com/show.rss', title: 'Show', image_url: null };
    const ep = { guid: 'ep-1', title: 'Episode 1', published_at: null, duration_s: 600, enclosure_url: 'https://cdn.example.com/ep1.mp3', enclosure_type: 'audio/mpeg', enclosure_bytes: null, image_url: null, description: '', link: null };
    const id = await episodeIdFor(feed.feed_url, ep.guid);
    await insertEpisode(db, id, feed, ep, 'jerome', 'https://api.example.com');
    db.raw.exec(`INSERT INTO podcast_episode_users (user_id, episode_id) VALUES ('jerome', '${id}')`);
    // Old-style short segments: 3 s each, one speaker, a sentence every two.
    const segs = Array.from({ length: 20 }, (_, i) => ({ i, start_ms: i * 3200, end_ms: i * 3200 + 3000, text: i % 2 ? '然后去了公园。' : '我们今天早上，', speaker: '1', lang: 'zh', pinyin: 'p', english: `E${i}` }));
    await updateEpisode(db, id, { status: 'ready', audio_key: `podcast-episodes/${id}.mp3`, audio_mime: 'audio/mpeg', segments_json: JSON.stringify(segs) });
    await insertVideo(db, { id: 'dQw4w9WgXcQ', title: '小欢喜 第1集', channel: null, duration_ms: 600_000, userId: 'jerome' });
    await updateVideo(db, 'dQw4w9WgXcQ', { status: 'ready', lines_json: JSON.stringify([{ i: 0, start_ms: 0, end_ms: 1000, zh: '你好', speaker: null, pinyin: null, english: null }]) });
    db.raw.exec("INSERT INTO watch_video_users (user_id, video_id) VALUES ('jerome', 'dQw4w9WgXcQ')");
    const sent: unknown[] = [];
    const env = { DB: db, AUDIO_LESSON_QUEUE: { send: async (m: unknown) => void sent.push(m) } };
    const app = new Hono<{ Bindings: never }>();
    app.use('*', async (c, next) => {
      (c as unknown as { set: (k: string, v: unknown) => void }).set('user', { id: 'admin', is_admin: isAdmin });
      await next();
    });
    app.route('/api', transcriptTimingRoutes as never);
    const req = (path: string, init?: RequestInit) => app.request(path, init, env as never);
    return { db, id, sent, req };
  }

  it("lists a user's episodes and videos, queues a check and reads it back", async () => {
    const { id, sent, req } = await setup();
    const targets = (await (await req('/api/admin/transcript-timing/targets?user=j@example.com')).json()) as { podcasts: unknown[]; videos: unknown[] };
    expect(targets.podcasts).toEqual([expect.objectContaining({ id, segments: 20, avg_segment_ms: 3000 })]);
    expect(targets.videos).toEqual([expect.objectContaining({ id: 'dQw4w9WgXcQ', lines: 1 })]);
    expect((await req('/api/admin/transcript-timing/targets?user=nobody@example.com')).status).toBe(404);

    const post = await req('/api/admin/transcript-timing', { method: 'POST', body: JSON.stringify({ kind: 'podcast', id, samples: 99 }), headers: { 'Content-Type': 'application/json' } });
    expect(post.status).toBe(202);
    const { check } = (await post.json()) as { check: { id: string; status: string; samples_requested: number } };
    expect(check).toMatchObject({ status: 'queued', samples_requested: 40 });
    expect(sent).toEqual([{ kind: 'timing_check', checkId: check.id }]);
    expect(((await (await req(`/api/admin/transcript-timing/${check.id}`)).json()) as { check: { id: string } }).check.id).toBe(check.id);
    expect(((await (await req(`/api/admin/transcript-timing?id=${id}`)).json()) as { checks: unknown[] }).checks).toHaveLength(1);
    expect((await req('/api/admin/transcript-timing', { method: 'POST', body: JSON.stringify({ kind: 'video', id: 'nope' }) })).status).toBe(404);
    expect((await req('/api/admin/transcript-timing', { method: 'POST', body: JSON.stringify({ kind: 'film', id }) })).status).toBe(400);
  });

  it('re-segments an episode into sentence-sized segments (dry run first), keeping the English', async () => {
    const { db, id, req } = await setup();
    const dry = (await (await req(`/api/admin/podcasts/episodes/${id}/resegment`, { method: 'POST', body: '{}' })).json()) as Record<string, unknown>;
    expect(dry).toMatchObject({ changed: false, before: { segments: 20 }, after: { segments: 10 } });
    const done = (await (await req(`/api/admin/podcasts/episodes/${id}/resegment`, { method: 'POST', body: JSON.stringify({ dry_run: false }) })).json()) as { changed: boolean };
    expect(done.changed).toBe(true);
    const row = (await db.prepare('SELECT status, segments_json FROM podcast_episodes WHERE id = ?').bind(id).first<{ status: string; segments_json: string }>())!;
    expect(row.status).toBe('ready');
    const segs = JSON.parse(row.segments_json) as Array<Record<string, unknown>>;
    expect(segs).toHaveLength(10);
    expect(segs[0]).toMatchObject({ i: 0, start_ms: 0, end_ms: 6200, text: '我们今天早上，然后去了公园。', english: 'E0 E1' });
  });

  it('is admin only', async () => {
    const { req } = await setup(false);
    expect((await req('/api/admin/transcript-timing/targets')).status).toBe(403);
    expect((await req('/api/admin/transcript-timing', { method: 'POST', body: '{}' })).status).toBe(403);
  });
});
