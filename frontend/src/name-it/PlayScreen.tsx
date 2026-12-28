/** 🌍 Name It — a round: the picture, one box, two minutes that start again with every find. */
import { useEffect, useRef, useState } from 'react';
import { NAME_IT_CLOCK_MS, NAME_IT_LANGUAGES, answerRound, clockText, finishRound, matchNameItAnswer, readingLine, tickRound, timeLeft, withArticle, type NameItGame, type NameItLang, type NameItMatch, type NameItRound } from '@shared/name-it';
import { AnswerBox } from './AnswerBox';
import { Picture, type Mark } from './Picture';
import { pop } from './sound';
import { useSpeaker } from './speech';
import { saveSound, soundOn } from './storage';

export interface Said {
  /** Changes with every answer, so the same word twice still moves. */
  n: number;
  tone: 'good' | 'info' | 'bad';
  id?: string;
  note?: string;
}

/** What to say about a find beyond the word itself. */
export function findNote(m: NameItMatch, typed: string, right: string | undefined): string | undefined {
  if (m.kind !== 'found') return undefined;
  if (m.wrongArticle) return `it’s ${right}`;
  if (m.how === 'spelling') return 'written like this';
  if (m.how === 'other') return `“${typed.trim()}” counts too`;
  return m.ids.length > 1 ? `×${m.ids.length}` : undefined;
}

/** The line above the box: the word just named, its reading, its English, ▶. */
export function SaidLine({ said, game, lang, speak, idle }: { said: Said | null; game: NameItGame; lang: NameItLang; speak: ((t: string) => void) | null; idle: string }) {
  const o = said?.id ? game.objects.find((x) => x.id === said.id) : undefined;
  const name = o?.names[lang];
  return (
    <div className="ni-said" role="status" aria-live="polite" data-testid="ni-said">
      {o && name && said ? (
        <div key={said.n} className={`ni-said-word is-${said.tone}`}>
          <span className="ni-tick" aria-hidden="true">{said.tone === 'good' ? '✓' : '↺'}</span>
          <span className="ni-said-text">
            <b lang={NAME_IT_LANGUAGES[lang].tag}>{withArticle(name)}</b>
            <small>{[readingLine(name), o.en, said.note].filter(Boolean).join(' · ')}</small>
          </span>
          {speak && <button type="button" className="ni-speak" aria-label="Hear it" onPointerDown={(e) => e.preventDefault()} onClick={() => speak(name.word)}>▶</button>}
        </div>
      ) : (
        // A wrong word is only felt (the box shakes) and, for a screen reader, heard.
        <span className={said ? 'ni-sr' : 'ni-idle'} key={said?.n ?? 'idle'}>{said ? 'No, not that' : idle}</span>
      )}
    </div>
  );
}

export function PlayScreen({ game, picture, lang, round, onRound }: { game: NameItGame; picture: string; lang: NameItLang; round: NameItRound; onRound: (r: NameItRound) => void }) {
  const info = NAME_IT_LANGUAGES[lang];
  const speak = useSpeaker(info.tag);
  const [now, setNow] = useState(() => Date.now());
  const [said, setSaid] = useState<Said | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const [sound, setSound] = useState(soundOn);
  // Everything found: the last one gets its moment on the picture before the result, and nothing else counts.
  const [full, setFull] = useState<NameItRound | null>(null);
  const latest = useRef(round);
  latest.current = full ?? round;
  const report = useRef(onRound);
  report.current = onRound;

  // The clock only looks at the time: woken late, it still ends when it should have.
  useEffect(() => {
    const look = () => {
      const t = Date.now();
      setNow(t);
      const r = tickRound(latest.current, t);
      if (r !== latest.current) report.current(r);
    };
    const timer = window.setInterval(look, 200);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);

  const total = game.objects.length;
  const left = timeLeft(full ?? round, now);
  const answer = (typed: string): boolean => {
    if (full) return true;
    const t = Date.now();
    const m = matchNameItAnswer(typed, lang, game.objects, round.found);
    const next = answerRound(round, m, total, t);
    const n = (said?.n ?? 0) + 1;
    setNow(t);
    if (next.end === 'time') {
      onRound(next);
      return true;
    }
    if (m.kind === 'found') {
      if (sound) pop(next.found.length - 1);
      navigator.vibrate?.(25);
      setFresh(m.ids);
      setSaid({ n, tone: 'good', id: m.ids[0], note: findNote(m, typed, game.objects.find((o) => o.id === m.ids[0])?.names[lang].article) });
      if (next.end) {
        setFull(next);
        window.setTimeout(() => report.current(next), 1000);
      } else onRound(next);
      return true;
    }
    if (m.kind === 'already') {
      setSaid({ n, tone: 'info', id: m.id, note: 'you have this one' });
      return true;
    }
    setSaid({ n, tone: 'bad' });
    return false;
  };

  const found = Array.from(new Set([...(full ?? round).found, ...fresh]));
  const marks: Record<string, Mark> = {};
  for (const id of found) marks[id] = fresh.includes(id) ? 'fresh' : 'found';
  const low = left <= 20_000;
  return (
    <main className="ni-play" data-testid="ni-play">
      <header className="ni-bar">
        <button type="button" className="ni-btn is-small" onClick={() => onRound(finishRound(round, Date.now()))} data-testid="ni-done">I’m done</button>
        <span className="ni-count" data-testid="ni-count" aria-label={`${found.length} of ${total} found`}><b key={found.length}>{found.length}</b>/{total}</span>
        <span className={`ni-clock ${low ? 'is-low' : ''}`} role="timer" aria-label="Time left" data-testid="ni-clock">{clockText(left)}</span>
        <button type="button" className="ni-icon" aria-label="Sound" aria-pressed={sound} onPointerDown={(e) => e.preventDefault()} onClick={() => { setSound(!sound); saveSound(!sound); }}>{sound ? '🔊' : '🔇'}</button>
      </header>
      <div className={`ni-time ${low ? 'is-low' : ''}`} aria-hidden="true"><i style={{ transform: `scaleX(${left / NAME_IT_CLOCK_MS})` }} /></div>
      <Picture game={game} src={picture} lang={lang} marks={marks} labelled={found} description={`The picture. ${found.length} of ${total} things found so far.`} />
      <SaidLine said={said} game={game} lang={lang} speak={speak} idle={info.how} />
      <AnswerBox lang={info.tag} placeholder={`${info.flag} ${info.placeholder}`} hint={`${info.en}. ${info.how}`} onAnswer={answer} />
    </main>
  );
}
