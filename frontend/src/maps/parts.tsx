/**
 * 🌍 Map quiz — small shared pieces: the answer box, the clock, the toast, the share box, names.
 */
import { forwardRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { formatDuration, type MapQuizRegion } from '@shared/map-quiz';
import { canShare, copyText, shareOrCopy } from './share';

/** "广东 Guangdong" for China, the name elsewhere. */
export function regionTitle(r: MapQuizRegion): string {
  return r.hanzi ? `${r.hanzi} ${r.name}` : r.name;
}

// ---------------------------------------------------------------------------------------------- clock

/** Counts up from `startedAt` (or down to `limitMs`), ticking on its own so nothing else re-renders. */
export function Clock({ startedAt, stoppedAt, limitMs, onLimit, testId = 'mq-clock' }: { startedAt: number; stoppedAt?: number | null; limitMs?: number | null; onLimit?: () => void; testId?: string }) {
  const [now, setNow] = useState(() => Date.now());
  const fired = useRef(false);
  useEffect(() => {
    if (stoppedAt) return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [stoppedAt]);
  const elapsed = (stoppedAt ?? now) - startedAt;
  useEffect(() => {
    if (limitMs && !stoppedAt && elapsed >= limitMs && !fired.current) {
      fired.current = true;
      onLimit?.();
    }
  }, [elapsed, limitMs, stoppedAt, onLimit]);
  const left = limitMs ? Math.max(0, limitMs - elapsed) : null;
  return (
    <span className={`mq-clock ${left !== null && left < 60_000 ? 'is-low' : ''}`} data-testid={testId} aria-label={left !== null ? 'Time left' : 'Time'}>
      {left !== null ? `${formatDuration(left + 999)} left` : formatDuration(elapsed)}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------- toast

export function useToast(): [ReactNode, (text: string) => void] {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = (t: string) => {
    setText(t);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setText(null), 2200);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const node = text ? <div className="mq-toast" role="status" data-testid="mq-toast">{text}</div> : null;
  return [node, show];
}

// ---------------------------------------------------------------------------------------------- answer box

export interface AnswerBoxProps {
  placeholder: string;
  /** Called on every change; return true when the text was taken (the box clears). */
  onType: (text: string) => boolean;
  /** Enter / Go; return true to clear the box. */
  onEnter: (text: string) => boolean;
  /** Changes → the box shakes (a wrong answer). */
  shakeKey?: number;
  disabled?: boolean;
  children?: ReactNode;
  lang?: string;
}

/**
 * The input row, at the bottom of the screen (it rides above the phone's keyboard: the page is sized to the visual
 * viewport). No autocorrect / autocapitalise — names are checked as typed.
 */
export const AnswerBox = forwardRef<HTMLInputElement, AnswerBoxProps>(function AnswerBox({ placeholder, onType, onEnter, shakeKey = 0, disabled, children, lang }, ref) {
  const [value, setValue] = useState('');
  const composing = useRef(false);
  // A wrong answer shakes the box (a class for 0.4 s — never a remount, which would close the phone's keyboard).
  const [shaking, setShaking] = useState(false);
  useEffect(() => {
    if (!shakeKey) return;
    setShaking(true);
    const t = window.setTimeout(() => setShaking(false), 420);
    return () => window.clearTimeout(t);
  }, [shakeKey]);
  const take = (v: string) => {
    if (composing.current) {
      setValue(v);
      return;
    }
    setValue(onType(v) ? '' : v);
  };
  return (
    <form
      className="mq-answer"
      onSubmit={(e) => {
        e.preventDefault();
        if (onEnter(value)) setValue('');
      }}
    >
      <input
        ref={ref}
        className={`mq-input ${shaking ? 'is-shake' : ''}`}
        value={value}
        onChange={(e) => take(e.target.value)}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={(e) => { composing.current = false; take((e.target as HTMLInputElement).value); }}
        placeholder={placeholder}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-label={placeholder}
        disabled={disabled}
        lang={lang}
        data-testid="mq-input"
        autoFocus
      />
      {children}
    </form>
  );
});

// ---------------------------------------------------------------------------------------------- share box

export function ShareBox({ text, title, url, onToast }: { text: string; title: string; url: string; onToast: (t: string) => void }) {
  const share = canShare();
  return (
    <div className="mq-share" data-testid="mq-share">
      <pre className="mq-share-text" data-testid="mq-share-text">{text}</pre>
      <div className="mq-share-row">
        <button
          type="button"
          className="mq-btn mq-btn-primary"
          data-testid="mq-copy-score"
          onClick={async () => {
            const r = await shareOrCopy(text, { title, url });
            if (r === 'copied') onToast('Score copied — paste it to your friends');
            else if (r === 'failed') onToast("Couldn't copy — select the text above");
          }}
        >
          {share ? '📤 Share score' : '📋 Copy score'}
        </button>
        {share && (
          <button
            type="button"
            className="mq-btn"
            data-testid="mq-copy-only"
            onClick={async () => onToast((await copyText(text)) ? 'Score copied' : "Couldn't copy — select the text above")}
          >
            📋 Copy
          </button>
        )}
      </div>
    </div>
  );
}

/** "🔗 Copy link" / share the page itself. */
export function LinkButton({ url, title, onToast, label = '🔗 Share with friends' }: { url: string; title: string; onToast: (t: string) => void; label?: string }) {
  return (
    <button
      type="button"
      className="mq-btn"
      data-testid="mq-copy-link"
      onClick={async () => {
        const r = await shareOrCopy(`${title}\n${url}`, { title, url });
        if (r === 'copied') onToast('Link copied');
        else if (r === 'failed') onToast(url);
      }}
    >
      {label}
    </button>
  );
}

// ---------------------------------------------------------------------------------------------- confetti

const CONFETTI_COLORS = ['#16a34a', '#eab308', '#3b82f6', '#dc2626', '#a855f7', '#14b8a6'];

export function Confetti() {
  const pieces = useRef(
    Array.from({ length: 36 }, (_, i) => ({
      left: (i * 37) % 100,
      delay: (i % 9) * 0.08,
      dur: 1.6 + ((i * 7) % 10) / 10,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      rot: (i * 47) % 360,
    })),
  ).current;
  return (
    <div className="mq-confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, background: p.color, transform: `rotate(${p.rot}deg)` }} />
      ))}
    </div>
  );
}
