/** 🌍 Name It — the end: the score, the squares to paste to friends, then every answer on the picture and in a list. */
import { useEffect, useRef, useState } from 'react';
import { NAME_IT_LANGUAGES, nameItShareText, rankEmoji, readingLine, withArticle, type NameItGame, type NameItLang, type NameItRound } from '@shared/name-it';
import { canShare, copyText, shareOrCopy } from '../maps/share';
import { Picture, type Mark } from './Picture';
import { useSpeaker } from './speech';

const COLORS = ['#ff7a45', '#ffc53d', '#2fb67c', '#4d8dff', '#c26bff'];

function Confetti() {
  return (
    <div className="ni-confetti" aria-hidden="true">
      {Array.from({ length: 40 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, background: COLORS[i % COLORS.length], animationDelay: `${(i % 10) * 0.07}s`, animationDuration: `${1.7 + ((i * 7) % 10) / 9}s` }} />
      ))}
    </div>
  );
}

function headline(n: number, total: number, end: NameItRound['end']): string {
  if (n >= total) return 'You named everything!';
  if (n === 0) return end === 'time' ? 'Time’s up. Have a look at the answers!' : 'Have a look at the answers!';
  return end === 'time' ? 'Time’s up!' : n / total >= 0.6 ? 'Well spotted!' : 'Nice going!';
}

export function ShareCard({ text, url, onToast }: { text: string; url: string; onToast: (t: string) => void }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    if (!(await copyText(text))) {
      onToast('Couldn’t copy. Select the text and copy it yourself.');
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2500);
  };
  return (
    <section className="ni-share" aria-label="Your result to share">
      <pre data-testid="ni-share-text">{text.slice(0, text.length - url.length)}<span className="ni-share-link">{url.replace(/^https?:\/\//, '')}</span></pre>
      <div className="ni-row">
        <button type="button" className={`ni-btn is-main ${copied ? 'is-done' : ''}`} onClick={() => void copy()} data-testid="ni-copy">{copied ? '✓ Copied' : '📋 Copy result'}</button>
        {canShare() && <button type="button" className="ni-btn" onClick={() => void shareOrCopy(text).then((r) => { if (r === 'copied') onToast('Copied'); })} data-testid="ni-share">📤 Share</button>}
      </div>
      <span className="ni-sr" role="status">{copied ? 'Copied' : ''}</span>
    </section>
  );
}

export function useToast(): [React.ReactNode, (t: string) => void] {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    text ? <div className="ni-toast" role="status">{text}</div> : null,
    (t) => {
      setText(t);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setText(null), 3000);
    },
  ];
}

export function ResultScreen({ game, picture, lang, round, newBest, best, url, onPractice, onAgain, onOther }: {
  game: NameItGame; picture: string; lang: NameItLang; round: NameItRound; newBest: boolean; best: number | null; url: string;
  onPractice: (ids: string[]) => void; onAgain: () => void; onOther: () => void;
}) {
  const info = NAME_IT_LANGUAGES[lang];
  const speak = useSpeaker(info.tag);
  const [selected, setSelected] = useState<string | null>(null);
  const [toast, showToast] = useToast();
  const found = new Set(round.found);
  const total = game.objects.length;
  const n = found.size;
  const missed = game.objects.filter((o) => !found.has(o.id)).map((o) => o.id);
  const all = game.objects.map((o) => o.id);
  const marks: Record<string, Mark> = {};
  const numbers: Record<string, number> = {};
  game.objects.forEach((o, i) => {
    marks[o.id] = found.has(o.id) ? 'found' : 'missed';
    numbers[o.id] = i + 1;
  });
  const pick = (id: string) => {
    setSelected(id);
    const o = game.objects.find((x) => x.id === id);
    if (o && speak) speak(o.names[lang].word);
  };
  return (
    <main className="ni-result" data-testid="ni-result">
      {n > 0 && n >= total && <Confetti />}
      <header className="ni-score">
        <p className="ni-score-emoji" aria-hidden="true">{rankEmoji(n, total)}</p>
        <h1 data-testid="ni-score"><b>{n}</b>/{total} <span>in {info.en} {info.flag}</span></h1>
        <p>{headline(n, total, round.end)}{newBest ? ' That’s your new best.' : best !== null && best > n ? ` Your best is ${best}.` : ''}</p>
      </header>
      <ShareCard text={nameItShareText({ lang, objectIds: all, found, url })} url={url} onToast={showToast} />
      <nav className="ni-next" aria-label="What next">
        {missed.length > 0 && missed.length < total && <button type="button" className="ni-btn is-warm" onClick={() => onPractice(missed)} data-testid="ni-practice-missed">💡 Learn the {missed.length} you missed</button>}
        <button type="button" className={`ni-btn ${missed.length === total ? 'is-warm' : ''}`} onClick={() => onPractice(all)} data-testid="ni-practice-all">💡 Practise all {total}, with hints</button>
        <button type="button" className="ni-btn" onClick={onAgain} data-testid="ni-again">↻ Play again</button>
        <button type="button" className="ni-btn" onClick={onOther} data-testid="ni-other">🌍 Another language</button>
      </nav>
      <section className="ni-answers" aria-label={`Every answer in ${info.en}`}>
        <h2 className="ni-h2">All the answers</h2>
        <div className="ni-answers-body">
          <Picture game={game} src={picture} lang={lang} marks={marks} labelled={all} numbers={numbers} selected={selected} onPick={pick} description="The picture with every answer on it. The same answers are in the list." className="ni-sticky" />
          <ol className="ni-list" data-testid="ni-answers">
            {game.objects.map((o) => {
              const name = o.names[lang];
              const got = found.has(o.id);
              const reading = readingLine(name);
              return (
                <li key={o.id} className={`${got ? 'is-found' : 'is-missed'} ${selected === o.id ? 'is-selected' : ''}`}>
                  <button type="button" className="ni-item" onClick={() => pick(o.id)}>
                    <span className="ni-num" aria-hidden="true">{numbers[o.id]}</span>
                    <span className="ni-item-text">
                      <b lang={info.tag}>{withArticle(name)}</b>
                      {reading && <i lang={lang === 'ja' ? info.tag : undefined}>{reading}</i>}
                      <small>{o.en}</small>
                    </span>
                    <span className="ni-mark"><span aria-hidden="true">{got ? '✓' : '·'}</span><span className="ni-sr">{got ? 'found' : 'missed'}</span></span>
                    {speak && <span className="ni-speak" aria-hidden="true">▶</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </section>
      {toast}
    </main>
  );
}
