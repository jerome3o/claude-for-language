# Sign-in, sessions, invites & onboarding

How people get in (invite-only), how sessions work on every app, and what a new invitee sees first.
CLAUDE.md keeps the rules in short; this is the full reference.

## Sign-in & sessions (`worker/src/services/auth.ts`, `routes/auth-session.ts`, `shared/auth/signin.ts`)

- **The session token never travels in a URL.** Every app makes a random `verifier`, keeps it (web:
  `sessionStorage` + a 15-min `localStorage` copy, `frontend/src/services/signIn.ts`; Lab:
  `Prefs.pendingAuthVerifier`; desktop: main-process memory) and sends only `challenge` =
  base64url(SHA-256(verifier)) (PKCE S256) to `/api/auth/login?challenge=` (carried in the OAuth state
  as `.x.<challenge>`). The callback stores a one-time code (`auth_codes`, migration 0129: only its
  SHA-256, the user, the challenge, the client; 60 s) and redirects with `?code=` (web) /
  `chineselearning-{lab,desktop}://auth?code=&nonce=`. `POST /api/auth/exchange { code, verifier }` →
  `{ session_token, expires_at }`; the row is DELETEd by the same statement that reads it (single use,
  a wrong verifier burns it; 400 `reason`: invalid_request | invalid_code | expired | nonce_mismatch).
  A link carrying someone else's code is worthless in your browser (login CSRF).
- **Two hosts** (Dec 2026, docs/ARCHITECTURE.md "Addresses", `worker/src/services/hosts.ts`): sign-in can
  start on either API host. Google's `redirect_uri` is `<that host>/api/auth/callback` when the host is in
  `API_ORIGINS` (else the workers.dev one); the authorised redirect URIs in Google Cloud Console are
  `https://chinese-learning-api.jeromeswannack.workers.dev/api/auth/callback` and
  `https://api.jeromelanguage.com/api/auth/callback` (plus `http://localhost:8787/api/auth/callback` for dev).
  The web page sends `return_to=<its origin>`; the callback sends the browser back there only if it is in
  `WEB_ORIGINS` (a Pages preview, or localhost for a local API), carried in the state as `.w.<base64url>`;
  otherwise the first of `WEB_ORIGINS` (`signInFallbackUrl`: a copy too old to send it can only be on the original
  pages.dev address, where its verifier is). Native apps ignore it.
- **`?session_token=` in the web app's URL is ignored** except on the Vite dev server (E2E /
  screenshots log in with it) and inside a desktop build from before the exchange (its preload lacks
  `signsInWithCode`). The new desktop app exchanges the code itself and writes the session into the
  page's `localStorage` (`desktop/src/main.ts` `handOverSession`).
- **`challenge` is required** (Nov 2026): `/api/auth/login` without one (a Lab / desktop build from before the
  exchange, a stale web bundle) redirects a NATIVE app back with `error=update_required`; a WEB browser gets
  `updateRequiredPage` (`services/auth.ts`) — a self-contained page on the API's origin ("This browser has an old
  copy of the app": Open the app, let it update and reload, then sign in; else clear the site's data). A stale web
  bundle doesn't know `error=update_required`, so redirecting it back showed an empty red box and a sign-in that
  looped (27 Nov 2026). The callback never hands out `session_token` any more. Only the Vite dev server still
  reads `?session_token=` (E2E).
- **Sliding 30-day sessions** (`worker/src/services/auth.ts` `renewSessionIfDue`): a session used with less than
  20 days left is renewed to 30 days from now (one guarded UPDATE, so at most once per ~10 days of use;
  `auth.session_renewed`). Only sessions made to last slide — the MCP server's 5-minute rows never do. An
  expired session still answers 401 and is deleted; the daily cron prunes the rest. Before (Oct 2026) a
  session died 30 days after sign-in however much it was used, and the Lab app silently got 401 on sync,
  analytics, feedback and transcription for days while offline study kept working.
