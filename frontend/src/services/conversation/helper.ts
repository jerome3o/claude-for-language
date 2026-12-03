/**
 * 💬 Conversation helper — the engine behind the live screen and the call's 🔔 Word pop-ups
 * (docs/CONVERSATION_HELPER.md). Framework-free: finished utterances in (services/conversation/
 * liveStream.ts), pop-ups and the session's word list out. The rules are all shared
 * (shared/conversation): who is speaking, which words pop (deterministic, no model), when he is
 * struggling (rules, then ONE small model check only when they fire), and the word he is looking for
 * (an explicit ask at once; Jev at an interval as a router — shared/conversation/searching.ts).
 */
import {
  addStrugglePopup,
  detectAsks,
  EMPTY_SEARCHING,
  englishHint,
  isExplicitAsk,
  noteMyLine,
  routeSearching,
  searchingContext,
  wordFoundWhy,
  type FindWordKind,
  type JevSearchingChoice,
  type SearchingState,
  EMPTY_POPUPS,
  EMPTY_STRUGGLE,
  hearUtterance,
  nextPopup,
  popupLeftovers,
  noteAsk,
  noteThemSpoke,
  pickMeSpeaker,
  speakerRole,
  struggleContext,
  type ConversationLine,
  type ConversationUtterance,
  type ConversationWord,
  type PopupCandidate,
  type PopupReason,
  type PopupState,
  type SpeakerMap,
  type SpeakerRole,
  type StruggleFire,
  type StruggleState,
  type TranscriptLine,
  type WordFacts,
} from '@shared/conversation';

export interface StruggleAnswerLike {
  show: boolean;
  hanzi: string;
  pinyin: string;
  english: string;
  why: string;
}

export interface FoundWordLike {
  found: boolean;
  hanzi: string;
  pinyin: string;
  english: string;
  source: 'dictionary' | 'model' | 'none';
}

/** One run of the word search, for `conversation.word_search` (enums / counts only). */
export interface WordSearchEvent {
  trigger: 'ask' | 'jev';
  jev: JevSearchingChoice | 'failed' | 'none';
  routed: boolean;
  found: boolean;
  source: 'dictionary' | 'model' | 'none';
  outcome: 'ok' | 'offline' | 'failed' | 'skipped';
  ms: number;
}

export interface HelperDeps {
  /** Word texts of an utterance, in order (the device segmenter). */
  segment: (text: string) => string[];
  facts: (word: string) => WordFacts;
  /** Pinyin + meaning from the device dictionaries (may be '' when nothing is known). */
  describe: (word: string) => Promise<{ pinyin: string; english: string }>;
  checkStruggle: (body: { trigger: { kind: StruggleFire['kind']; target: string | null }; lines: Array<{ role: SpeakerRole; text: string }> }) => Promise<StruggleAnswerLike>;
  /** POST /api/conversation-help/find-word (absent → explicit asks fall back to the struggle check). */
  findWord?: (body: { trigger: { kind: FindWordKind; target: string | null }; lines: Array<{ role: SpeakerRole; text: string }> }) => Promise<FoundWordLike>;
  /** POST /api/conversation-help/searching (absent → no Jev checks). */
  searching?: (body: { lines: Array<{ role: SpeakerRole; text: string }> }) => Promise<{ outcome: JevSearchingChoice | null; p_yes: number }>;
  online: () => boolean;
  now?: () => number;
  newId?: () => string;
}

export interface ShownPopup {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  reason: PopupReason;
  /** The struggle check's line ("You asked what 报销 means twice"), '' for an unknown word. */
  why: string;
  sentence: string;
  status: PopupCandidate['status'];
  repeats: number;
  at: number;
}

