/**
 * 🎧 Real voices (docs/REAL_VOICES.md): building the index from synthetic fixtures, searching it
 * (words, phrases, a word inside a longer word), access control, clips cut at MP3 frames, speed.
 * Every text and every byte of audio here is made up / generated.
 */
import { describe, expect, it, beforeEach } from 'vitest';
import { assembleMp3, frameMs, LESSON_MP3 } from '../../audio-lessons/mp3';
import { indexMp3 } from '../../transcript-timing/mp3-index';
import { createSqliteD1, type SqliteD1 } from '../../__tests__/sqlite-d1';
import { episodeIdFor, insertEpisode, updateEpisode } from '../../podcasts/store';
import { insertVideo, linkVideoUser, updateVideo } from '../../watch/store';
import { frequencyIndex, segmentDictionary } from '../../segmenter';
import {
  charTimesFor,
  charTimesForSegments,
  clipFrames,
  decodeOffsets,
  encodeOffsets,
  matchTimes,
  packTokenTimes,
  termsForText,
  unpackTokenTimes,
} from '../build';
import { searchRealVoices } from '../search';
import { clipBytes } from '../clip';
import { deleteSource, getSource, sourceForUser, sourceSegments, writeSourceIndex, type IndexSegment } from '../store';
import { backfillTargets, runRealVoicesIndex } from '../job';
import type { SttToken } from '../../podcasts/segments';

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

const dict = () => segmentDictionary();
const search = (db: D1Database, user: string, q: string, limit?: number) => searchRealVoices(db, user, q, { limit, dict: dict(), freq: frequencyIndex() });

/** Tokens one per character, `ms` each, from `start`. */
function charTokens(text: string, start: number, ms = 250): SttToken[] {
  return Array.from(text).map((c, k) => ({ text: c, start_ms: start + k * ms, end_ms: start + (k + 1) * ms - 20 }));
}

const LINES = ['我们今天去银行取钱吧。', '你的银行卡在哪里？', '明天下午我们一起去看电影。', '这个问题有点难，我们慢慢说。'];

async function seedPodcast(db: SqliteD1, bucket: R2Bucket, opts: { user: string; guid: string; lines?: string[]; tokens?: boolean }) {
  const feed = { feed_url: 'https://feeds.example.com/made-up.rss', title: 'Made-up Show', image_url: null };
  const ep = { guid: opts.guid, title: `Episode ${opts.guid}`, published_at: null, duration_s: 60, enclosure_url: `https://cdn.example.com/${opts.guid}.mp3`, enclosure_type: 'audio/mpeg', enclosure_bytes: null, image_url: null, description: '', link: null };
  const id = await episodeIdFor(feed.feed_url, ep.guid);
  await insertEpisode(db, id, feed, ep, opts.user, 'https://api.example.com');
  const lines = opts.lines ?? LINES;
  const segments = lines.map((text, i) => ({ i, start_ms: i * 5000, end_ms: i * 5000 + Array.from(text).length * 250, text, speaker: i % 2 ? '2' : '1', lang: 'zh', pinyin: null, english: `line ${i}` }));
  const tokens = lines.flatMap((text, i) => charTokens(text, i * 5000));
  const mp3 = assembleMp3([{ kind: 'silence', ms: 30_000 }]);
  const key = `podcast-episodes/${id}.mp3`;
  await bucket.put(key, mp3.bytes as never);
  await updateEpisode(db, id, {
    status: 'ready',
    audio_key: key,
    audio_mime: 'audio/mpeg',
    duration_ms: 30_000,
    segments_json: JSON.stringify(segments),
    token_times_json: opts.tokens === false ? null : JSON.stringify(packTokenTimes(tokens)),
    finished_at: new Date().toISOString(),
  });
  return id;
}