- **The signed-out state** (`shared/auth/session.ts`, Lab `core/…/auth/SessionRules.kt`, parity-tested): a 401
  from OUR API to a request carrying the session (never Soniox; never logout / the code exchange) sets a
  persistent flag — web `services/signedOut.ts` (localStorage `signed-out-v1`, from `authEvents.onUnauthorized`),
  Lab `data/auth/SessionHealth.kt` (`Prefs.signedOutSince`, from ONE OkHttp interceptor on `Api.http`) — and a
  non-dismissable banner on every screen: "You're signed out — sign in again to sync, transcribe and use Claude.
  Your reviews are saved on this phone." + Sign in (web `components/auth/SignedOutBanner.tsx` at the top, a
  compact pill on full-screen routes; Lab `ui/kit/AccountDialogs.kt` `SignedOutBanner` in `ShellFrame`'s
  `topBanner`). Nothing local changes: the cached user, IndexedDB / Room, the audio cache and every outbox stay.
  A 2xx from a route that always needs the session (`provesSignedIn`: sync / profile) or a sign-in clears it.
  A transcription whose upload got 401 says "Signed out — sign in again" (web `TakeOutcome.kind: 'signed_out'`,
  Lab `TranscriptionUi.SignedOut`). Analytics `auth.signed_out_detected { platform, where }`.
- **Signing in again never wipes data** (Oct 2026: Settings → Account & backup → Sign out + sign in wiped a day of unsynced reviews
  and ~12,400 cached clips). Each app remembers whose data it holds (web localStorage `account-owner-v1`, Lab
  `Prefs.accountOwnerId` / `accountOwnerEmail`, kept by `clearAccount`); a fresh sign-in compares
  (`accountSwitchFor` / `SessionRules.accountSwitch`: by id, else e-mail): the same account (or none known)
  resumes with everything kept — pending events and the Outbox upload on the next (incremental) sync; a
  DIFFERENT account clears the previous one's data (web `clearAccountData`, Lab `Repository.clearForNewAccount`,
  audio included) — and when something hasn't uploaded it first asks "N reviews and M recordings haven't
  uploaded yet — sign back in as <email> to upload them first, or discard them" (web
  `components/auth/AccountGuards.tsx`, Lab `AccountSwitchDialog` from `MainActivity.completeSignIn`).
  **Settings → Account & backup → Sign out** with unsent work asks first (Sync first / Sign out anyway; `signOutWarning`); "anyway"
  deletes nothing (Lab: only the token goes). With everything uploaded the Lab clears the account's database but
  KEEPS the audio cache (files keyed by R2 key). The web's logout never touches IndexedDB — except the copies of chats kept for a
  fast open, which go with this browser's push subscription (docs/CHAT.md "Opening a chat fast"). A dev-server
  `?session_token=` (E2E) skips the account check. `auth.unsynced_warning { reason, choice }`.
- **Sign out revokes**: `POST /api/auth/logout` deletes the Bearer session (web `logout()` sends the
  header; Lab `Repository.signOut` → `Api.revokeSession`, ≤ 4 s, best effort). **Sign out of all
  devices** (Settings, web `components/settings/SignOutSection.tsx` + Lab `SettingsScreen`, in-page
  confirm): `POST /api/auth/logout-all` → `{ signed_out }`, every `auth_sessions` row of the account — and Claude's MCP
  connection: it writes `users.mcp_revoked_at` (migration 0147), and the MCP worker refuses + revokes every OAuth
  grant made before it (`grantStatus` in `mcp-server/src/oauth/users.ts`; grants carry `props.grantedAt`). The
  account's push subscriptions and device tokens go too (`push_subscriptions`, `device_push_tokens`); a device registers again when
  it signs in. The same holds per app: `logout-all` with a Spanish-app session stamps the es row, which disconnects the Spanish
  connector (`/es/mcp`, docs/MCP.md "Two connectors") and only it (the es app has no button for it yet).
