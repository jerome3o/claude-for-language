/**
 * "Sign in with e-mail" (docs/AUTH.md "Sign in with an e-mail code"): the alternative to Google sign-in,
 * which is blocked in mainland China. E-mail → (the neutral "if this address can sign in…") → 6-digit
 * code → the same `?code=` hand-off Google ends with (services/signIn.ts finishCodeSignIn), so sessions
 * and the account checks are identical. Used on the sign-in page, the /join page (with the invite) and
 * the signed-out sheet. Lab twin: ui/home/EmailSignInPanel.kt.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  EMAIL_CODE_LENGTH,
  cleanEmailCode,
  emailSignInErrorMessage,
  isPlausibleEmail,
  normalizeSignInEmail,
  resendSecondsLeft,
} from '@shared/auth/emailSignIn';
import { startEmailSignIn, verifyEmailSignIn } from '../../api/emailSignIn';
import { finishCodeSignIn, lastSignInEmail, prepareCodeSignIn } from '../../services/signIn';
import { track } from '../../services/analytics';
import './EmailSignIn.css';

export interface EmailSignInProps {
  /** The /join link's invite token: admits a new address like "Continue with Google" from that link. */
  invite?: string | null;
  initialEmail?: string;
  /** Light (cards, sheets) or dark (the sign-in page). */
  tone?: 'light' | 'dark';
  autoFocus?: boolean;
  /** Extra class on the button row (a sheet passes `sheet-footer`). */
  actionsClassName?: string;
  /** Tests: where the hand-off goes (default: window.location.replace). */
  onFinish?: (url: string) => void;
  /** Tests: the clock. */
  now?: () => number;
}

type Step = 'email' | 'code';

export function EmailSignIn({ invite = null, initialEmail, tone = 'light', autoFocus = false, actionsClassName = '', onFinish, now = Date.now }: EmailSignInProps) {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(() => initialEmail ?? lastSignInEmail());
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [clock, setClock] = useState(() => now());
  const codeInput = useRef<HTMLInputElement>(null);
  const submittedCode = useRef<string | null>(null);

  const wait = resendSecondsLeft(sentAt, clock);
  useEffect(() => {
    if (step !== 'code' || wait <= 0) return;
    const t = setInterval(() => setClock(now()), 1000);
    return () => clearInterval(t);
  }, [step, wait, now]);

  useEffect(() => {
    if (step === 'code') codeInput.current?.focus();
  }, [step]);

  const send = async () => {
    const address = normalizeSignInEmail(email);
    if (!isPlausibleEmail(address)) {
      setError('Type the whole e-mail address, like name@example.com.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // A resend keeps the same verifier / challenge; a new address starts a fresh one.
      const ch = step === 'code' && challenge ? challenge : await prepareCodeSignIn();
      if (!ch) {
        setError('This browser can’t sign in securely here. Open the app over https in a normal browser.');
        return;
      }
      const res = await startEmailSignIn({ email: address, challenge: ch, invite });
      if (!res.ok) {
        track('auth.email_code', { step: 'start', outcome: res.reason });
        setError(emailSignInErrorMessage(res.reason));
        return;
      }
      track('auth.email_code', { step: 'start', outcome: 'sent' });
      setChallenge(ch);
      setEmail(address);
      setCode('');
      submittedCode.current = null;
      const t = now();
      setSentAt(t);
      setClock(t);
      setStep('code');
    } finally {
      setBusy(false);
    }
  };

  const verify = async (raw: string) => {
    const clean = cleanEmailCode(raw);
    if (!clean) {
      setError(`Type the ${EMAIL_CODE_LENGTH}-digit code from the e-mail.`);
      return;
    }
    if (!challenge || busy) return;
    submittedCode.current = clean;
    setBusy(true);
    setError(null);
    const res = await verifyEmailSignIn({ email: normalizeSignInEmail(email), code: clean, challenge });
    if (res.ok) {
      track('auth.email_code', { step: 'verify', outcome: 'ok' });
      finishCodeSignIn(res.code, res.path, normalizeSignInEmail(email), onFinish);
      return; // the page leaves; stay "busy"
    }
    track('auth.email_code', { step: 'verify', outcome: res.reason });
    setBusy(false);
    setError(emailSignInErrorMessage(res.reason));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (step === 'email') void send();
    else void verify(code);
  };

  const onCodeChange = (value: string) => {
    const next = value.replace(/[^\d\s-]/g, '').slice(0, EMAIL_CODE_LENGTH + 2);
    setCode(next);
    const clean = cleanEmailCode(next);
    // Six digits typed (or pasted / filled from the e-mail): sign in without another tap.
    if (clean && clean !== submittedCode.current && !busy) void verify(clean);
  };

  return (
    <form className={`email-signin email-signin--${tone}`} onSubmit={onSubmit} noValidate data-testid="email-signin">
      {step === 'email' ? (
        <>
          <label className="email-signin-label" htmlFor="email-signin-address">E-mail address</label>
          <input
            id="email-signin-address"
            className="email-signin-input"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus={autoFocus}
            disabled={busy}
            data-testid="email-signin-address"
          />
          <p className="email-signin-hint">We’ll e-mail you a 6-digit code. No password.</p>
        </>
      ) : (
        <>
          <p className="email-signin-sent" role="status" data-testid="email-signin-sent">
            If <strong>{email}</strong> can sign in, we’ve sent a 6-digit code to it. It can take a minute — check
            your spam folder too. The code works for 10 minutes.
          </p>
          <label className="email-signin-label" htmlFor="email-signin-code">6-digit code</label>
          <input
            id="email-signin-code"
            ref={codeInput}
            className="email-signin-input email-signin-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            placeholder="123456"
            value={code}
            onChange={(e) => onCodeChange(e.target.value)}
            disabled={busy}
            data-testid="email-signin-code"
          />
        </>
      )}

      {error && <p className="email-signin-error" role="alert" data-testid="email-signin-error">{error}</p>}

      <div className={`email-signin-actions ${actionsClassName}`.trim()}>
        {step === 'email' ? (
          <button type="submit" className="email-signin-primary" disabled={busy} data-testid="email-signin-send">
            {busy ? 'Sending…' : 'Send code'}
          </button>
        ) : (
          <>
            <button type="submit" className="email-signin-primary" disabled={busy} data-testid="email-signin-verify">
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <div className="email-signin-secondary-row">
              <button type="button" className="email-signin-link" onClick={() => void send()} disabled={busy || wait > 0} data-testid="email-signin-resend">
                {wait > 0 ? `Send a new code in ${wait} s` : 'Send a new code'}
              </button>
              <button
                type="button"
                className="email-signin-link"
                onClick={() => { setStep('email'); setCode(''); setError(null); setSentAt(null); setChallenge(null); }}
                disabled={busy}
                data-testid="email-signin-change"
              >
                Use a different e-mail
              </button>
            </div>
          </>
        )}
      </div>
    </form>
  );
}