describe('build', () => {
  it('packs token times compactly and back', () => {
    const toks = charTokens('你好', 1000);
    expect(unpackTokenTimes(JSON.stringify(packTokenTimes(toks)))).toEqual(toks);
    expect(unpackTokenTimes('nope')).toBeNull();
  });

  it('gives each character its token times, skipping spaces and unknown token characters', () => {
    const t = charTimesFor('你 好吗', 1000, 3000, [
      { text: '你', start_ms: 1000, end_ms: 1200 },
      { text: '好吗', start_ms: 1300, end_ms: 1700 },
      { text: 'x', start_ms: 1800, end_ms: 1900 },
    ]);
    expect(t).toEqual([0, 200, -1, -1, 300, 700, 300, 700]);
    expect(charTimesFor('你好', 0, 1000, [])).toBeNull();
  });

  it('assigns tokens to segments by start time', () => {
    const segs = [{ start_ms: 0, end_ms: 1000, text: '你好' }, { start_ms: 1000, end_ms: 2000, text: '再见' }];
    const out = charTimesForSegments(segs, [...charTokens('你好', 0, 400), ...charTokens('再见', 1000, 400)]);
    expect(out[1]?.slice(0, 2)).toEqual([0, 380]);
  });

  it('indexes words and the characters of longer words', () => {
    const terms = termsForText('我们去银行。', dict());
    expect(terms).toContainEqual({ term: '银行', char_start: 3, word: 1 });
    expect(terms).toContainEqual({ term: '银', char_start: 3, word: 0 });
    expect(terms).toContainEqual({ term: '去', char_start: 2, word: 1 });
    expect(terms.some((t) => t.term === '。')).toBe(false);
  });

  it("times a match from token times, else by its place in the text", () => {
    const seg = { start_ms: 1000, end_ms: 2000, text: '你好吗你' };
    expect(matchTimes(seg, [0, 100, 100, 200, 200, 300, 300, 400], 1, 3)).toEqual({ start_ms: 1100, end_ms: 1300, approx: false });
    expect(matchTimes(seg, null, 1, 3)).toEqual({ start_ms: 1250, end_ms: 1750, approx: true });
  });

  it('round-trips frame offsets and cuts whole frames', () => {
    const offs = [0, 417, 834, 4_000_000_000];
    expect(decodeOffsets(encodeOffsets(offs))).toEqual(offs);
    expect(clipFrames(26, 1000, 260, 520)).toEqual({ first: 9, end: 20 });
    expect(clipFrames(26, 1000, 0, 10)).toEqual({ first: 0, end: 1 });
  });
});

