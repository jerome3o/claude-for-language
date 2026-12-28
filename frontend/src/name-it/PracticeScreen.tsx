/** 🌍 Name It — the practice run (no clock, hints that grow, a word that was shown comes round again) and what was learned. */
import { useState } from 'react';
import { HINT_ENGLISH, HINT_START, HINT_WHERE, HINT_WORD, NAME_IT_LANGUAGES, answerPractice, giveHint, matchNameItAnswer, practiceTarget, readingLine, skipTarget, startHint, withArticle, type NameItGame, type NameItLang, type PracticeState } from '@shared/name-it';
import { AnswerBox } from './AnswerBox';
import { Picture, type Mark } from './Picture';
import { SaidLine, findNote, type Said } from './PlayScreen';
import { pop } from './sound';
import { useSpeaker } from './speech';
import { soundOn } from './storage';

const HINT_BUTTON = ['💡 Hint', '💡 What is it?', '💡 How does it start?', '💡 Show the word', '💡 Hint'];

export function PracticeScreen({ game, picture, lang, state, onState, onDone }: { game: NameItGame; picture: string; lang: NameItLang; state: PracticeState; onState: (s: PracticeState) => void; onDone: (s: PracticeState) => void }) {
  const info = NAME_IT_LANGUAGES[lang];
  const speak = useSpeaker(info.tag);
  const [said, setSaid] = useState<Said | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const target = practiceTarget(state);
  const thing = game.objects.find((o) => o.id === target);
  const level = target ? state.hints[target] ?? 0 : 0;
  const known = state.learned.map((l) => l.id);
  const inPractice = new Set([...state.queue, ...known]);

  const answer = (typed: string): boolean => {
    const n = (said?.n ?? 0) + 1;
    // Things that are not in this practice (found in the round already) are "you have this one", not wrong.
    const m = matchNameItAnswer(typed, lang, game.objects, [...known, ...game.objects.filter((o) => !inPractice.has(o.id)).map((o) => o.id)]);
    if (m.kind === 'already') {
      setSaid({ n, tone: 'info', id: m.id, note: 'you have this one' });
      return true;
    }
    if (m.kind !== 'found') {
      setSaid({ n, tone: 'bad' });
      return false;
    }
    const { state: next, again } = answerPractice(state, m);
    if (soundOn()) pop(again.length ? 0 : next.learned.length - 1);
    navigator.vibrate?.(25);
    setFresh(m.ids);
    setSaid({ n, tone: 'good', id: m.ids[0], note: again.length ? 'comes round once more' : findNote(m, typed, game.objects.find((o) => o.id === m.ids[0])?.names[lang].article) });
    onState(next);
    if (!next.queue.length) window.setTimeout(() => onDone(next), 1000);
    return true;
  };
  const hint = () => {
    setFresh([]);
    setSaid(null);
    onState(giveHint(state));
  };

  const marks: Record<string, Mark> = {};
  for (const id of known) marks[id] = fresh.includes(id) ? 'fresh' : 'found';
  if (target && level >= HINT_WHERE) marks[target] = 'hint';
  const hintText = !thing || level < HINT_WHERE ? null : [
    level === HINT_WHERE ? 'It’s the one glowing in the picture' : null,
    level >= HINT_ENGLISH ? thing.en : null,
    level === HINT_START ? startHint(lang, thing) : null,
    level >= HINT_WORD ? [withArticle(thing.names[lang]), readingLine(thing.names[lang])].filter(Boolean).join(' · ') : null,
  ].filter(Boolean);
  return (
    <main className="ni-play ni-practice" data-testid="ni-practice">
      <header className="ni-bar">
        <button type="button" className="ni-btn is-small" onClick={() => onDone(state)} data-testid="ni-practice-done">Finish</button>
        <span className="ni-count" data-testid="ni-left"><b key={state.queue.length}>{state.queue.length}</b> to go</span>
        <span className="ni-tag">{info.flag} Practice</span>
      </header>
      <Picture game={game} src={picture} lang={lang} marks={marks} labelled={known} description={`The picture. ${state.queue.length} things left to name.`} />
      {hintText && !said ? (
        <div className="ni-hint" role="status" data-testid="ni-hint" key={`${target}-${level}`}>
          <span aria-hidden="true">💡</span>
          <span>{hintText.map((t, i) => (i === hintText.length - 1 && level >= HINT_START ? <b key={i} lang={info.tag}>{t}</b> : <span key={i}>{t}</span>))}</span>
          {level >= HINT_WORD && speak && thing && <button type="button" className="ni-speak" aria-label="Hear it" onPointerDown={(e) => e.preventDefault()} onClick={() => speak(thing.names[lang].word)}>▶</button>}
        </div>
      ) : (
        <SaidLine said={said} game={game} lang={lang} speak={speak} idle="Name anything you can see. No clock, no hurry." />
      )}
      <div className="ni-row ni-help">
        <button type="button" className="ni-btn is-warm" onPointerDown={(e) => e.preventDefault()} onClick={hint} disabled={!target || level >= HINT_WORD} data-testid="ni-hint-button">{level >= HINT_WORD ? 'Now type it' : HINT_BUTTON[level]}</button>
        <button type="button" className="ni-btn" onPointerDown={(e) => e.preventDefault()} onClick={() => { setSaid(null); onState(skipTarget(state)); }} disabled={state.queue.length < 2 || level === 0} data-testid="ni-skip">A different one</button>
      </div>
      <AnswerBox lang={info.tag} placeholder={`${info.flag} ${info.placeholder}`} hint={`${info.en}. ${info.how}`} onAnswer={answer} />
    </main>
  );
}

