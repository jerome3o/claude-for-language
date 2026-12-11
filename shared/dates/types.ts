/**
 * 📅 Dates by ear (听日期) — docs/DATES_GAME.md. A timed listening game: a clip says a date (bare, or inside
 * a sentence), the learner taps it into a month / day (/ year / weekday) picker, ✓ or ✗, next.
 *
 * Everything here is pure and deterministic from a seed; the Lab app's port (core/…/dates/DatesGame.kt) is
 * parity-tested against it (android-lab/parity/fixtures/dates.ts).
 */
import { DEFAULT_LESSON_VOICE } from '../lesson/voices';

/** 1 = month + day · 2 = + years and weekdays · 3 = dates inside sentences, with relative words (明天 / 后天 / 下个星期X). */
export type DatesLevel = 1 | 2 | 3;
export const DATES_LEVELS: readonly DatesLevel[] = [1, 2, 3];

/** The round lengths offered (seconds). */
export const DATES_DURATIONS: readonly number[] = [60, 120, 300];
export const DATES_DEFAULT_DURATION = 60;
export const DATES_DEFAULT_LEVEL: DatesLevel = 1;

/** The years the picker offers (decade row × digit row). Every generated year is inside. */
export const DATES_YEAR_MIN = 1970;
export const DATES_YEAR_MAX = 2039;

/** Clips fetched ahead of the one playing, so the timer never waits on the network. */
export const DATES_PREFETCH_AHEAD = 10;
/** Items per level kept with their clips on the device for offline rounds. */
export const DATES_POOL_SIZE = 60;

/** The practice-TTS speed the clips are made at (MiniMax's rate; part of the device cache key). */
export const DATES_TTS_SPEED = 0.9;
/** The slow ▶ replay: the same clip played at this rate (no new clip). */
export const DATES_SLOW_RATE = 0.75;

/**
 * The voices the clips are spoken in, varied per item (two female, two male). Every id is in LESSON_VOICE_IDS,
 * so `POST /api/practice/tts` accepts it.
 */
export const DATES_VOICES: readonly string[] = [
  DEFAULT_LESSON_VOICE, // Radio Host (male) — the app's voice
  'Chinese (Mandarin)_Kind-hearted_Antie', // female (News Anchor until Dec 2026: removed by ear)
  'Chinese (Mandarin)_Male_Announcer', // male
  'presenter_female', // female
];

export interface CalendarDate {
  year: number;
  /** 1–12 */
  month: number;
  /** 1–31 */
  day: number;
}

/** What the clip says. `year` / `weekday` are null when the item doesn't ask for them. weekday: 1 = Monday … 7 = Sunday. */
export interface DateAnswer {
  month: number;
  day: number;
  year: number | null;
  weekday: number | null;
}

export interface DateItem {
  /** `<level>-<seed>`: the same key always makes the same item. */
  key: string;
  level: DatesLevel;
  seed: number;
  /** Which template made it (md_hao, ymd_wd, birthday, next_week …) — for tests and the docs. */
  format: string;
  /** What the clip says — the text sent to the practice TTS. */
  hanzi: string;
  pinyin: string;
  answer: DateAnswer;
  /** Relative items (明天, 后天, 下个星期X): the day they count from, shown as "Today is …". */
  today: (CalendarDate & { weekday: number }) | null;
  /** The practice-TTS voice id (one of DATES_VOICES). */
  voice: string;
}

/** What the learner picked (null = not picked yet). */
export interface DateGuess {
  month: number | null;
  day: number | null;
  year: number | null;
  weekday: number | null;
}

export type DateField = 'month' | 'day' | 'year' | 'weekday';

export interface DatesScore {
  right: number;
  total: number;
}