describe('the index: build, search, access, clips', () => {
  let db: SqliteD1;
  let store: ReturnType<typeof memBucket>;
  let env: { DB: D1Database; AUDIO_BUCKET: R2Bucket };
  let epA: string;

  beforeEach(async () => {
    db = await createSqliteD1();
    db.raw.exec("INSERT INTO users (id, email, name) VALUES ('jerome', 'j@example.com', 'J'), ('other', 'o@example.com', 'O')");
    store = memBucket();
    env = { DB: db, AUDIO_BUCKET: store.bucket };
    epA = await seedPodcast(db, store.bucket, { user: 'jerome', guid: 'a' });
    db.raw.exec(`INSERT INTO podcast_episode_users (user_id, episode_id) VALUES ('jerome', '${epA}')`);
    expect(await runRealVoicesIndex(env, 'podcast', epA)).toMatchObject({ status: 'indexed', segments: 4 });
  });

  it('finds a word with its sentence, exact word times and a playable clip', async () => {
    const r = await search(db, 'jerome', '银行');
    expect(r.matches.length).toBe(2);
    const first = r.matches.find((m) => m.segment.i === 0)!;
    expect(first).toMatchObject({ kind: 'podcast', source_id: epA, char_start: 5, char_end: 7, approx: false, exact: true, playable: 'clip', label: 'Made-up Show' });
    expect(first.word_start_ms).toBe(1250);
    expect(first.word_end_ms).toBe(1730);
    // 银行 inside 银行卡 is found too, after the whole-word one.
    const second = r.matches.find((m) => m.segment.i === 1)!;
    expect(second.exact).toBe(false);
  });

  it('finds a phrase across words and a single character', async () => {
    const r = await search(db, 'jerome', '一起去看');
    expect(r.matches.map((m) => m.segment.i)).toEqual([2]);
    expect(r.matches[0].char_start).toBe(6);
    const c = await search(db, 'jerome', '难');
    expect(c.matches.map((m) => m.segment.i)).toEqual([3]);
    expect((await search(db, 'jerome', 'hello')).matches).toEqual([]);
    expect((await search(db, 'jerome', '火车站')).matches).toEqual([]);
  });

  it('finds a long phrase (17+ characters: past D1\'s 50-byte LIKE pattern limit)', async () => {
    const line = '我们明天下午三点在学校门口见面然后一起去图书馆看书吧。';
    const epB = await seedPodcast(db, store.bucket, { user: 'jerome', guid: 'long', lines: [line] });
    db.raw.exec(`INSERT INTO podcast_episode_users (user_id, episode_id) VALUES ('jerome', '${epB}')`);
    expect(await runRealVoicesIndex(env, 'podcast', epB)).toMatchObject({ status: 'indexed', segments: 1 });
    const phrase = '明天下午三点在学校门口见面然后一起去图书馆';
    expect(new TextEncoder().encode(`%${phrase}%`).length).toBeGreaterThan(50);
    const r = await search(db, 'jerome', phrase);
    expect(r.matches.map((m) => [m.source_id, m.char_start])).toEqual([[epB, 2]]);
  });

  it('only shows sources the learner has', async () => {
    expect((await search(db, 'other', '银行')).matches).toEqual([]);
    expect(await sourceForUser(db, 'other', `podcast:${epA}`)).toBeNull();
    db.raw.exec(`INSERT INTO podcast_episode_users (user_id, episode_id) VALUES ('other', '${epA}')`);
    expect((await search(db, 'other', '银行')).matches.length).toBe(2);
    db.raw.exec(`DELETE FROM podcast_episode_users WHERE user_id = 'jerome'`);
    expect((await search(db, 'jerome', '银行')).matches).toEqual([]);
  });

  it('owned sources (uploads, later) are heard by their owner only', async () => {
    await writeSourceIndex(db, { kind: 'upload', source_id: 'f1', owner_id: 'other', title: 'My file', playable: 'none', segments: [{ i: 0, start_ms: 0, end_ms: 2000, text: '银行关门了。', pinyin: null, english: null, speaker: null, char_times: null }] }, dict());
    expect((await search(db, 'other', '银行')).matches.map((m) => m.kind)).toEqual(['upload']);
    expect((await search(db, 'jerome', '银行')).matches.every((m) => m.kind === 'podcast')).toBe(true);
  });

  it('cuts a clip at whole MP3 frames that decode as an MP3', async () => {
    const src = (await sourceForUser(db, 'jerome', `podcast:${epA}`))!;
    expect(src.frame_ms).toBeCloseTo(frameMs(LESSON_MP3));
    const r = await clipBytes(db, src, 1250, 1730);
    const whole = store.objects.get(src.audio_key!)!;
    const ix = await indexMp3(new Blob([whole]).stream());
    expect(ix.offsets).toContain(r.start);
    expect([...ix.offsets, ix.audioEnd]).toContain(r.end);
    expect(r.from_ms).toBeLessThanOrEqual(1250);
    expect(r.to_ms).toBeGreaterThanOrEqual(1730);
    const clip = await indexMp3(new Blob([whole.slice(r.start, r.end)]).stream());
    expect(clip.offsets.length).toBe(Math.round((r.to_ms - r.from_ms) / src.frame_ms!));
    // Past the end of the audio, or backwards: refused.
    await expect(clipBytes(db, src, 1000, 500)).rejects.toThrow();
  });

  it('serves the context around a segment', async () => {
    const src = (await getSource(db, `podcast:${epA}`))!;
    const segs = await sourceSegments(db, src.rid, 1, 2);
    expect(segs.map((s) => s.text)).toEqual([LINES[1], LINES[2]]);
  });

  it('interpolates word times for episodes transcribed before token times were kept', async () => {
    const id = await seedPodcast(db, store.bucket, { user: 'jerome', guid: 'old', tokens: false, lines: ['电影很好看。'] });
    db.raw.exec(`INSERT INTO podcast_episode_users (user_id, episode_id) VALUES ('jerome', '${id}')`);
    await runRealVoicesIndex(env, 'podcast', id);
    const m = (await search(db, 'jerome', '电影')).matches.find((x) => x.source_id === id)!;
    expect(m.approx).toBe(true);
  });

  it('indexes Watch videos as YouTube lines', async () => {
    await insertVideo(db, { id: 'abcdefghijk', title: 'A made-up drama', channel: 'Channel', duration_ms: 60_000, userId: 'jerome' });
    await updateVideo(db, 'abcdefghijk', { status: 'ready', lines_json: JSON.stringify([{ i: 0, start_ms: 4000, end_ms: 8000, zh: '你去银行了吗？', pinyin: null, english: null, speaker: null }]) });
    await linkVideoUser(db, 'jerome', 'abcdefghijk');
    expect(await backfillTargets(db, 10)).toEqual({ podcast: [], video: ['abcdefghijk'], upload: [], conversation: [], call: [] });
    await runRealVoicesIndex(env, 'video', 'abcdefghijk');
    const r = await search(db, 'jerome', '银行');
    const v = r.matches.find((m) => m.kind === 'video')!;
    expect(v).toMatchObject({ playable: 'youtube', approx: true, title: 'A made-up drama' });
    // Variety: the video comes before the podcast's second match.
    expect(r.matches.map((m) => m.kind).slice(0, 2).sort()).toEqual(['podcast', 'video']);
    expect((await search(db, 'other', '银行')).matches).toEqual([]);
  });

  it('re-indexing replaces the rows; deleting removes them', async () => {
    await runRealVoicesIndex(env, 'podcast', epA);
    expect(db.rows('SELECT COUNT(*) AS n FROM real_audio_segments')[0]).toEqual({ n: 4 });
    expect(await deleteSource(db, `podcast:${epA}`)).toBe(true);
    expect(db.rows('SELECT COUNT(*) AS n FROM real_audio_terms')[0]).toEqual({ n: 0 });
  });

  it('a word lookup stays fast over a large index', async () => {
    // 60 sources × 200 segments ≈ 12k segments and ~170k term rows.
    const words = ['银行', '电影', '朋友', '学校', '工作', '时间', '问题', '喜欢', '吃饭', '天气'];
    for (let s = 0; s < 60; s++) {
      const segments: IndexSegment[] = [];
      for (let i = 0; i < 200; i++) {
        const text = `${words[(s + i) % 10]}我们${words[(s * 3 + i) % 10]}今天的${words[(i * 7) % 10]}怎么样？`;
        segments.push({ i, start_ms: i * 4000, end_ms: i * 4000 + 3500, text, pinyin: null, english: null, speaker: null, char_times: null });
      }
      await writeSourceIndex(db, { kind: 'upload', source_id: `big${s}`, owner_id: 'jerome', title: `Big ${s}`, playable: 'none', segments }, dict());
    }
    const t0 = performance.now();
    const r = await search(db, 'jerome', '天气');
    const t1 = performance.now();
    expect(r.matches.length).toBe(12);
    expect(new Set(r.matches.map((m) => m.src)).size).toBe(12);
    const p0 = performance.now();
    await search(db, 'jerome', '今天的银');
    const p1 = performance.now();
    // sql.js (wasm) is slower than D1's native SQLite; generous bounds that still catch a full scan.
    expect(t1 - t0).toBeLessThan(400);
    expect(p1 - p0).toBeLessThan(400);
    console.log(`[real-voices] word lookup ${(t1 - t0).toFixed(1)} ms, phrase ${(p1 - p0).toFixed(1)} ms over ${db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM real_audio_terms')[0].n} term rows`);
  });
});
