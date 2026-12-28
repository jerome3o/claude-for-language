/**
 * 🌍 Name It — the one input. Enter (or the button) checks what is typed; the Enter that only confirms a Japanese,
 * Chinese or Korean composition never does. A wrong word shakes, stays, and is selected so the next key replaces it.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';

/** Is this keydown the input method's own Enter? (`isComposing`; 229 is what Safari sends just after it.) */
export function isComposingEnter(e: { key: string; isComposing?: boolean; keyCode?: number }): boolean {
  return e.key === 'Enter' && (e.isComposing === true || e.keyCode === 229);
}

export interface AnswerBoxHandle {
  focus: () => void;
}

export const AnswerBox = forwardRef<AnswerBoxHandle, {
  lang: string;
  placeholder: string;
  hint: string;
  /** true = taken (the box clears), false = wrong (it shakes). */
  onAnswer: (text: string) => boolean;
  children?: ReactNode;
}>(function AnswerBox({ lang, placeholder, hint, onAnswer, children }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const waiting = useRef(false);
  const timer = useRef(0);
  const [value, setValue] = useState('');
  const [shake, setShake] = useState(false);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }), []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const check = (text: string) => {
    if (!text.trim()) return;
    if (onAnswer(text)) {
      setValue('');
      return;
    }
    setValue(text);
    setShake(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShake(false), 420);
    window.setTimeout(() => input.current?.select(), 0);
  };

  return (
    <form
      className="ni-answer"
      onSubmit={(e) => {
        e.preventDefault();
        if (!composing.current) check(input.current?.value ?? '');
      }}
    >
      <input
        ref={input}
        className={`ni-input ${shake ? 'is-shaking' : ''}`}
        value={value}
        lang={lang}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (isComposingEnter({ key: e.key, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) e.preventDefault();
        }}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={(e) => {
          composing.current = false;
          if (waiting.current) {
            waiting.current = false;
            check(e.currentTarget.value);
          }
        }}
        placeholder={placeholder}
        aria-label={`What can you see? ${hint}`}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="go"
        maxLength={60}
        autoFocus
        data-testid="ni-input"
      />
      <button
        type="button"
        className="ni-go"
        aria-label="Check"
        data-testid="ni-check"
        // Keeps the keyboard up: the box never loses its focus to the button.
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => {
          const el = input.current;
          if (!el) return;
          if (composing.current) {
            // Finish the composition first; its end checks the word.
            waiting.current = true;
            el.blur();
            el.focus();
          } else check(el.value);
        }}
      >
        ↵
      </button>
      {children}
    </form>
  );
});
