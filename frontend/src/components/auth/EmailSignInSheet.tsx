/**
 * "Sign in" from the signed-out banner (or "Sign back in" when switching accounts) for someone who last
 * signed in with an e-mail code: the same code flow in a sheet, instead of sending them to Google —
 * which is blocked where they may be (mainland China). Google stays one tap away.
 */
import { EmailSignIn } from './EmailSignIn';

export function EmailSignInSheet({ email, onClose, onGoogle }: { email?: string | null; onClose: () => void; onGoogle: () => void }) {
  return (
    <div className="modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="modal email-signin-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="email-signin-sheet-title"
        onClick={(e) => e.stopPropagation()}
        data-testid="email-signin-sheet"
        style={{ maxHeight: '90dvh' }}
      >
        <div className="modal-header">
          <h2 className="modal-title" id="email-signin-sheet-title">Sign in again</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <p style={{ margin: '0 0 0.25rem', color: 'var(--color-text-light)', fontSize: '0.9375rem' }}>
          Your reviews are saved on this device and upload once you’re signed in.
        </p>
        <button type="button" className="email-signin-link" onClick={onGoogle} style={{ marginBottom: '0.5rem' }} data-testid="email-signin-sheet-google">
          Sign in with Google instead
        </button>
        {/* Its button row is the form's last child: pinned with .sheet-footer (CLAUDE.md "Sheets"). */}
        <EmailSignIn initialEmail={email ?? undefined} autoFocus={!email} actionsClassName="sheet-footer" />
      </div>
    </div>
  );
}
