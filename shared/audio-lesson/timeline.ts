/**
 * Where things are in a rendered lesson: chapter starts and transcript lines in
 * ms, from the script and each clip's length. The worker's MP3 assembly works
 * in whole frames (24 ms at 24 kHz), so lengths here are frame-quantised the
 * same way and the player's chapter list lines up with the audio exactly.
 * Also the player's small pure helpers (which chapter is playing, clock text,
 * sleep-timer choices).
 */
import { speechKey } from './validate';
import type { AudioLessonChapter, AudioLessonSayPoint, AudioLessonScript, AudioLessonTranscriptLine, SayMarker } from './types';

export interface LessonTimeline {
  chapters: AudioLessonChapter[];
  transcript: AudioLessonTranscriptLine[];
  duration_ms: number;
  /** A composed lesson's `say` turns (absent when it has none). */
  say_points?: AudioLessonSayPoint[];
}

/**
 * @param clipFrames frames per clip, by `speechKey`
 * @param frameMs ms per frame (24 for the lesson MP3 format)
 * @param leadFrames frames before the first segment (the Xing header frame)
 */
export function buildTimeline(script: AudioLessonScript, clipFrames: Map<string, number>, frameMs: number, leadFrames = 0): LessonTimeline {
  let frames = leadFrames;
  const chapterStart = new Map<number, number>();
  const transcript: AudioLessonTranscriptLine[] = [];
  // Every segment's [start, end) in frames: a say point finds its model sentence by segment index.
  const spans: Array<[number, number]> = [];
  const says: Array<{ segment: number; marker: SayMarker; chapter: number }> = [];
  script.segments.forEach((s, index) => {
    if (!chapterStart.has(s.chapter)) chapterStart.set(s.chapter, frames);
    const start = frames;
    if (s.kind === 'pause') {
      if (s.say) says.push({ segment: index, marker: s.say, chapter: s.chapter });
      frames += Math.max(0, Math.round(s.ms / frameMs));
      spans.push([start, frames]);
      return;
    }
    const n = clipFrames.get(speechKey(s));
    if (n === undefined) throw new Error(`no clip for "${s.text.slice(0, 30)}"`);
    // A chime is heard, never shown.
    if (!s.cue) {
      const line: AudioLessonTranscriptLine = { start_ms: Math.round(frames * frameMs), lang: s.lang, voice: s.voice, text: s.display ?? s.text, chapter: s.chapter };
      if (s.pinyin) line.pinyin = s.pinyin;
      if (s.english) line.english = s.english;
      if (s.clip?.label) line.label = s.clip.label;
      transcript.push(line);
    }
    frames += n;
    spans.push([start, frames]);
  });
  const chapters = script.chapters.map((c, i) => ({ title: c.title, start_ms: Math.round((chapterStart.get(i) ?? frames) * frameMs) }));
  const ms = (f: number) => Math.round(f * frameMs);
  const timeline: LessonTimeline = { chapters, transcript, duration_ms: ms(frames) };
  if (says.length) {
    timeline.say_points = says.map(({ segment, marker, chapter }, index) => {
      const [at, resume] = spans[segment];
      const model = spans[marker.model_segment] ?? [at, at];
      const point: AudioLessonSayPoint = {
        index,
        at_ms: ms(at),
        resume_ms: ms(resume),
        model_start_ms: ms(model[0]),
        model_end_ms: ms(model[1]),
        check: marker.check,
        hanzi: marker.hanzi,
        times: marker.times,
        max_tries: marker.max_tries,
        listen_ms: marker.listen_ms,
        chapter,
      };
      if (marker.pinyin) point.pinyin = marker.pinyin;
      if (marker.english) point.english = marker.english;
      if (marker.answers?.length) point.answers = [...marker.answers];
      if (marker.question) point.question = marker.question;
      if (marker.question_pinyin) point.question_pinyin = marker.question_pinyin;
      if (marker.expect) point.expect = marker.expect;
      if (marker.examples?.length) point.examples = marker.examples.map((e) => ({ ...e }));
      if (marker.must_use) point.must_use = marker.must_use;
      if (marker.example_segments?.length) {
        point.example_ranges = marker.example_segments.map((i) => {
          const [start, end] = spans[i] ?? [at, at];
          return { start_ms: ms(start), end_ms: ms(end) };
        });
      }
      return point;
    });
  }
  return timeline;
}