export function LearnedScreen({ game, lang, state, onAgain, onOther, onMore }: { game: NameItGame; picture: string; lang: NameItLang; state: PracticeState; onAgain: () => void; onOther: () => void; onMore: (ids: string[]) => void }) {
  const info = NAME_IT_LANGUAGES[lang];
  const speak = useSpeaker(info.tag);
  const groups: Array<[string, string[]]> = [
    ['🌱 New words you learned', state.learned.filter((l) => l.help >= HINT_WORD).map((l) => l.id)],
    ['💡 With a little hint', state.learned.filter((l) => l.help > 0 && l.help < HINT_WORD).map((l) => l.id)],
    ['✨ All by yourself', state.learned.filter((l) => l.help === 0).map((l) => l.id)],
  ];
  const n = state.learned.length;
  return (
    <main className="ni-result" data-testid="ni-learned">
      <header className="ni-score">
        <p className="ni-score-emoji" aria-hidden="true">{n ? '🌳' : '🌱'}</p>
        <h1><b>{n}</b> <span>{n === 1 ? 'word' : 'words'} in {info.en} {info.flag}</span></h1>
        <p>{state.queue.length ? `${state.queue.length} left for another time.` : 'Every one of them. Ready to beat your score?'}</p>
      </header>
      <nav className="ni-next" aria-label="What next">
        <button type="button" className="ni-btn is-main" onClick={onAgain} data-testid="ni-again">↻ Play it again</button>
        {state.queue.length > 0 && <button type="button" className="ni-btn is-warm" onClick={() => onMore(state.queue)}>💡 The other {state.queue.length}</button>}
        <button type="button" className="ni-btn" onClick={onOther} data-testid="ni-other">🌍 Another language</button>
      </nav>
      {groups.filter(([, ids]) => ids.length).map(([title, ids]) => (
        <section key={title} aria-label={title}>
          <h2 className="ni-h2">{title}</h2>
          <ul className="ni-list">
            {game.objects.filter((o) => ids.includes(o.id)).map((o) => {
              const name = o.names[lang];
              const reading = readingLine(name);
              return (
                <li key={o.id}>
                  <button type="button" className="ni-item" onClick={() => speak?.(name.word)} disabled={!speak}>
                    <span className="ni-item-text"><b lang={info.tag}>{withArticle(name)}</b>{reading && <i>{reading}</i>}<small>{o.en}</small></span>
                    {speak && <span className="ni-speak" aria-hidden="true">▶</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </main>
  );
}
