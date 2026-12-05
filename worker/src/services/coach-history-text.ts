/**
 * The Coach's structured answers as the model reads them in a follow-up (docs/CHAT.md "Coach follow-ups never
 * show JSON").
 *
 * The follow-up chat used to get the check card as its raw JSON in an assistant turn ("Here is the structured
 * analysis I gave the user: {…}"). The model copied that shape: asked a follow-up that changed the correction,
 * it wrote a whole new `{"kind":"chinese","coach":{…}}` into its text reply, which the apps showed as raw JSON.
 * Now the card reaches the model as plain prose that names every fact the card shows, and a reply that still
 * carries a card (stored before this) has it turned into the same prose — so no assistant turn is ever JSON.
 */
import { asCoachAnalysis, splitCoachJsonReply } from '@shared/coach/jsonReply';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** "汉字 (pīnyīn) — "english"" with the empty parts left out. */
function sentence(o: Obj): string {
  const hanzi = s(o.hanzi);
  const pinyin = s(o.pinyin);
  const english = s(o.english);
  return [hanzi, pinyin ? `(${pinyin})` : '', english ? `— "${english}"` : ''].filter(Boolean).join(' ');
}

function bullets(title: string, lines: string[]): string[] {
  return lines.length ? [title, ...lines.map((l) => `- ${l}`)] : [];
}

/** One analysis (the stored JSON of an analysis row, or a card found in a reply) as prose. */
export function coachAnalysisAsText(raw: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return raw;
  }
  const a = asCoachAnalysis(parsed);
  if (!a) return raw;
  const lines: string[] = [];
  if (a.kind === 'chinese' && isObj(a.coach)) {
    const c = a.coach;
    lines.push('I checked the sentence and showed the result as a card (the app draws it from my check — it is not text I wrote):');
    const grade = s(c.grade) || (c.isCorrect === true ? 'right' : 'needs_work');
    lines.push(`Grade: ${grade}${s(c.headline) ? ` — ${s(c.headline)}` : ''}`);
    if (isObj(c.corrected)) lines.push(`Corrected: ${sentence(c.corrected)}`);
    if (s(c.critique)) lines.push(`What I said: ${s(c.critique)}`);
    lines.push(
      ...bullets(
        'Issues:',
        list(c.issues).map((i) => [`${s(i.type) || 'issue'}:`, s(i.original), s(i.suggestion) ? `→ ${s(i.suggestion)}` : '', s(i.explanation) ? `(${s(i.explanation)})` : ''].filter(Boolean).join(' ')),
      ),
      ...bullets('Other ways to say it:', list(c.alternatives).map((x) => `${sentence(x)}${s(x.note) ? `. ${s(x.note)}` : ''}`)),
      ...bullets('Words worth learning:', list(c.vocabSuggestions).map(sentence)),
    );
  } else if (a.kind === 'english' && isObj(a.translation)) {
    const t = a.translation;
    lines.push('I translated the sentence and showed it as a card (the app draws it from my translation — it is not text I wrote):');
    if (isObj(t.primary)) lines.push(`Translation: ${sentence(t.primary)}${s(t.primary.note) ? `. ${s(t.primary.note)}` : ''}`);
    lines.push(
      ...bullets('Other ways to say it:', list(t.alternatives).map((x) => `${sentence(x)}${s(x.note) ? `. ${s(x.note)}` : ''}`)),
      ...bullets('Words:', list(t.words).map(sentence)),
      ...bullets('Grammar:', list(t.grammar_points).map((g) => [s(g.pattern), s(g.explanation)].filter(Boolean).join(': '))),
    );
  } else if (a.kind === 'explain' && isObj(a.breakdown)) {
    const b = a.breakdown;
    lines.push('I explained the sentence word by word and showed it as a card (the app draws it — it is not text I wrote):');
    lines.push(`Sentence: ${sentence({ hanzi: b.hanzi, pinyin: b.pinyin, english: b.translation })}`);
    lines.push(...bullets('Words:', list(b.words).map((w) => [s(w.hanzi), s(w.pinyin) ? `(${s(w.pinyin)})` : '', s(w.gloss)].filter(Boolean).join(' '))));
    if (s(b.construction)) lines.push(`How it is built: ${s(b.construction)}`);
  } else if (a.kind === 'clarify' && isObj(a.clarify)) {
    const q = a.clarify;
    const options = Array.isArray(q.options) ? q.options.filter((o): o is string => typeof o === 'string') : [];
    lines.push(`Before translating I asked which they meant: ${s(q.question)}${options.length ? ` (options: ${options.join(' / ')})` : ''}`);
  }
  return lines.join('\n');
}

/** A text reply for the model's history: a card it carries (an older reply) becomes the same prose. */
export function coachReplyHistoryText(raw: string): string {
  const split = splitCoachJsonReply(raw);
  if (split.kind === 'none') return raw;
  if (split.kind === 'partial') return split.text || '(My reply here was cut off.)';
  return [coachAnalysisAsText(split.analysis), split.text].filter(Boolean).join('\n\n');
}