/** Index of the chapter playing at `ms` (the last one that started). */
export function chapterIndexAt(chapters: AudioLessonChapter[], ms: number): number {
  let idx = 0;
  for (let i = 0; i < chapters.length; i++) if (chapters[i].start_ms <= ms + 1) idx = i;
  return idx;
}

/** Index of the transcript line playing at `ms`, -1 before the first. */
export function transcriptIndexAt(lines: AudioLessonTranscriptLine[], ms: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start_ms <= ms + 1) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Where "previous chapter" goes: this chapter's start, or the one before when within 3 s of the start. */
export function previousChapterTarget(chapters: AudioLessonChapter[], ms: number): number {
  const i = chapterIndexAt(chapters, ms);
  if (i > 0 && ms - chapters[i].start_ms < 3000) return chapters[i - 1].start_ms;
  return chapters[i]?.start_ms ?? 0;
}

/** "1:05", "12:40", "1:02:03". */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** "about 14 min". */
export function durationLabel(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60000));
  return `${min} min`;
}

/** Sleep-timer choices in minutes; 0 = off, -1 = end of this chapter. */
export const SLEEP_TIMER_CHOICES: readonly number[] = [0, 10, 15, 20, 30, 45, 60, -1];

export function sleepTimerLabel(minutes: number): string {
  if (minutes === 0) return 'Off';
  if (minutes === -1) return 'End of chapter';
  return `${minutes} min`;
}

/** The last stretch of a sleep timer fades the volume out over this long. */
export const SLEEP_FADE_MS = 30_000;

/** Volume multiplier `remainingMs` before the timer ends (1 → 0 over the fade). */
export function sleepFadeVolume(remainingMs: number): number {
  if (remainingMs >= SLEEP_FADE_MS) return 1;
  if (remainingMs <= 0) return 0;
  return remainingMs / SLEEP_FADE_MS;
}

/** Playback speeds offered by the players (pitch kept). */
export const AUDIO_LESSON_SPEEDS: readonly number[] = [0.75, 0.9, 1, 1.25];

export interface TranscriptRow {
  /** Index of the first transcript line in this row. */
  first: number;
  /** Index of the last. */
  last: number;
  start_ms: number;
  lang: AudioLessonTranscriptLine['lang'];
  text: string;
  pinyin?: string;
  english?: string;
  /** How many times the line is said in a row (a sleep word ×3, an example sentence ×3); absent = once. */
  repeat?: number;
  /** Said again after its English (a dialogue's line by line: "×3 +1"; a story chunk: "×3 +2"); absent = not. */
  again?: number;
  /** A lesson clip (real audio from the recorded lesson): what the player shows above it ("你在课上说的"). */
  label?: string;
}

/**
 * The repeat chip after a row's text: "×3", "×3 +1" (line by line: three times, the English, once
 * more), "" for a line said once. `aria` is what a screen reader says.
 */
export function repeatLabel(row: Pick<TranscriptRow, 'repeat' | 'again'>): { text: string; aria: string } {
  const n = row.repeat ?? 1;
  if (!row.again) return n > 1 ? { text: `×${n}`, aria: `said ${n} times` } : { text: '', aria: '' };
  return {
    text: `${n > 1 ? `×${n} ` : ''}+${row.again}`,
    aria: `said ${n === 1 ? 'once' : `${n} times`}, then ${row.again === 1 ? 'once' : `${row.again} times`} more after the English`,
  };
}

/**
 * The transcript as the player shows it: an English sentence with Chinese inside
 * ("a 兰州拉面 place") is spoken as several clips, shown as ONE row; a Chinese line said
 * several times in a row is ONE row with `repeat` ("邮局 ×3"); a translation read right
 * after the line it translates joins that line's row, and so does the line said once more after
 * the host's translation (line by line: `again`, "×3 +1").
 */