- E2E: `POST /api/test/auth-code { email, challenge, client?, app? }` mints a code without Google (Lab
  `AuthContractTest`, hand-run checks).
- **One account per (e-mail, app)** (Dec 2026, docs/SPANISH_APP.md "Accounts"): `users.app` 'zh' (this app:
  web, Lab, MCP — every older row) | 'es' (the Spanish app). The Spanish app signs in with the same code
  exchange plus `client=es&app=es` (state segment `.a.es`, redirect `chineselearning-es://auth`); every lookup
  (`findExistingUser` by google id / e-mail, `resolveSignup`, access requests, the MCP's own sign-in) is scoped
  to the sign-in's app, so a zh sign-in always finds the same zh account and never the es one. An es row keeps
  `users.email` NULL and its address in `users.app_email` (migration 0172 explains why). An es session may use
  only the Spanish app's route allowlist (`services/es/app-guard.ts`, 403 `wrong_app` elsewhere); `/api/es/*`
  refuses a zh session.
- **Sign in with an e-mail code** — the other way in (Google is blocked in mainland China); below.
- **Content-Security-Policy** (`frontend/public/_headers`, Pages): ENFORCED (Nov 2026) — the full policy (every
  origin the app uses is listed there) + `frame-ancestors 'none'`, `X-Frame-Options: DENY`, nosniff, Referrer-Policy,
  Permissions-Policy (camera / mic / display-capture for the app only). Violations are still reported to
  `POST /api/csp-report` (`routes/csp-report.ts`: one `"type":"csp"` log line per violation — directive + blocked
  origin + page path only). **A new external origin (API, socket, image / media host, script) must be added to that
  header or the browser blocks it.** Verified with zero violations on a production build (sign-in, study, Anki export /
  sql.js, pdf.js materials, progress worker, chat ChatHub socket, call room socket + camera, settings, the feedback
  screenshot via html2canvas).

- **Security log** (docs/ANALYTICS.md "Security log & weekly report"): the callback records `signin.success` /
  `signin.refused` / `oauth.state_mismatch` / `oauth.error`, the exchange `auth.exchange_refused`,
  every 401 / 403 / 429 / unknown route is counted by the security middleware, and a weekly report goes to the admin.
  New sign-in paths (e-mail codes) call `recordSecurityEvent` with the `email_code.*` kinds.

## Sign in with an e-mail code (`services/email-login/`, `routes/auth-email.ts`, `shared/auth/emailSignIn.ts`)

Google sign-in is blocked in mainland China, so an account can also sign in with a 6-digit code e-mailed to its
address. It is behind exactly the same invite-only gate and ends in exactly the same one-time code + PKCE exchange,
so sessions, sliding renewal, the signed-out state and "signing in again never wipes data / a different account
clears" behave as they do for Google.

**Flow.** The app makes a `verifier` (kept: web `sessionStorage` + the 15-min `localStorage` copy, as for Google;
Lab: in memory for the flow) and sends only its `challenge`:
1. `POST /api/auth/email/start { email, challenge, invite?, app? }` → **always** `200 { ok: true, message }` with the
   same sentence ("If this address can sign in, we've sent a code…"), or `429` when a limit is hit, or `400
   invalid_request` for a malformed address / challenge / an `app` other than zh / es. The response is sent BEFORE admission is
   decided: the decision and the e-mail run in `waitUntil` (awaited only under `E2E_TEST_MODE`), so neither the body,
   the status nor the timing says whether the address has an account.
2. Admission (`emailAdmission`): an existing account with that address (`findUserByEmail`, case-insensitive, exact
   case preferred) — else `resolveSignup` exactly as for Google: the `/join` invite TOKEN carried as `invite`, an
   e-mail-bound invite, a permitted pending invitation, `ADMIN_EMAIL`. The address counts as verified *for itself
   only*: whoever completes the flow reads that mailbox. **Never admitted**: the built-in system accounts
   (`PROTECTED_USER_IDS`: the Claude tutor `claude-ai` — `claude@system.local`, a mailbox nobody reads — and
   `default`), refused at start AND verify (`mayUseEmailCode`), and any address on a reserved TLD (`.local .test
   .invalid .example .localhost`, refused as input). Not admitted → nothing is sent; an `access_requests` row is
   noted (one per (address, app); a NEW row is tagged `email_unverified = 1` — typed, never proven; new rows capped at
   50 a day, the admin's ntfy ping at most once a day for them; a repeat only bumps `attempts` and never turns an
   approved request back to pending).
3. Admitted → a code from the CSPRNG (`crypto.getRandomValues`, rejection-sampled: no modulo bias), stored ONLY as
   `HMAC-SHA256(key derived from SESSION_SECRET, salt ‖ address ‖ app ‖ challenge ‖ code)` with a random salt, in
   `email_login_codes` — ONE row per (address, app): a new start replaces it, so the previous code dies. Expires in
   10 minutes. The e-mail (`services/email-login/mail.ts`, SendGrid sender as the other e-mails, `kind:
   'login_code'`): English + Chinese, the code big, "expires in 10 minutes", "didn't ask? ignore it", "we will never
   ask you for this code", **no links**.
4. `POST /api/auth/email/verify { email, code, challenge, app?, client? }`: one try is taken atomically (`UPDATE …
   SET attempts = attempts + 1 WHERE attempts < 5 AND not expired RETURNING`) BEFORE the constant-time compare; the
   5th wrong try deletes the code; a right one is claimed by the `DELETE … RETURNING` that removes it (single use —
   of two racing correct verifies one wins). A different challenge is a wrong try (the code works only in the app
   that asked for it). Then the account: an existing one is stamped (`last_login_at`; `is_admin` for ADMIN_EMAIL)
   and — from a `/join` link — sent back to `/join/<token>` (`path`), never connected by the link alone; a new one is
   re-decided by `resolveSignup` (an invite revoked meanwhile → `403 invite_only`), its invite use taken by
   `claimInviteUse` BEFORE `createEmailUser` (no `google_id`), redeemed, the access request marked approved. The same
   follow-ups as the Google callback run (pending invitations, the Claude relationship, ntfy for a new user).
   → `200 { code, path }`: a one-time code (`createAuthCode`, 60 s) bound to the challenge. 400 `invalid_code` is the
   same answer for a wrong code, an expired / used / dead code and an address that never got one.
5. The web lands on `path?code=` (only `/join/…` or `/`), exactly where Google's redirect lands, so the same
   `completeSignInFromUrl` trades it at `POST /api/auth/exchange { code, verifier }`; the Lab app calls
   `AuthExchange.exchange` itself. **The session token never travels in a URL.**

A later Google sign-in with the same, Google-verified address links that account (`findExistingUser` matches the
verified e-mail, as for any account made before Google sign-in). A code proves only its own address, so it can only
reach the row that carries that address — never a Google account with a different one.

**Limits** (`EMAIL_LOGIN_LIMITS`, D1 `auth_rate_limits`, fixed windows; all fail closed → 503):

| What | Limit | Counted |
|---|---|---|
| Starts per address | 3 / 15 min, 10 / day | every start, admitted or not (a 429 says nothing about the address) |
| Starts per IP (`CF-Connecting-IP`; IPv6 by its /64) | 10 / hour (+ the cost guard's `email` group: 5 / minute, same key) | every start |
| Verifies per IP (IPv6 by its /64) | 30 / hour | every verify |
| Verifies per address | 10 / day, then 429 until the next UTC day | every verify — right, wrong or no code alike — reserved by one atomic counter BEFORE the code is read, so parallel guesses can't race past it |
| Codes e-mailed to existing accounts (+ ADMIN_EMAIL) | 1000 / day | their own bucket: sign-ups can't use it up |
| Codes e-mailed for NEW accounts (invite link / e-mail-bound invite / pending invitation) | 100 / day | sends only; over it nothing is sent, the answer is unchanged |
| Codes e-mailed through one `/join` link | 20 / day per link | an unbound link admits ANY address, so a forwarded link is capped on its own |
| New access requests from typed addresses | 50 / day; admin ping 1 / day | — |

Per-IP keys are `ipRateKey` (`services/email-login/ip.ts`): IPv4 as is, IPv6 by its /64 (a host usually has a whole
/64 to rotate through). Locally (wrangler dev, E2E) there is no `CF-Connecting-IP`: the per-IP limits don't apply
there; Cloudflare always sets the header in production and overwrites a client's. An optional outer layer: a
Cloudflare WAF rate-limiting rule on `POST /api/auth/email/*` (e.g. 20 requests / minute per IP) stops floods
before they reach the worker; the worker's limits do not depend on it. 429s carry `Retry-After` and the calm "Too many tries for
now. Please wait a few minutes and try again."

**Threat model.**
- *Account enumeration*: the start answer (body, status, `Cache-Control`, timing) is identical for every address;
  per-address limits count every start; verify answers `invalid_code` alike whether or not a code exists, and the
  per-address failure cap counts both. Only someone who reads the mailbox learns that it can sign in.
- *Brute force*: 10⁶ codes, 5 tries each, ≤ 10 verifies per address a day — reserved atomically before the code is
  read, so parallel requests can't exceed it (+ 30 verifies per IP /64 an hour) → at most ~1 in 100,000 a day, while
  the owner receives every code an attacker asks for. System accounts (no person reads their mailbox) never get a
  code. Codes are HMACed with a
  server secret and a salt: a leaked table alone can't be reversed offline.
- *E-mail bombing / cost*: 3 per 15 minutes and 10 a day per address, 10 starts an hour per IP, 5 a minute per IP
  (cost guard). Nothing is sent to an address no invite admits — but an UNBOUND `/join` link admits any address,
  so a forwarded link could mail strangers: each link is capped at 20 codes a day, all new-account codes at 100 a
  day, and existing accounts have their own 1000-a-day bucket, so neither can block the mainland-China users who
  have no Google to fall back on.
- *Pre-hijack*: a Google sign-in stores only an address Google VERIFIED (`createUser`, Dec 2026); before, an
  unverified Google address admitted by an unbound link landed in `users.email`, and its real owner signing in with a
  code would have reached that account. Rows created before cannot be told apart from stored columns (an unverified
  address could only be stored through an unbound invite link with a Google account whose address Google had not
  verified); a SELECT-only audit is in the PR.
- *Code reuse / replay*: single use (deleted by the claiming statement), 10-minute expiry, a new start kills the
  old code, bound to the app's challenge; the one-time exchange code needs the verifier too (login CSRF stays
  impossible, as for Google).
- *Phishing* ("tell me the code you just got"): the e-mail says we never ask for it and carries no links; the code
  only works with the challenge of the app that asked, but a person who reads a code aloud to an attacker who
  started the sign-in still lets them in — the same limit every e-mail-code sign-in has.
- *Denial of service against one person*: anyone can use up an address's starts (3 / 15 min) or its 10 failed tries
  a day, or replace its live code by starting again. Accepted: it locks e-mail sign-in for that address for at most a
  day, never the account, its sessions or Google sign-in — and it is the price of not revealing which addresses exist.
- *Logging*: never the address, the code, the challenge or the invite token (security events carry enums only).

**Security events** (docs/ANALYTICS.md "Security log & weekly report"): `email_code.sent`, `.verify_failed`
(`pathClass` = wrong_code | no_live_code | raced | system_account), `.locked`, `.rate_limited` (`pathClass` = which
limit / bucket), `.unknown_email` (`pathClass` = invite_only | email_mismatch | system_account) — each through
`recordSecurityEvent(env, ctx, { kind, request, email, app, pathClass, status, detail })` (`services/security/log.ts`)
with the request (IP / country / user agent) and the address as the subject, so "wrong codes for one e-mail" and
"one IP, many accounts" work.

**Accounts per app** (docs/SPANISH_APP.md "Accounts"): both endpoints take `app` (`'zh'` default | `'es'`); it is part of
the code's key and HMAC, and every lookup is scoped to it — `findUserByEmail` (zh: `users.email`, case-insensitive;
es: `users.app_email`), `resolveSignup(…, { app })` (an es account is admitted only by an es invite or ADMIN_EMAIL; a
zh /join link never makes an es account), `recordAccessRequest` / `markAccessRequestApprovedByEmail`, and
`createEmailUser` (an es row: `email` NULL, the address in `app_email`, the Spanish app's languages). An es verify must
come from the Spanish app's client (`client: 'es'`) and only it may ask for an es account. The Chinese app's
follow-ups (pending invitations, the Claude tutor, `/join` landing) run for zh accounts only.

**Apps.** Web: `components/auth/EmailSignIn.tsx` on the sign-in page ("Sign in with e-mail", open by default when
this browser last signed in that way — `signin-method-v1`), on `/join/<token>` ("Continue with e-mail", with the
invite) and in `EmailSignInSheet` — the signed-out banner's Sign in and "Sign back in" open it instead of Google
for someone who last signed in with a code. Six digits submit by themselves; "Send a new code" after 60 s (same
challenge); "Use a different e-mail". Lab: `ui/home/EmailSignInPanel.kt` (`EmailSignInController`) on the sign-in
screen and `EmailSignInDialog` from the banner (`Prefs.lastSignInMethod`), `data/EmailSignIn.kt` for the calls,
`MainActivity.onEmailReady` → `AuthExchange.exchange` → `completeSignIn`. On a Firebase Test Lab device (Google Play's pre-launch robot, `firebase.test.lab` system setting) the Lab app sends no
sign-in request at all — e-mail or Google (`data/TestLabDevice.kt`, android-lab/PLAY.md). Analytics `auth.email_code { step:
start | verify, outcome }`.

**E2E**: `E2E_TEST_MODE` is checked first — nothing is e-mailed; the code is kept in the isolate
(`services/email-login/outbox.ts`) and `POST /api/test/email-code { email }` → `{ code }` hands it to a spec
(`e2e/tests/email-sign-in.spec.ts`). Worker tests: `routes/__tests__/auth-email.test.ts`.

## Invite-only sign-up

**A Google sign-in for an email with no `users` row creates a user only if an invite admits it.**
The gate lives in the `/api/auth/callback` handler (`worker/src/index.ts`) and
`worker/src/services/signup.ts`:

1. `findExistingUser` — existing users OF THE SIGN-IN'S APP (by google_id, then email — the email match only
   when Google says `verified_email`) always get in; nothing changes for them. (The callback's decision is
   `signInGoogleUser`, `services/google-sign-in.ts`.) An unverified address never matches an
   email-bound invite, a pending invitation or `ADMIN_EMAIL` either (`resolveSignup`'s `emailVerified`).
2. Otherwise `resolveSignup(db, googleUser, { inviteToken, adminEmail })` tries, in order:
   the invite token carried in the OAuth `state` (from `/join/<token>` → `/api/auth/login?invite=`),
   a still-valid `invites` row bound to the Google email, a `pending_invitations` row whose
   inviter has `can_invite`/is admin (the pre-existing email-invite path), and finally
   **`ADMIN_EMAIL`, which is permanently invited so the admin can never lock themselves out.**
3. No match → **no user is created**; the attempt is upserted into `access_requests` (one ntfy
   ping via `NTFY_TOPIC` the first time) and the browser lands on `/?signup=invite_only`.
   A valid link whose invite is bound to a *different* email → `/?signup=email_mismatch&inviter=…`.
   For the Spanish app (`app = 'es'`) only an `invites` row with `app = 'es'` (token or e-mail bound) or
   ADMIN_EMAIL admits; pending invitations are the Chinese app's only (docs/SPANISH_APP.md "Invites").
4. A match → `createUser`, then `redeemInvite` (idempotent, awaited before the redirect so the
   first screen already has the deck): records the redemption, creates the relationship in
   `active` status with the inviter in `inviter_role`, and copies `share_deck_ids` via the
   existing `shareDeck`. An *existing* user who signs in from a `/join` link is NOT redeemed by the
   callback: they land on `/join/<token>` and press "Accept as <name>" (a tutor connects current
   students the same way, with that one tap).

**Likely bots** (Dec 2026, `shared/security/accessRequestSpam.ts`): since late Nov 2026 uninvited Google sign-ins arrive
from freshly made accounts of one generated shape — `<first name><last name>.<5 digits>@gmail.com`, a plausible full
name, one attempt each (Google verifies these addresses, so "unverified" is not the tell). `accessRequestSpamReason`
marks that shape `generated_address`. Such a request is still stored and listed — never deleted, approved or dismissed
automatically — but: no ntfy ping (the callback skips it), `GET /api/admin/access-requests` returns it with
`suspected_spam`, the admin page lists it apart under a folded "🤖 Likely bots (N)", and the weekly report counts it
on its own line (`access_requests_likely_bots`) instead of listing or flagging it. The rule is deliberately narrow; a
real person caught by it is one tap away from "Approve" like anyone else.

**Who may invite** is `users.can_invite` (admin page toggle; admins always may). It gates
`POST /api/invites` and the email path of `POST /api/relationships` when the target has no
account; connecting with an existing user stays open to everyone. Invite tokens are 32 random
bytes base64url — treat them as bearer secrets (don't log them). **A use is taken atomically**
(`claimInviteUse`: `UPDATE … WHERE use_count < max_uses AND revoked_at IS NULL AND not expired RETURNING`) BEFORE the
account is created, so two people can't both get in on the last use. **An EXISTING account is never connected by the
link alone** (Nov 2026): signing in from `/join/<token>` lands back on `/join/<token>`, where "Accept as <name>" is an
explicit `POST /api/invites/:id/redeem`. `E2E_TEST_MODE`'s
`/api/test/auth` still creates users directly.

### Invites & access requests (invite-only sign-up; `worker/src/routes/invites.ts`)
- `GET /api/invites/:id/public` - **No auth.** What the `/join/:token` page shows: inviter name/avatar, `valid`, `status`, `email_bound` (never the email itself)
- `GET /api/invites` - Invites I created (`?all=1` for admins: everyone's), each with `url`, `status`, `redemptions`
- `POST /api/invites` - Create one (needs `can_invite` or admin): `{ email?, inviter_role?: 'tutor'|'student'|null, share_deck_ids?, max_uses?, expires_in_days?, note? }` → invite with `url`
- `DELETE /api/invites/:id` - Revoke (owner or admin)
- `POST /api/invites/:id/redeem` - A signed-in user accepting someone's link (relationship + decks, no new account)
- `GET /api/admin/access-requests` - Pending uninvited sign-in attempts (`?status=all|approved|dismissed`); each row has `suspected_spam` (`generated_address` | null, "Likely bots" above)
- `POST /api/admin/access-requests/:id/approve` - Creates an email-bound invite from the admin; the person just signs in again
- `POST /api/admin/access-requests/:id/dismiss`
- `PUT /api/admin/users/:id/can-invite` - `{ can_invite: boolean }`
- `GET /api/auth/login?invite=<token>` - Starts Google sign-in with the invite riding in the OAuth `state`

Invite rows also carry `welcome_message` (optional; `POST /api/invites` accepts it, and on the
first redemption `deliverWelcomeMessage` in `services/signup.ts` posts it as the inviter's first chat
message in the relationship's conversation + an unread notification) and `opened_at` (set by the
first `GET /invites/:id/public`, i.e. the /join page loading — the tutor's list shows
"Link opened · not signed in yet"). Migration 0065.

### Admin in the Lab app (`android-lab/…/ui/admin/`)

Everything on the web's `/admin` is native in the Lab app (Dec 2026), on the SAME endpoints: More → **Admin**
(shown only when `/api/auth/me` says `is_admin`; the server still answers 403 to anyone else on every route) opens
a hub — the totals, then sub-screens: **Access requests** (Approve / Dismiss with a confirmation; likely bots in a
folded "🤖 Likely bots (N)"; the Spanish-app and "Typed e-mail · unverified" tags), **Feature requests** waiting for
approval (Approve / Decline), **All users** (find by e-mail or name, the can-invite switch — admins fixed on —, Manage ·
inspect → the account screen: role, device & sync, links, decks, reports, and Delete account → a pinned sheet with
the server's preview and the typed-e-mail confirmation; admins can't be deleted, blockers stop it), **All invites**
(status, maker, target; QR / copy / revoke), **Audio providers** (`/admin/audio`, docs/AUDIO.md), **Storage** (check,
the dry run per prefix, then "Delete N unused files…" with a confirmation that repeats it) and **Sync & debug**
(this phone's last 50 syncs — `Repository.runLog`, file `sync-runs.json` — and "Recompute all card states", a replay
of every card from its events). Admin needs the network: offline every screen says so and changes nothing. The
rules the screens share with the web (request split, approve message, typed-e-mail check, storage confirmation, invite
status / target lines, sync summary) are `core/…/admin/AdminRules.kt` (`AdminRulesTest`); analytics `admin.*`.
Web-only: "Clear Cache & Reload" (a browser's service worker; the Lab app updates by APK).

### Student onboarding & home (`worker/src/routes/onboarding.ts`)
- `GET /api/me/onboarding` - What a new invitee's first-open screen needs: `invited`, `inviter`
  (name/picture), `inviter_role`, `relationship_id`, `welcome_message` + `welcome_conversation_id`,
  `decks` copied by the invite (id/name/note_count), `has_reviewed`/`review_count`. The client
  (`components/onboarding/useOnboarding.ts`) caches it in localStorage and shows `FirstOpenScreen`
  while the user came in via a tutor invite and has zero reviews (server and local); after the
  first review the normal home renders. `FirstCardExplainer` (rendered once by StudyPage) shows a
  three-line explainer over the first card when there are no review events yet.
- `POST /api/decks/starter` - Idempotent: creates the caller's built-in **"Starter Chinese"** deck
  (`services/starter-deck.ts`, 15 words with tone-marked pinyin + one example sentence each, word and
  sentence TTS generated after the response) or returns the existing one by name. The invite sheet
  preselects it and requires at least one deck when inviting a student.
- The student home (`pages/HomePage.tsx`, `components/home/`) is one **Study today's cards** button
  with a plain subtitle ("24 cards due · about 8 min", ~20 s/card; four-colour breakdown behind ⓘ),
  the "🗒 N new notes from <tutor>" row, ONE compact **From <tutor>** homework card
  (`HomeworkHomeCard.tsx`: a slim row per active item — title, "5 / 12", due label — from the shared
  `homeHomework`, `shared/homework/home.ts`; a tap opens the pass / the deck; an unread tutor message is
  one small line), a slim one-line top-5 deck list linking to `/decks`, and one
  **+ Add a deck** link (modal with "Generate with Claude" inside). It never says "Flashcards done"
  until a full sync has completed once (`hooks/useSyncStatus.ts`).