export interface HelperEvents {
  onPopup?: (p: ShownPopup) => void;
  /** A popped word's pinyin / meaning arrived after it was shown. */
  onPopupUpdate?: (p: ShownPopup) => void;
  onLine?: (line: TranscriptLine & { speaker: string | null }) => void;
  onCalibrated?: (result: 'found' | 'none') => void;
  onStruggleCheck?: (r: { kind: StruggleFire['kind']; show: boolean; outcome: 'ok' | 'offline' | 'failed'; ms: number }) => void;
  onWordSearch?: (r: WordSearchEvent) => void;
}

/** How long the "say a sentence so I know your voice" step listens at most. */
export const CALIBRATION_MAX_MS = 10_000;

export class ConversationHelperEngine {
  speakers: SpeakerMap;
  popups: PopupState = EMPTY_POPUPS;
  struggle: StruggleState = EMPTY_STRUGGLE;
  searching: SearchingState = EMPTY_SEARCHING;
  /** Every finished line of this session (for the check's context; saved only with "Keep the transcript"). */
  lines: Array<TranscriptLine & { speaker: string | null; wall_start: number; wall_end: number }> = [];
  /** "🎙 Keep the audio": when the kept recording started (epoch ms); lines are placed in it. */
  recordingStartedAt: number | null = null;
  words: ConversationWord[] = [];
  speakersSeen: string[] = [];
  private calibration: ConversationUtterance[] | null = null;
  private calibrationStarted = 0;
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly deps: HelperDeps, private readonly events: HelperEvents = {}, speakers: SpeakerMap = { me: null }) {
    this.speakers = speakers;
    this.now = deps.now ?? (() => Date.now());
    this.newId = deps.newId ?? (() => crypto.randomUUID());
  }

  /** The "say a sentence" step: the next utterances are the learner's voice. */
  startCalibration(): void {
    this.calibration = [];
    this.calibrationStarted = this.now();
  }

  get calibrating(): boolean {
    return this.calibration !== null;
  }

  /** End the step (enough heard, timed out or skipped): the speaker who said most is "me". */
  finishCalibration(): 'found' | 'none' {
    const heard = this.calibration ?? [];
    this.calibration = null;
    const me = pickMeSpeaker(heard);
    if (me !== null) this.speakers = { me };
    const result = me !== null ? 'found' : 'none';
    this.events.onCalibrated?.(result);
    return result;
  }

  setSpeakers(map: SpeakerMap): void {
    this.speakers = map;
  }

  hear(u: ConversationUtterance): void {
    const at = this.now();
    if (u.speaker !== null && !this.speakersSeen.includes(u.speaker)) this.speakersSeen.push(u.speaker);
    if (this.calibration) {
      this.calibration.push(u);
      const spoken = Array.from(u.text).length;
      if (spoken >= 4 || at - this.calibrationStarted >= CALIBRATION_MAX_MS) this.finishCalibration();
      return;
    }
    const role = speakerRole(u.speaker, this.speakers);
    const line = { role, text: u.text, at, speaker: u.speaker, wall_start: u.start_ms, wall_end: u.end_ms };
    this.lines.push(line);
    if (this.lines.length > 4000) this.lines.splice(0, this.lines.length - 4000);
    this.events.onLine?.(line);

    const words = this.deps.segment(u.text);
    this.popups = hearUtterance(this.popups, { text: u.text, role, at }, words, this.deps.facts);

    const asks = role === 'them' ? [] : detectAsks(u.text);
    if (role === 'them' || (role === 'unknown' && asks.length === 0)) this.struggle = noteThemSpoke(this.struggle, at);
    const before = this.lines.slice(0, -1);
    let explicitAsk = false;
    for (const ask of asks) {
      const explicit = !!this.deps.findWord && isExplicitAsk(ask, before, at);
      explicitAsk = explicitAsk || explicit;
      const r = noteAsk(this.struggle, ask, at, explicit);
      this.struggle = r.state;
      if (r.fire?.explicit && (r.fire.kind === 'how_say' || r.fire.kind === 'what_means')) void this.runFindWord(r.fire.kind, r.fire.target, u.text, 'ask', 'none');
      else if (r.fire) void this.runCheck(r.fire, u.text);
    }
    // "Is he searching for a word?" — his lines, at an interval or after a struggle signal (Jev, a router).
    if (role !== 'them' && this.deps.searching) {
      const s = noteMyLine(this.searching, u.text, at, explicitAsk);
      this.searching = s.state;
      if (s.check) void this.runSearching(u.text);
    }
    this.tick();
  }

  /** One Jev question about his last lines; a routed answer goes on to the word search. */
  private async runSearching(sentence: string): Promise<void> {
    const started = this.now();
    if (!this.deps.online() || !this.deps.searching) return;
    let answer: { outcome: JevSearchingChoice | null; p_yes: number } | null = null;
    try {
      const lines = searchingContext(this.lines, this.now()).map((l) => ({ role: l.role, text: l.text }));
      answer = await this.deps.searching({ lines });
    } catch {
      answer = null;
    }
    const r = routeSearching(this.searching, answer?.outcome ? { choice: answer.outcome, p_yes: answer.p_yes } : null, this.now());
    this.searching = r.state;
    const jev = answer?.outcome ?? 'failed';
    if (!r.proceed) {
      this.events.onWordSearch?.({ trigger: 'jev', jev, routed: false, found: false, source: 'none', outcome: answer ? 'ok' : 'failed', ms: this.now() - started });
      return;
    }
    await this.runFindWord('searching', englishHint(sentence), sentence, 'jev', jev, started);
  }

  /** The word he is looking for (an explicit ask, or a Jev-routed search) → a pop-up at once. */
  private async runFindWord(
    kind: FindWordKind,
    target: string | null,
    sentence: string,
    trigger: 'ask' | 'jev',
    jev: WordSearchEvent['jev'],
    started = this.now(),
  ): Promise<void> {
    const report = (found: boolean, source: WordSearchEvent['source'], outcome: WordSearchEvent['outcome']) =>
      this.events.onWordSearch?.({ trigger, jev, routed: trigger === 'jev', found, source, outcome, ms: this.now() - started });
    if (!this.deps.online() || !this.deps.findWord) return report(false, 'none', 'offline');
    try {
      const lines = struggleContext(this.lines, this.now()).map((l) => ({ role: l.role, text: l.text }));
      const word = await this.deps.findWord({ trigger: { kind, target }, lines });
      report(word.found, word.found ? word.source : 'none', 'ok');
      if (!word.found || !word.hanzi) return;
      this.popups = addStrugglePopup(this.popups, {
        hanzi: word.hanzi,
        sentence,
        reason: trigger === 'jev' ? 'searching' : 'asked',
        status: this.deps.facts(word.hanzi).status,
        role: 'me',
        heard_at: this.now(),
        pinyin: word.pinyin,
        english: word.english,
      });
      this.whys.set(word.hanzi, wordFoundWhy(kind, target, word));
      this.tick();
    } catch {
      report(false, 'none', 'failed');
    }
  }

  private async runCheck(fire: StruggleFire, sentence: string): Promise<void> {
    const started = this.now();
    if (!this.deps.online()) {
      this.events.onStruggleCheck?.({ kind: fire.kind, show: false, outcome: 'offline', ms: 0 });
      return;
    }
    try {
      const lines = struggleContext(this.lines, this.now()).map((l) => ({ role: l.role, text: l.text }));
      const answer = await this.deps.checkStruggle({ trigger: { kind: fire.kind, target: fire.target }, lines });
      this.events.onStruggleCheck?.({ kind: fire.kind, show: answer.show, outcome: 'ok', ms: this.now() - started });
      if (!answer.show || !answer.hanzi) return;
      const englishAsk = fire.kind === 'english_word' || (fire.kind === 'how_say' && fire.target !== null && /[a-z]/i.test(fire.target));
      this.popups = addStrugglePopup(this.popups, {
        hanzi: answer.hanzi,
        sentence,
        reason: englishAsk ? 'english_word' : 'asked',
        status: this.deps.facts(answer.hanzi).status,
        role: 'me',
        heard_at: this.now(),
        pinyin: answer.pinyin,
        english: answer.english,
      });
      this.whys.set(answer.hanzi, answer.why);
      this.tick();
    } catch {
      this.events.onStruggleCheck?.({ kind: fire.kind, show: false, outcome: 'failed', ms: this.now() - started });
    }
  }

  private whys = new Map<string, string>();

  /** Show the next pop-up if it is time (call every second or so). */
  tick(): ShownPopup | null {
    const r = nextPopup(this.popups, this.now());
    this.popups = r.state;
    const c = r.popup;
    if (!c) return null;
    const shown: ShownPopup = {
      id: this.newId(),
      hanzi: c.hanzi,
      pinyin: c.pinyin,
      english: c.english,
      reason: c.reason,
      why: this.whys.get(c.hanzi) ?? '',
      sentence: c.sentence,
      status: c.status,
      repeats: c.repeats,
      at: this.now(),
    };
    const word: ConversationWord = {
      id: shown.id,
      hanzi: c.hanzi,
      pinyin: c.pinyin,
      english: c.english,
      sentence: c.sentence,
      speaker_role: c.role,
      reason: c.reason,
      at: new Date(shown.at).toISOString(),
    };
    this.words = [...this.words, word];
    this.events.onPopup?.(shown);
    if (!c.pinyin || !c.english) {
      void this.deps
        .describe(c.hanzi)
        .then((d) => {
          const pinyin = c.pinyin || d.pinyin;
          const english = c.english || d.english;
          if (pinyin === c.pinyin && english === c.english) return;
          this.words = this.words.map((w) => (w.id === word.id ? { ...w, pinyin, english } : w));
          this.events.onPopupUpdate?.({ ...shown, pinyin, english });
        })
        .catch(() => undefined);
    }
    return shown;
  }

  /**
   * The conversation ended: words heard but never shown (the queue was busy, or they went stale) go on
   * the list too, after the popped ones, with their pinyin / meaning looked up (at most `waitMs`).
   */
  async collectLeftovers(waitMs = 2_000): Promise<void> {
    const left = popupLeftovers(this.popups).filter((c) => !this.words.some((w) => w.hanzi === c.hanzi));
    if (left.length === 0) return;
    const described = await Promise.race([
      Promise.all(left.map((c) => this.deps.describe(c.hanzi).catch(() => ({ pinyin: '', english: '' })))),
      new Promise<null>((r) => setTimeout(() => r(null), waitMs)),
    ]);
    const added: ConversationWord[] = left.map((c, i) => ({
      id: this.newId(),
      hanzi: c.hanzi,
      pinyin: c.pinyin || described?.[i]?.pinyin || '',
      english: c.english || described?.[i]?.english || '',
      sentence: c.sentence,
      speaker_role: c.role,
      reason: c.reason,
      at: new Date(c.heard_at).toISOString(),
    }));
    this.words = [...this.words, ...added];
    this.popups = { ...this.popups, queue: [], missed: [], popped: [...this.popups.popped, ...left.map((c) => c.hanzi)] };
  }

  removeWord(id: string): void {
    this.words = this.words.filter((w) => w.id !== id);
  }

  /** The transcript as saved (only with "Keep the transcript"). */
  transcript(): ConversationLine[] {
    const t0 = this.recordingStartedAt;
    return this.lines.map((l) => {
      const line: ConversationLine = { role: l.role, text: l.text, at: new Date(l.at).toISOString() };
      // Wall-clock token times (> 1e12) → ms into the kept recording.
      if (t0 !== null && l.wall_start > 1e12 && l.wall_end > l.wall_start && l.wall_start >= t0) {
        line.start_ms = l.wall_start - t0;
        line.end_ms = l.wall_end - t0;
      }
      return line;
    });
  }
}