/** "Thin, please" and "Thin, please." are the same translation (a spoken one gets a full stop). */
function sameEnglish(a: string, b: string): boolean {
  const t = (s: string) => s.trim().replace(/[.!?]+["”’)]?$/, '').trim();
  return t(a) === t(b);
}

export function transcriptRows(lines: AudioLessonTranscriptLine[]): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  // English narration and the Chinese spoken inside it: format A's host + teacher, and a sleep
  // lesson's recap ("The word was 银行: bank…": the recap voice + the sleep voice right after it).
  const isNarration = (j: number): boolean => {
    const l = lines[j];
    if (!l) return false;
    if (l.voice === 'narrator' || l.voice === 'recap') return true;
    if (l.pinyin) return false;
    if (l.voice === 'teacher') return true;
    const before = lines[j - 1];
    return l.voice === 'sleep' && !!before && before.voice === 'recap' && before.chapter === l.chapter;
  };
  lines.forEach((l, i) => {
    const prev = rows[rows.length - 1];
    const prevLine = lines[i - 1];
    // The host reading the translation of the line just shown under it ("Line by line"), or a sleep
    // lesson's English voice translating the example sentence it just heard: one row.
    if (prev && prev.last === i - 1 && (l.voice === 'narrator' || l.voice === 'recap') && prev.english && sameEnglish(prev.english, l.text)) {
      prev.last = i;
      return;
    }
    // Line by line: the line once more right after the host read its English: the same row, "+1"; a
    // story chunk says it twice more after the recap voice's English: "+2".
    const head = prev ? lines[prev.first] : undefined;
    if (
      prev && prevLine && head && !prev.again && prev.last === i - 1 && prev.last > prev.first && prev.lang === 'zh' && l.lang === 'zh' &&
      (prevLine.voice === 'narrator' || prevLine.voice === 'recap') && !!prev.english && sameEnglish(prev.english, prevLine.text) &&
      head.voice === l.voice && head.chapter === l.chapter && head.text === l.text
    ) {
      prev.last = i;
      prev.again = 1;
      return;
    }
    // …and again, straight after that play: "+2".
    if (prev && prevLine && head && prev.again && prev.last === i - 1 && l.lang === 'zh' && prevLine.lang === 'zh' && prevLine.voice === l.voice && prevLine.chapter === l.chapter && prevLine.text === l.text && head.text === l.text) {
      prev.last = i;
      prev.again += 1;
      return;
    }
    // The same Chinese line again, right after itself (same voice, same chapter): one row, "×N".
    if (prev && prevLine && !prev.again && prev.last === i - 1 && prev.lang === 'zh' && l.lang === 'zh' && prevLine.voice === l.voice && prevLine.chapter === l.chapter && prevLine.text === l.text) {
      prev.last = i;
      prev.repeat = (prev.repeat ?? 1) + 1;
      return;
    }
    // Only a row that started as narration takes more narration in: a word row ("粗" with its
    // pinyin, ×2) stays the word even when the teacher's repeat of it has no pinyin.
    const open = prev && prevLine && isNarration(prev.first) && isNarration(i - 1) && isNarration(i) && prevLine.chapter === l.chapter && !/[.!?:]["”’)]?$/.test(prevLine.text.trim());
    if (open) {
      const glue = l.lang === 'zh' || prevLine.lang === 'zh' ? (/^[,.;:!?]/.test(l.text) ? '' : ' ') : ' ';
      prev.text = `${prev.text}${glue}${l.text}`;
      prev.last = i;
      prev.lang = 'en';
      return;
    }
    const row: TranscriptRow = { first: i, last: i, start_ms: l.start_ms, lang: l.lang, text: l.text };
    if (l.pinyin) row.pinyin = l.pinyin;
    if (l.english) row.english = l.english;
    if (l.label) row.label = l.label;
    rows.push(row);
  });
  return rows;
}
