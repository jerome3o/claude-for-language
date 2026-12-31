# Usage analytics

What people actually do in the apps — for the two of us (Jerome and Minghui) and Claude, so that
Claude can answer "Minghui hasn't used the homework drafts yet" or "she still opens the old search
page" from data instead of guesses. With two-ish users we log a lot; turn it down later with the
level switch below.

```
web app  ─ services/analytics.ts ─┐                         ┌─ usage_summary / feature_adoption /
Lab app  ─ data/analytics/ ───────┼─ POST /api/me/usage-events ── D1 usage_events ─┤  user_timeline / event_counts /
worker   ─ trackServer() ─────────┘   (privacy filter again)                      └─ recent_errors / ai_usage (MCP, admin)
worker   ─ request-log.ts ──────── Workers Observability (one JSON line per request)
```

## The privacy rule

**Ids, enums, counts, durations and booleans only.** Never message text, card content (hanzi,
pinyin, English, sentences), typed answers, recordings, transcripts, names, titles, search
queries, URLs, tokens or e-mail addresses.

It is enforced in code, not by convention — `shared/analytics/privacy.ts` (Kotlin port
`AnalyticsPrivacy.kt`, parity-tested), applied on the device before an event is queued **and** on
the server before it is stored:

1. each event lists the only prop keys it may carry (the catalogue); anything else is dropped;
2. `FORBIDDEN_PROP_KEYS` (`text`, `content`, `body`, `message`, `answer`, `hanzi`, `email`, `token`,
   `url`, `query`, …) can never be a prop — a test checks the catalogue against it;
3. string values must be a short id / enum token (`[A-Za-z0-9_.:/-]`, ≤ 64 chars): no spaces,
   no Chinese, no `@`, so a sentence, a name or an address cannot pass even under an allowed key.

Screens are recorded as route patterns: `screenName('/connections/3f1c…/chat/9a8b…')` →
`/connections/:id/chat/:id`. Tests that try to log a message body and assert it is dropped:
`shared/analytics/analytics.test.ts`, `frontend/src/services/analytics.test.ts`,
`worker/src/routes/__tests__/analytics.test.ts`, the Lab `AnalyticsParityTest` / app tests.

## What is recorded

Every event carries: `id` (client-made, the dedupe key), `ts`, `event`, `screen` (the route
pattern it happened on), `props`, `session_id` (a new session after 30 min away — `app.open`),
`platform` (`web` | `pwa` | `android-hybrid` | `lab` | `es-android` (the Spanish app) | `server`) and `app_version` (web: build
time; Lab: `0.N (versionCode)`).

- **Screen views** — `app.screen_view` for the screen being LEFT with `duration_ms` (time on it),
  recorded once from the router (web `AnalyticsListener` in `App.tsx`; Lab: the nav controller
  listener), also when the app goes to the background. "Time in app" = the sum of these.
- **Feature events** — the catalogue below.
- **Server events** — `trackServer()` (`worker/src/services/analytics/server-events.ts`): content
  created, homework assigned, push and e-mail sent, and **every model call** (`server.ai_call`:
  provider, model, input / output / cache-read tokens, estimated USD cost, the route or queue that
  made it). AI calls are captured without touching the call sites: `installAiUsageCapture()` wraps
  `fetch` once and reads `usage` from a clone of each Anthropic / Gemini JSON response
  (`ai-usage.ts`, `MODEL_PRICES` — list prices, an estimate). **Gemini image models**
  (`gemini-2.5-flash-image`, `gemini-3.1-flash-image`, `gemini-3-pro-image`) price their IMAGE
  output tokens (`candidatesTokensDetails[].modality = IMAGE`) at the image rate
  (`GEMINI_IMAGE_OUTPUT_PRICES`: $30 / $60 / $120 per M ≈ $0.039 / $0.067 / $0.134 a picture) and
  the rest at their text rate; without the breakdown every candidate token counts as image. Until
  Oct 2026 pictures were priced at the text rate and the AI dashboard under-reported spend by
  ~25–30 %. The user and route come from an
  AsyncLocalStorage scope (`scope.ts`, compatibility flag `nodejs_als`) set for every request,
  queue batch and cron run.
- **Request logs** — `request-log.ts` writes one JSON line per request to Workers Observability:
  `{ type: "request", method, route: "/api/decks/:id", status, duration_ms, user_id, error? }`
  (route pattern, never the raw path). Query them in the Cloudflare dashboard (Workers →
  Observability, `type = request`), or with the Cloudflare observability MCP.

## Workers Logs (what is sampled)

`wrangler.toml`: `[observability] head_sampling_rate = 1` (every invocation's console lines are
kept) and `[observability.logs] invocation_logs = false` — the automatic per-invocation event
(`$cloudflare.$metadata.type = "cf-worker-event"`) is **not** written. That event was most of the
volume: one per TTS limiter Durable Object RPC (each `acquire` / `report`), per queue batch, per
cron run — ~22k an hour on 16 Oct 2026, ~28M events a month against 20M included. What is kept:
the request line above (every HTTP request), `ai_call` lines, warnings / errors (a route's
exception through Hono's error handler + the request line's `error`), the TTS limiter's one line a
minute, and one `tts_queue` line per queue batch that made / failed something (it used to be one
line per refused clip). `wrangler tail` still shows everything live.

## Cost guard (per-user limits on costly endpoints)

`worker/src/middleware/cost-guard.ts`, mounted after sign-in on `/api/*` (security review M4).
1. **Rate limits per user**, Workers rate-limit bindings in `wrangler.toml` keyed `<group>:<user id>`
   (in-memory windows with the same numbers when a binding is absent):
   `ai` 60 a minute (`AI_RATE_LIMITER`: `/api/ai/*`, `/api/sentence/*`, sentence explains, `/api/coach/*`,
   `/api/transcribe*`, `/api/notes/:id/ask`, `/api/lessons/answer-check*`, `/api/lessons/sentence-feedback`,
   `POST /api/idioms`); `tts` 600 a minute (`TTS_RATE_LIMITER`: `/api/practice/tts` — mostly R2 hits,
   real TTS calls are paced by the TTS limiter); `jobs` 10 a minute (`JOB_RATE_LIMITER`) and 30 an
   hour (D1 `rate_limit_counters`, migration 0128 — the bindings only count 10 / 60 s windows): POSTs
   that start background generation (audio lessons + companion / retry, readers/generate + retry,
   picture hunts + upload / retry / 🌍 `game` (Name It), quests + retry, podcast episodes + retry / lesson, 📺 Watch videos + retry, session notes +
   retry, `/api/calls/:id/homework`, lesson notes / drafts / draft messages). Reads never count.
2. **Daily AI cost cap**: `AI_DAILY_COST_CAP_USD` (`[vars]`, default `10`; `off` = none) against the
   user's `server.ai_call` `cost_usd` since UTC midnight (cached a minute per isolate), on the `ai`
   and `jobs` groups; admins (`is_admin` or `ADMIN_EMAIL`) exempt. Background jobs' calls carry no
   user and opted-out users' calls aren't recorded, so the cap only sees request-time spend.
Over a limit → **429** `{ error, code: 'rate_limited' | 'daily_ai_limit', retry_after }` + `Retry-After`;
the `error` is shown as is by both apps ("You're asking Claude very quickly — please wait a minute
and try again." / "You've reached today's AI limit ($10 a day). It resets at midnight UTC — studying
and everything else still work."). Every refusal logs `{ type: "cost_guard", reason, group, user_id }`.
Skipped in `E2E_TEST_MODE`.
- **`email`** — `POST /api/auth/email/start` (each start may send a sign-in code e-mail). Public (before sign-in), so it is keyed by the caller's IP, 5 a minute, enforced by the route itself (`emailCostGuard`); the real limits — per address, per IP an hour, a global daily cap on e-mails sent — live in D1 (`EMAIL_LOGIN_LIMITS`, docs/AUTH.md "Sign in with an e-mail code").

## Security log & weekly report

Jerome's ask: "who's trying to probe it, what might be going wrong from a security perspective" — a separate,
**admin-only** store, NOT the analytics catalogue (which must never carry e-mails or IPs).

**The table** `security_events` (migration 0173; rows, kinds and SQL in `shared/security/log.ts`): one row per
(UTC day, `kind`, IP, `path_class`, subject = e-mail or user id) with a running `count`, `occurred_at` / `last_at`,
`country` / `asn` / `as_org` (`request.cf`), the user agent (≤ 160 chars), method, the latest path (no query string;
long ids / tokens / e-mails in it become `:id` / `:email`), status, user id, e-mail, `app` (`zh`, `es` for `/api/es/*`,
`mcp`) and a small `detail` JSON (primitives only; keys like `code`, `token`, `verifier`, `session`, `cookie` are dropped).
**Never** codes, tokens, cookies or request bodies.
- **Flood-proof** (`SecurityLogWriter`, one per isolate in the worker and in the MCP server): rows are aggregates (a
  scanner's 10,000 hits = one row). Every kind except `signin.*` / `email_code.*` (immediate) is coalesced, signed in or
  not: an aggregate is written at most once every 10 s per isolate, the held-back hits riding on a later write — the next
  hit of that aggregate, or the sweep (≤ once a second, on any call) that flushes every aggregate whose window passed — so
  an anonymous request loop is never one D1 write per request, and counts are **approximate** (hits held in an isolate that
  dies are lost; the report says so). An anonymous IP adds at most 20 path classes per kind per day per isolate (then
  `(many)`), and a CSP report POST records at most one row, so crafted values can't flood the table. A day holds at most
  5,000 rows, counted by the day's `log.rows` counter row (no `COUNT(*)` per insert); an isolate remembers a full day, and
  past the cap hits only bump that day's `log.overflow` row (path_class = the kind that overflowed). Writes go to
  `waitUntil` and never throw.
- **Retention**: 90 days — `pruneSecurityEvents` runs once a day, on the 03:17 UTC cron (the part of `scheduled()` the
  hourly and the 23:00 / 00:00 audio crons return before). IPs and e-mails live only here and only that long. Deleting an
  account deletes its rows (by user id and by its e-mail).

**Kinds** (`SECURITY_KINDS`) and who writes them:

| Kind | path_class | Written by |
|---|---|---|
| `http.request` / `http.5xx` | status class / `METHOD route` | the middleware (`services/security/middleware.ts`, `app.use('*')`), every request — the health counters (ip `''`). A 5xx from a handler that THREW carries `detail.error`: the error's name + message with quoted text, numbers, ids, e-mails, URLs and non-ASCII taken out (`serverErrorClass`), so `security_events kind=http.5xx` says why a route failed |
| `probe.not_found` | scanner family: `wordpress`, `dotenv`, `vcs`, `cloud_creds`, `phpmyadmin`, `php`, `admin_panel`, `java_actuator`, `cgi`, `backup`, `debug`, `traversal`, `api_unknown`, `other` | the middleware: a route nothing serves (the SPA catch-all counts) — `/`, `/favicon.ico`, `/robots.txt`, `/.well-known/*` are ignored |
| `auth.no_session` / `auth.invalid_session` | route | the middleware: a 401 without / with a Bearer token (`/api/auth/me` without one is normal and skipped) |
| `access.forbidden` / `admin.denied` | route | the middleware: a 403; a 401 / 403 on `/api/admin/*` (with the user + e-mail) |
| `rate.limited` | route | the middleware: any other 429 |
| `token.invalid` | route | the middleware: 401 / 403 from a signed-link / feed / media route, 404 from a podcast feed token |
| `invite.invalid` | `invalid` / `unusable` / `email_mismatch` | the middleware (`/api/invites/:id/public` 404, `/redeem` 404 / 410 / 403) |
| `cost_guard.trip` | `reason:group` | `middleware/cost-guard.ts` (each 429) |
| `csp.violation` | `directive blocked-origin`, plus ` via <bundle>` for a keyword block (eval / inline) from one of the app's own `/assets/` scripts — e.g. `script-src eval via eruda` is the opt-in debug console (?debug=1), which probes `new Function` and catches the refusal | `routes/csp-report.ts` |
| `signin.success` / `signin.refused` | `google:web` / `google:lab` / `google:desktop`; `invite_only` / `email_mismatch` | the Google callback (`index.ts`, around `signInGoogleUser`; `app` = zh / es) — a refusal is an access request (or an invite whose last use was just taken) |
| `oauth.state_mismatch` / `oauth.error` | `mismatch` / `no_cookie`; `oauth_error` / `missing_params` / `wrong_app` / `auth_failed` | the Google callback |
| `auth.exchange_refused` | `invalid_request` / `invalid_code` / `expired` / `nonce_mismatch` | `POST /api/auth/exchange` (PKCE) |
| `mcp_oauth.failed` | `refused` / `state_invalid` / `bad_request` / `google_failed` | the MCP server's OAuth pages (`mcp-server/src/oauth/security.ts`, same table) |
| `email_code.sent` / `.verify_failed` / `.locked` / `.rate_limited` / `.unknown_email` | free (a reason) | the e-mail-code sign-in (docs/AUTH.md) |
| `log.overflow` | the kind that overflowed | the writer |

A handler that records something more specific calls `recordFromContext(c, …)`, which marks the request so the
middleware adds nothing for its status.

**Recording from new code** — the stable API (`worker/src/services/security/log.ts`):
```ts
recordSecurityEvent(env, ctx, { kind: 'email_code.verify_failed', request: c.req.raw, email, pathClass: 'wrong_code', status: 400, detail: { attempts } });
// in a Hono handler, the same with env / ctx / request / the signed-in user taken from c:
recordFromContext(c, { kind: 'email_code.locked', email });
```
A new kind = one line in `SECURITY_KINDS` (+ `PROBE_KINDS` if it is probing) and, if it deserves it, a rule in
`computeFlags`. It is coalesced unless it starts with `signin.` / `email_code.` (`isImmediateKind`).

**The weekly report** (`worker/src/services/security/report.ts`; deterministic, no model): no cron trigger of its own
(the Free plan caps cron triggers per account) — the existing hourly cron's run on Monday at 07:37 UTC
(`securityReportDue`) e-mails the 7 full UTC days before to `ADMIN_EMAIL` through SendGrid (`kind: security_report`;
skipped in `E2E_TEST_MODE` or without `SENDGRID_API_KEY`), text + HTML, then the hourly jobs carry on. Every e-mail
we send has SendGrid's click tracking OFF (`services/email.ts` `tracking_settings`): otherwise the report's plain
hosts ("font-src https://…") and every app / invite link become SendGrid redirect links. Once a week:
the app_keys row `security_report_sent:<last day>` is claimed before sending (a failed send gives it back), so a retried
or duplicate hour never sends twice. Every number is compared with the same window before; the counts are approximate.

**Data** (`report.ts`, `buildSecurityReport`): the flags (`computeFlags`) and the sections below, plus `trends` — the
"Key numbers" (`KEY_METRICS`: active people, requests, 5xx, 401s, failed jobs, crashes, AI cost, sign-ins, failed
sign-ins (`FAILED_SIGNIN_KINDS`), access requests (likely bots and robot-typed requests aside), CSP reports (known
harmless hosts aside), scanner hits), each with this window's and last window's total and a value per day of both;
known traffic (below) is left out of all of them. The per-day values come from ONE
grouped query per source over both windows (security log, `usage_events`, `crash_reports`, `access_requests`, each job
table — fewer queries than before), and the old totals are derived from them. A new key number = a line in
`KEY_METRICS` + its `bump(...)` in the build; which way is good (`better: lower | higher | neutral`) sets the colour,
and `source: 'security_log'` marks a number read from the security log (see "No data last week").
- **No data last week** (`baseline`): when the security log holds nothing at all for the window before (it did not
  exist yet — the week after it was added), every security-log key number has `no_baseline` and reads "no data last
  week" (prev shown as "–", no ▲ / "new"), a line under the key numbers says when the log started, the 401 and scanner
  spike flags do not fire, a CSP origin "not seen last week" is only an FYI, and nothing in Probing is marked NEW. The
  numbers from older tables (active people, jobs, crashes, AI cost, access requests) compare as usual.

**The e-mail** (`report-render.ts`, pure; HTML + the plain text SendGrid sends with it, and the MCP tool's text),
top to bottom:
1. **Status** — "All quiet" or "N things need attention (high · medium · FYI)"; then **Needs action** — only the high
   and medium flags, one line each (the part of the message before " — " in bold, the reason muted) with **where to
   look** (`FLAG_WHERE`: an app page link — Admin → access requests, Audio settings —, `frontend/public/_headers` on
   GitHub, or the MCP tool to ask Claude for); then **FYI** — the info flags, one line each. The subject line is unchanged.
2. **Key numbers** — this week, last week, ▲ / ▼ with a short % ("new" from zero, "–" both zero; red = worse, green =
   better, grey = neither: `trendDelta`) and a bar per day: last week's 7 in grey, then this week's 7 in blue, one scale
   per row (`barHeights`: the largest = full height, any non-zero day ≥ 2 px). Plain text: a block-character sparkline.
3. **Details** — Health (server errors + top routes, each with the latest error class it threw (`detail.error`),
   failed jobs, why sentence-set jobs gave up (their distinct error texts through `cleanErrorText`: no quoted text,
   numbers, ids or learner text), TTS providers, AI spend + top spenders vs the cap, cost guard, crashes / errors shown
   and the system kills counted apart, the log's overflow), Accounts & access (new accounts, sign-ins by method, refused
   sign-ins, access requests, likely bots (the generated shape + addresses typed only by known traffic), invites, e-mail
   codes), Probing (totals per kind, top IPs with country / network / kinds / paths and a NEW badge, top networks,
   countries, scanner families, and the **Known traffic** row: per source, its count, IPs, networks and what it did). Each list is its top 5 with a small
   bar and "+N more"; a quiet item is one "✓ all quiet" row.

Gmail-safe by construction (Gmail strips SVG and scripts, and clips a body over ~100 KB): tables and inline styles
only, bars are sized `<div>`s in table cells, no images or external chart services; one 600 px column; a
`prefers-color-scheme` block (classes) for clients that honour it; the seeded test keeps the HTML under 80 KB.
E-mails and IPs are shown as before (admin only). The rules (`computeFlags`, `FLAG_RULES`; the layout never changes
what counts as a finding):
- ≥ 5 wrong e-mail codes for one address — only real guesses (`isRealCodeGuess`: `wrong_code`, a code that existed; a
  code typed when none was live, `no_live_code`, cannot be guessing); one IP used with ≥ 3 accounts when at least one
  attempt FAILED (the owner's test accounts alone are not an alarm) — only an FYI when every attempt from it is an
  unknown address or `no_live_code` and none succeeded (`isHarmlessAccountAttempt`: nothing to guess); admin-route attempts (high for a signed-in non-admin account or ≥ 20
  anonymous hits, else info); ≥ 10 unknown invite tokens from one IP; 401s ≥ 50 and ≥ 2× the window before; 5xx > 1 %
  (≥ 200 requests) or ≥ 50; a TTS provider account-paused; cost-guard refusals; a person-day ≥ 80 % of the AI cap; a
  CSP-blocked origin not seen the window before (except the known, harmless ones in `KNOWN_BENIGN_CSP_HOSTS` — see
  "Known CSP blocks" below); ≥ 5 failed MCP sign-ins; scanner hits ≥ 100 and doubled; the log's daily cap reached;
  pending access requests (likely real ones only), crash reports, failed background jobs, known traffic (info).
- **What counts as a failure** (the "Crashes" and "Failed jobs" key numbers and their FYI lines):
  - crashes (`crashKind`): an `uncaught` exception, a `freeze`, or an `exit_info` record with reason `crash`,
    `crash_native`, `anr`, `initialization_failure` or `excessive_resource_usage`. An `exit_info` of `low_memory` / `signaled` / `other` / `freezer` (and `unknown`,
    `dependency_died`) is Android ending a background app — older Lab builds still send them — so it is counted apart
    as an FYI ("N system kill(s), not crashes"). An `exit_info` of `user_closed_frozen` / `user_closed` is the PERSON
    closing the Lab app (swipe-away / Force stop) while it was frozen, or straight after leaving it
    (`USER_CLOSE_REASONS`; android-lab/README.md "Crashes and freezes") — a freeze signal with its time and screen,
    counted apart on its own FYI line ("N time(s) the Lab app was closed by the person while frozen…"), never a crash.
    Anything else (`last_crash_screen`, a copy the person sent on) is none of these.
  - sentence-set jobs: only once they gave up (`attempts` ≥ 3, `SENTENCE_JOB_GIVE_UP_ATTEMPTS`; below that they retry
    by themselves); a failed top-up (the note already has a set) is its own line, "sentence top-ups".
  - audio lessons: not a failure that a LATER ready lesson of the same person from the same source replaced (the same
    video lesson / call for a recap, else the same format + input, or for the first audio lessons the same deck /
    lesson note).
- **CSP**: a blocked host is flagged only when ≥ 2 different people / IPs hit it (`FLAG_RULES.cspHostMinSources`); a
  host only one browser hit (usually an extension injecting a font or script) is one FYI line, "CSP blocked N host(s)
  for one browser only". A keyword block (inline / eval) is flagged as before. Hosts are shown without their scheme
  (`cspDisplay`), so a mail client never turns a blocked host into a link.
- Known traffic is left out of every per-visitor rule, the probing lists, the e-mail-code / refused sign-in details and
  the key numbers, and counted on its own FYI line "Known traffic, left out of the numbers: Google Play's pre-launch
  robot ×N (e-mail sign-in tries), CI test runners ×M (401s)".
- Probing counts anonymous rows only (no user id) for distinct IPs / top IPs / networks / countries; `[new]` / NEW = not
  seen the window before. (Deploy runs are not included.)

**Known CSP blocks** (`KNOWN_BENIGN_CSP_HOSTS` and `KNOWN_BENIGN_CSP_BUNDLES` in
`worker/src/services/security/report.ts`; still logged, never in the CSP key number, never flagged as new):
- `script-src eval via eruda` (any keyword block `via eruda`) — the **opt-in debug console** (?debug=1) probes
  `new Function`, which the CSP refuses on purpose.
- `https://static.cloudflareinsights.com` — **Cloudflare Web Analytics' beacon**. Cloudflare Pages injects its
  `beacon.min.js` into the pages by itself when Web Analytics is enabled for the Pages project; it is not ours. The
  app has its own privacy-safe analytics (this document), so the CSP keeps blocking it on purpose — do not add it to
  `frontend/public/_headers`. To stop the injection (and the reports), switch it off in the Cloudflare dashboard:
  Workers & Pages → the Pages project → Metrics → Web Analytics → disable (or Analytics & Logs → Web Analytics →
  the site → Manage → disable automatic setup).

A new harmless origin goes in that list with a line here saying what it is and why it stays blocked.

**Known traffic** (`knownTrafficSource` in `shared/security/knownTraffic.ts`, Dec 2026): rows from sources we know,
named by network AND user agent (a browser on the same network is never matched). The report (`buildSecurityReport`)
asks SQL only for rows on Google / Microsoft networks (`GOOGLE_ASNS` / `MICROSOFT_ASNS` or an `as_org` starting with
"Google" / "Microsoft" — a superset), lets `knownTrafficSource` decide, and leaves those rows out of every other query
(`id NOT IN json_each(?)`, one parameter however many rows) — a successful sign-in is never set aside. Each source is
counted on the FYI line and the Probing "Known traffic" row (`known_traffic`: count, last week's, IPs, networks, kinds):
- `play_prelaunch_robot` — **Google Play's pre-launch report**: every Lab build on main goes to Play's internal track
  and Play runs it on Firebase Test Lab devices (Google LLC addresses, the Lab app's `okhttp/…` user agent). Its robot
  typed made-up addresses into "Sign in with e-mail" plus random codes — the 7–13 Dec report's "36 wrong codes for
  test@example.com" and "a Google IP tried several accounts" (no code was ever sent: `no_live_code`; nobody got in).
- `ci_runner` — **tests on GitHub's runners (Microsoft / Azure)** that reached production: the Lab app's Robolectric
  tests (`okhttp`, stopped 9 Dec by `ProductionApiGuard.kt`) and the web app's unit tests (`HappyDOM`, stopped by
  `shared/testing/networkGuard.ts`) — placeholder ids like `/api/notes/n1/audio`, all 401.
`isRealCodeGuess(pathClass)` is the matching rule for wrong codes: only `wrong_code` (a code existed) can be someone
guessing; `no_live_code` / `raced` / `system_account` cannot.
**Robot-typed access requests**: an access request with `email_unverified = 1` (the address was only typed into the
e-mail-code form, never proven) whose address appears in the log only in known-traffic rows is counted apart
(`access_requests_robot_typed`, shown with the likely bots), like the generated `name.12345@gmail.com` shape
(`suspected_spam`); neither is listed, in the "Access requests" key number, or in the pending-requests flag. An
unverified address also typed from anywhere else, and every Google-verified request, stays listed.

**On demand** (admin only, `routes/security.ts`): `GET /api/admin/security/report?days=7&format=json|text|html` (the last
`days` days, today included), `POST /api/admin/security/report/send?days=7` (e-mail it now),
`GET /api/admin/security/events?kind=&ip=&email=&days=&limit=` (the raw rows; `kind` may be a prefix like `signin.`).
MCP: `security_report { days }` (the text) and `security_events { kind, ip, email, days, limit }`
(`mcp-server/src/tools/security.ts`). Tests: `worker/src/services/security/__tests__/` (helper, caps, retention, every
instrumented path, admin-only, the report snapshot + rules + key numbers, known traffic / real code guesses / robot-typed requests / no baseline, the e-mail's delta / colour / bar-scaling helpers, the cron), `mcp-server/src/tools/security.test.ts`.

## How it is sent

- **Web** (`frontend/src/services/analytics.ts`): `track(event, props)` returns at once; events go
  into their own IndexedDB (`usage-analytics`, capped at 5000) and are uploaded in batches of ≤ 500
  by every sync and every 60 s while online (and with `keepalive` when the page is hidden). Rows
  are deleted only after a 2xx (or a permanent 4xx). Every step is in try/catch: analytics can
  never break or slow the app.
- **Lab** (`android-lab/app/…/data/analytics/`): the same, in its own small Room database, uploaded
  by its `FeatureSync` and every ~60 s in the foreground.
- **Upload path**: `POST /api/me/usage-events` (`USAGE_UPLOAD_PATH`, `shared/analytics/wire.ts`). It was
  `/api/analytics/events` until Oct 2026, but content blockers with EasyPrivacy (uBlock Origin, AdGuard,
  Brave, Ghostery) carry the generic rule `/analytics/event` and refused that request inside the browser
  (`ERR_BLOCKED_BY_CLIENT`, never reaching the worker), so no web event from such a browser was stored.
  The old path is still served (same handler) for Lab builds that predate the move. **Never name an
  endpoint the web app calls with tracker words** (`analytics/event`, `track`, `telemetry`, `collect`,
  `beacon`, `pixel`, …) — `analyticsUploadPathProblems` is the test's check. The events stay queued
  while blocked (newest 5,000), so a browser delivers its backlog on the next flush.
- **Server**: `POST /api/me/usage-events` `{ events }` → `{ accepted, stored, rejected, opted_out, level }`;
  idempotent by event id (`INSERT OR IGNORE`), unknown and server-only events rejected, props
  filtered again, future timestamps clamped.

## Switches

- **`ANALYTICS_LEVEL`** (worker env var, default `verbose`): `off` stores nothing (clients keep
  sending and get `stored: 0`), `basic` drops the high-volume events (`VERBOSE_ONLY_EVENTS`:
  screen views, card ratings, sentence reveals, homework items, reader word taps, listening-mode plays), `verbose`
  stores everything. Set it in `wrangler.toml` `[vars]` or the dashboard.
- **Per user** — Settings → Advanced → *Share usage data to help improve the app* (on by default;
  web and Lab). `PUT /api/profile/analytics { share_usage }` sets `users.analytics_opt_out`; turning
  it off also deletes that user's rows, the device clears its queue and stops recording, and the
  server drops anything still uploaded (`opted_out: true` turns a stale device off too). Server
  events honour it as well. `/api/auth/me` carries `share_usage`.
- **Retention** — the worker's daily cron (`[triggers] crons = ["17 3 * * *"]`, `scheduled()` in
  `index.ts`) deletes `usage_events` older than 180 days (`USAGE_RETENTION_DAYS`). Deleting an
  account deletes its rows (`DELETE_STEPS`).

## Asking questions (MCP, admin only)

`mcp-server/src/tools/usage.ts` → `worker/src/routes/analytics.ts` (behind `adminMiddleware`).
`user` is an id or an e-mail; `since` / `from` / `to` take `2026-10-01`, an ISO timestamp or `14d`.

| Tool | Answers |
|---|---|
| `usage_summary(user, since?)` | active days, sessions, time in app per platform, top screens by time, top events, last seen per platform + app version |
| `feature_adoption(user?, since?, stale_days?)` | per catalogue event: first / last used, count (and users, for everyone); `never_used`, `stale`, `old_path_in_use` (old event or screen with a newer replacement, with both counts) |
| `user_timeline(user, date \| from-to, tz_offset_minutes?, include_screens?)` | everything one person did, in order, to reconstruct a day |
| `event_counts(event \| prefix, group_by: day \| user \| platform \| event, since?, user?)` | how often, e.g. `chat.*` by user |
| `recent_errors(user?, since?)` | `error.shown` events grouped by place + the Lab crash / freeze reports (`crash_reports`) |
| `ai_usage(since?, group_by: model \| day \| user \| route \| provider, user?)` | calls, tokens, estimated cost |

Typical questions: "has Minghui used homework drafts?" → `feature_adoption(user: minghui…)` and
look for `tutor.homework_draft_*`; "what did she do on Tuesday?" → `user_timeline(date, tz_offset_minutes: 480)`;
"is anyone still on the old Lab build?" → `usage_summary` → `last_seen_by_version`.

## Adding an event (every new user-facing feature must)

1. One line in `shared/analytics/events.ts`: name `area.snake_case`, area, a one-line description,
   the prop keys (ids / enums / counts only). If it **replaces** an older way of doing the same
   thing, give the old event `replacedBy: '<new event>'` (or add the old screen to
   `SCREEN_REPLACED_BY`) so `feature_adoption` reports the old path still in use.
2. The same line in the Lab mirror (`android-lab/core/…/analytics/AnalyticsEvents.kt`) — the parity
   test fails until both match.
3. One call where it happens: web `track('area.event', { … })` from `services/analytics.ts`; Lab
   `app.analytics.track("area.event", mapOf(…))`; worker `trackServer('server.x', { … })`.
   Errors shown to the user: `trackError('<where>', err)` (web).

## The catalogue

Generated from `shared/analytics/events.ts` (the source of truth — regenerate this section when it changes).

### app

| Event | Props | Meaning |
|---|---|---|
| `app.open` | `install_kind` | The app was opened or came back after 30 min away (a new analytics session). |
| `app.screen_view` | `duration_ms`, `from` | Left a screen; `screen` is the route pattern, duration_ms the time on it. |
| `app.update_applied` | — | A new app version was installed / reloaded. |

### study

| Event | Props | Meaning |
|---|---|---|
| `study.session_start` | `scope`, `due`, `new_cards`, `offline` | Opened Study with cards to do. |
| `study.session_end` | `reviews`, `duration_ms`, `reason` | Left Study (or emptied the queue). |
| `study.card_rated` | `rating`, `card_type`, `queue`, `time_ms`, `recorded`, `multiple_choice` | Rated a card. |
| `study.ask_claude` | `card_type` | Asked Claude about the card on screen. |
| `study.edit_card` | — | Opened Edit card from a study card. |
| `study.flag_card` | — | Flagged a card for the tutor. |
| `study.sentence_coach` | — | Opened the Sentence coach from a study card. |
| `study.write_it` | — | Opened stroke-order practice (Write it). |
| `progress.known_mode` | `mode` | Switched the Progress page's Characters & words chart between Total and Per week (mode = total \| rate; remembered per device). |
| `study.take_transcribed` | `via`, `live_error`, `ms` | A pronunciation take got its "You said": via live / upload / failed / offline; live_error = why the live Soniox stream gave nothing (none / timeout / soniox_<code> / closed / empty / socket / no_session / aborted); ms = Stop → result. `event_counts` on it shows at once when live transcription stops working on a client. |
| `study.answer_spoken` | `card_type`, `result`, `via`, `live_error`, `speech_ms`, `ms`, `auto_submit`, `retry`, `reviewed`, `edited` | Said the answer of a typing card with 🎤: result submitted / filled (✏️ Edit put the transcript in the box) / retaken (🔁 Retry on the review) / failed / empty / cancelled; via live / upload / none; live_error as above; speech_ms = mic open; ms = stop → transcript; auto_submit = the Settings switch "Skip the review"; retry = a "🎤 Say it again" from the answer side; reviewed = the take went through the review step (the default); edited = ✏️ Edit on the review. A reviewed take is reported when the learner decides (Submit / Edit / Retry / cancel). Never the transcript. |
| `study.spoken_answer_checked` | `card_type`, `verdict`, `retry`, `reviewed` | A spoken answer was checked: exact / punctuation_only / equivalent / alternative / sound (a homophone) / close (other tones) / wrong; retry = the answer of a "🎤 Say it again"; reviewed = submitted from the review step. |
| `study.study_more` | `count` | Pressed Study More (bonus new cards). |
| `study.new_cards_paused` | `load`, `limit` | Home said "New cards paused" (review load over the "Pause new cards on heavy days" limit; once a local day). |
| `study.celebration` | `reviews`, `active_ms` | Emptied today's queue (the once-a-day celebration). |
| `study.long_term_toggle` | `value` | "Add to my long-term review" switched for a word. |
| `study.sentence_reveal` | `step` | Tapped an example sentence row open. |
| `study.sentence_explain` | — | "What's going on here?" on an example sentence. |
| `study.tutor_note_practice` | `count` | Practised cards from a tutor note. |

### homework

| Event | Props | Meaning |
|---|---|---|
| `homework.pass_start` | `kind`, `items` | Opened a homework pass. |
| `homework.pass_item` | `result` | Answered one item of a homework pass. |
| `homework.pass_done` | `kind`, `items` | Finished a homework pass. |

### chat

| Event | Props | Meaning |
|---|---|---|
| `chat.open` | `is_ai`, `unread`, `first_ms`, `ready_ms`, `cached`, `notif`, `since_tap_ms`, `load` | Opened a conversation, and how long it took (docs/CHAT.md "Opening a chat fast"). |
| `chat.send` | `kind`, `is_ai`, `reply`, `offline` | Sent a message. |
| `chat.menu_action` | `action`, `kind` | Chose an item in the message menu (long-press / ⋯). |
| `chat.reaction` | — | Reacted to a message. |
| `chat.make_flashcards` | `count`, `focus` | Saved cards with Make flashcards. |
| `chat.correction` | — | The tutor corrected a message. |
| `chat.check_draft` | — | Check my Chinese on the compose box. |
| `chat.forward` | `kind` | Forwarded a message. |
| `chat.search` | `results` | Searched inside a conversation. |
| `chat.pinyin_toggle` | `aid`, `on` | Switched the 拼 / EN reading aids of a conversation. |
| `chat.discuss` | — | Discuss with Claude on a message — the old discussion sheet (apps before Nov 2026; replaced by `claude.discuss_open`). |
| `claude.discuss_open` | resumed | Discuss with Claude: the message's Claude thread opened as a sheet over the chat (resumed = its earlier thread). |
| `claude.practice_start` | source, preset, level | Started a role-play with Claude — a practice thread, Claude speaks first (source chats / card / claude_page / chat_link; preset = restaurant… / custom / card). |
| `chat.listening_mode` | `scope`, `on` | Listening mode switched for a conversation, or the default for new chats. |
| `chat.listening_play` | `slow` | Listening mode: tapped a hidden message to hear it. |
| `chat.listening_reveal` | — | Listening mode: held a hidden message to reveal its text. |
| `chat.inbox_open` | `conversations`, `unread` | Opened the Chats tab. |
| `chat.album_sent` | `count`, `offline` | Sent several photos at once as one album. |
| `chat.album_viewer_open` | `count`, `index` | Opened a photo album in the full-screen viewer. |

### calls

| Event | Props | Meaning |
|---|---|---|
| `call.start` | `solo` | Started a video call. |
| `call.join` | `role` | Joined a call. |
| `call.leave` | `duration_ms` | Left a call (it goes on). |
| `call.end` | `duration_ms` | Ended a call for everyone. |
| `call.board` | `tile` | Opened a board tile (text / draw / chat). |
| `call.board_page` | `action` | Added / turned / followed a board page. |
| `call.screen_share` | `on` | Started or stopped sharing the screen. |
| `call.annotate` | `target` | Drew on a shared screen or material. |
| `call.material_present` | `material_kind`, `pages` | Presented a lesson material. |
| `call.activity_start` | `activity_kind`, `role`, `scene` | Started an in-call activity (`scene`: Arrange the room's scene / Book by phone's venue). |
| `call.activity_check` | `activity_kind`, `scene`, `round`, `right`, `total`, `role` | Arrange the room: pressed Check and got the score back (role = arranger / guide / solo). |
| `call.booking_confirm` | `venue`, `round`, `right`, `total`, `role` | 📞 Book by phone: the staff confirmed a booking (role = staff / solo; right / total = details booked right). |
| `call.errand_done` | `venue`, `round`, `right`, `total`, `role` | 🚕 / 🏨 Errands: a task was checked with ✓ Done (venue = didi / hotel; right / total = details right on both forms; role = a / b / solo, the side that pressed Done). |
| `call.scenario_end` | `scenario`, `rounds`, `right`, `total`, `stars`, `role` | 🎬 Scenario games: a game reached its summary (scenario = the `sc-…` id; rounds checked; right / total = fields right; stars over those rounds; role = a / b / solo, the host's side). |
| `call.haggle_end` | `market`, `round`, `outcome`, `stars`, `pct`, `role` | 💰 Haggling: a round ended (outcome = deal / walk; stars 0–3, 3 = at or under the aim; pct = how close to the vendor's floor; role = buyer / vendor / solo), from the device whose action ended it. `call.activity_start`'s `scene` is the market (night_market / antiques). |
| `call.bill_end` | `round`, `payer`, `goal_met`, `used`, `total`, `role` | 🧾 Paying the bill: the friend ended a situation (payer = a the guest / b the friend / aa; goal_met = as the guest's card wanted; used / total = strategies pulled off in Chinese; role = friend / solo). |
| `call.showme_end` | `round`, `right`, `total`, `stars`, `ended`, `role` | 👉 Show me: a level ended (right / total = prompts done right; ended = all / stop; role = caller / doer / solo), from the device whose action ended it. |
| `call.geography_end` | `mode`, `right`, `total`, `hints`, `gave_up`, `role` | 🗺️ China map in a call: a round ended (mode = provinces / cities / facts; right / total = places named of the needed ones, or accurate claims (≤ 3) of 3; role = guide / namer / solo), from the device whose action ended it. |
| `call.geography_clue` | `kind`, `mode` | 🗺️ China map in a call: the guide showed a clue (kind = char / initial / pinyin / abbr / capital / fact / neighbours / english / kind). |
| `call.twenty_end` | `round`, `won`, `questions`, `stars`, `how`, `role` | ❓ Twenty questions: a secret ended (questions = used when guessed; how = typed / spoken / gave_up / out; role = guesser / answerer / solo), from the device whose action ended it. |
| `call.shop_end` | `round`, `stars`, `off`, `items`, `all`, `role` | 🛒 Shopkeeper: a trip was scored (✓ Done shopping; off = % off the first prices; items = things bought; all = everything on the list within budget; role = buyer / seller / solo), from the device that pressed it. |
| `call.draw_end` | `round`, `right`, `total`, `role` | ✏️ Draw what I say: a picture's score was final (it moved on; right / total = checklist items ticked), from the describer's device. |
| `call.meet_confirm` | `round`, `right`, `total`, `clash`, `solved`, `role` | 📍 Let's meet: the friend confirmed the plan (role = friend / solo; right / total = details agreed right; clash = the diary clashed with the first suggestion, solved = it ended on a free day + time). |
| `call.numbers_round` | `level`, `tried`, `right`, `solo` | 🔢 Numbers: a timed round ended (sent by the typer's device; level = small / hundreds / wan / price / phone / date). `call.activity_start`'s `scene` is the level the game opens on. |
| `call.layout` | `preset` | Changed the call layout (▦). |
| `call.review_open` | — | Opened a call review / lesson report. |
| `call.homework_from_call` | — | Make homework from this lesson. |

### tutor

| Event | Props | Meaning |
|---|---|---|
| `tutor.send_homework` | `items`, `mode`, `kind`, `split_days` | Sent homework from the Send homework sheet. |
| `tutor.remove_homework` | `kind` | Took homework back from a student. |
| `tutor.lesson_notes_add` | `draft` | Added lesson notes (drafting homework by default). |
| `tutor.session_notes` | — | Submitted session notes to the homework agent. |
| `tutor.homework_draft_message` | — | Asked Claude to change a homework draft. |
| `tutor.homework_draft_assign` | `items` | Assigned a homework draft. |
| `tutor.library_save` | `created` | Saved a library lesson in the editor. |
| `tutor.library_assign` | `students` | Assigned a library lesson to students. |
| `tutor.library_push_update` | — | Pushed a library lesson update to copies. |
| `tutor.catalogue_copy` | `exercise_type` | Copied a catalogue sample into the library. |
| `tutor.budget_change` | `new_cards`, `secondary_cards`, `reset`, `pause_over` | Changed a student's daily new cards (`pause_over` = their "Pause new cards on heavy days" limit when it changed, or off). |
| `tutor.student_profile_save` | — | Saved the private student profile. |
| `tutor.recording_mark` | `status` | Marked a recording (listened / needs work). |
| `tutor.flag_reply` | — | Replied to a flagged card. |
| `tutor.queue_move` | `to` | Moved a deck in the student's queue. |
| `tutor.invite_create` | `decks` | Created an invite link. |
| `tutor.insights_summary` | — | Asked for the Claude-written insights summary. |
| `tutor.try_as_student` | `kind` | Tried a deck / lesson as the student (preview). |

### readers

| Event | Props | Meaning |
|---|---|---|
| `reader.open` | `source`, `pages` | Opened a graded reader. |
| `reader.finish` | `rating`, `pages` | Rated / finished a reader. |
| `reader.word_tap` | — | Tapped a word chip. |
| `reader.word_more` | — | "More about this word". |
| `reader.word_add_card` | — | Added a reader word as a card. |
| `reader.generate` | — | Asked for a new reader. |
| `reader.editor_save` | `pages` | Saved a reader in the editor. |
| `reader.audio_block` | `action` | Used the phrase-block scrubber (jump / step). |
| `reader.speed_changed` | `speed` | Changed the reader playback speed (1 / 0.75 / 0.5). |

### quests

| Event | Props | Meaning |
|---|---|---|
| `quest.generate` | `difficulty` | Asked for a new quest. |
| `quest.play` | — | Opened a quest to play. |
| `quest.complete` | `moves` | Finished a quest. |

### picture_hunt

| Event | Props | Meaning |
|---|---|---|
| `picture_hunt.create` | `source` | Made a picture hunt. |
| `picture_hunt.play_done` | `found`, `total`, `gave_up` | Finished a picture hunt round. |
| `name_it.publish` | `source`, `from` | 🌍 Made a public game for friends (docs/NAME_IT.md): from = new / hunt / retry. Players are never counted. |
| `name_it.edit` | `objects`, `removed` | Took things out of a live game or put them back, under the same link. |
| `name_it.turn_off` | — | Turned a public game's link off. |
| `name_it.share` | `method` | Passed the link on (copy / share / open). |

### dates

| Event | Props | Meaning |
|---|---|---|
| `dates.start` | `level`, `duration`, `offline` | Started a 📅 Dates by ear round (docs/DATES_GAME.md). |
| `dates.finish` | `level`, `duration`, `right`, `total`, `best` | A Dates by ear round ran out of time (or was ended); `best` = a new best on this device. |
| `tone_ear.start` | `mode`, `groups`, `questions`, `offline` | Started a 🎧 Tone ear round (docs/TONES.md; `mode` = the mode played, `groups` = his exact tone-mate groups). |
| `tone_ear.finish` | `mode`, `right`, `total`, `streak`, `best`, `ended_early` | A Tone ear round ended (`best` = a new best for the mode on this device; `ended_early` = ✕). |
| `misheard.compare` | `from`, `again` | Compared a sentence with what he heard instead (`from` = list / round; `again` = already kept; docs/TONES.md "Things you misheard") |
| `misheard.round` | `place`, `right`, `total`, `pairs` | Finished a "Which one is it?" (`place` = compare / practice) |
| `tone_ear.sentences_queued` | `count` | Server: opening Tone ear queued In a sentence frames for `count` tone-mate groups (capped per day). |
| `tone_ear.answers_uploaded` | `count`, `rejected` | Server: a device uploaded Tone ear answers (`count` newly stored, `rejected` = refused as malformed). |
| `geography.round_start` | `round`, `stage`, `state`, `suggested`, `offline`, `practice` | Started a 🗺️ China map round (docs/GEOGRAPHY.md; `round` = provinces / national / cities; `practice` = "Practise these N", never kept). |
| `geography.round_end` | `round`, `stage`, `named`, `total`, `hinted`, `revealed`, `hints`, `gave_up`, `perfect`, `known`, `practice` | A China map round ended (`named` / `total` = needed places; `revealed` = places a hint showed in full, which count as missed; `perfect` = all unaided; `known` = this made the stage known). |
| `geography.hint` | `round`, `level`, `another`, `revealed` | 💡 Hint in a China map round (`level` = characters shown; `another` = moved to another place; `revealed` = the whole name is showing now). |
| `geography.explore_open` | `round`, `stage` | 🔎 Explore from the China map hub: a stage's map to look around without playing. |
| `geography.place_open` | `round`, `stage`, `place`, `via`, `from`, `facts`, `photo` | A place's card on the explorable China map (`place` = its id in the map data; `via` = map / chip / step; `from` = end / hub; `facts` = how many it has). |
| `geography.fact_reveal` | `place`, `step`, `all`, `from` | A place card's fact tapped one line further open (`step` = 1 characters / 2 pinyin / 3 English; `all` = Show all). |
| `geography.place_more` | `place`, `from` | All of a place card's facts opened. |
| `geography.fact_said` | `result`, `topic`, `first` | Round 3 Learn: a fact said back (`result` = the practise check's state; `first` = first time said right). |
| `geography.fact_check` | `claims`, `accurate`, `inaccurate`, `unsure`, `facts`, `lang` | Round 3 Recall: one check of what he said (counts; `facts` = listed facts ticked off; `lang` = zh / en). |
| `geography.results_uploaded` | `count`, `rejected` | Server: a device uploaded China map round results. |

### lessons

| Event | Props | Meaning |
|---|---|---|
| `lesson.start` | `source`, `exercises` | Started a mini lesson. |
| `lesson.complete` | `rating`, `source`, `duration_ms` | Finished a mini lesson. |
| `lesson.grammar_start` | — | Started the OLD fixed-phase grammar lesson. **Old path → `lesson.start`.** |
| `lesson.editor_save` | — | Saved a lesson in the editor. |
| `lesson.catalogue_try` | `exercise_type` | Tried a catalogue sample lesson. |

### coach

| Event | Props | Meaning |
|---|---|---|
| `coach.start` | `action` | Started a Sentence Coach conversation. |
| `coach.quick_action` | `action` | Used a quick-action chip — apps before Oct 2026 (the chips are gone; ask in the chat). **Old path → `coach.follow_up`.** |
| `coach.follow_up` | — | Sent a follow-up message in the coach chat. |
| `coach.practise_say` | `result` | "🎤 Practise saying it" beside a coach answer's sentence: a take checked against it (match / sound / contains / close / wrong, or failed / empty). Nothing is stored. |

### decks

| Event | Props | Meaning |
|---|---|---|
| `deck.create` | `source` | Created a deck. |
| `deck.generate` | — | Generate with Claude. |
| `deck.note_add` | — | Added a note by hand. |
| `deck.note_edit` | `where` | Edited a note. |
| `deck.paste_list` | `added`, `updated`, `skipped`, `failed` | Saved a pasted word list. |
| `deck.enrich_words` | `words` | "Write them with Claude" in Paste a list. |
| `deck.reorder` | `how` | Moved a deck in the study queue. |
| `deck.export_anki` | `kind` | Exported to Anki. |
| `deck.search` | `results`, `server` | Searched cards on the Decks tab. |
| `deck.share` | `update` | Shared / updated a deck copy for a student. |
| `folder.create` | `kind`, `nested` | Made a folder of decks / library lessons / readers. |
| `folder.rename` | `kind` | Renamed a folder. |
| `folder.delete` | `kind`, `items` | Deleted a folder (its items go to Unfiled). |
| `folder.move_items` | `kind`, `count`, `unfiled` | Moved items into a folder (or back to Unfiled). |

### settings

| Event | Props | Meaning |
|---|---|---|
| `settings.change` | `setting`, `value` | Changed a setting (`setting` names it, `value` an enum). |
| `settings.analytics` | `on` | Turned usage data sharing on / off. |
| `settings.full_sync` | — | Ran a full sync by hand. |
| `settings.debug_report` | — | Sent a debug report by hand. |

### notifications

| Event | Props | Meaning |
|---|---|---|
| `notification.tapped` | `kind` | Opened the app from a notification. |

### errors

| Event | Props | Meaning |
|---|---|---|
| `error.shown` | `code`, `where`, `status` | An error message was shown to the user. |

### server

| Event | Props | Meaning |
|---|---|---|
| `server.content_created` | `kind`, `count`, `via` | A deck / notes / lesson / reader was created through the API. *(server)* |
| `server.homework_assigned` | `kind`, `mode`, `count` | Homework assignments were written for a student. *(server)* |
| `server.ai_call` | `provider`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `cost_usd`, `status`, `route` | One model call: model, tokens and an estimated cost. *(server)* |
| `server.claude_turn` | `surface`, `model_tier`, `first_token_ms`, `total_ms`, `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `rounds`, `route` | One Claude chat reply (surface = ask, coach, coach_ask or discuss): model_tier sonnet, opus or haiku, total_ms of the whole agent loop, first_token_ms when streamed, model rounds, input tokens (uncached incl. cache writes), cache reads / writes. *(server)* |
| `server.claude_memory` | `kind`, `input_tokens`, `output_tokens`, `ms`, `route` | Claude memory (docs/CHAT.md "Claude threads" → "Memory"): one background model call — kind = summary (a thread's rolling summary after a reply) or digest (the learner's notes + recent-chats index, daily or after 5 new summaries); tokens and how long it took. *(server)* |
| `server.push_sent` | `channel`, `kind`, `ok` | A push notification was sent. *(server)* |
| `server.email_sent` | `kind`, `ok` | An e-mail was sent. *(server)* |
| `server.coach_auto_detect` | — | A coach conversation started WITHOUT an action (old clients). **Old path → `coach.start`.** *(server)* |
| `server.study_session_api` | — | POST /api/study/sessions — kept only for old clients. **Old path → `study.session_start`.** *(server)* |

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### Usage analytics (`docs/ANALYTICS.md`; `shared/analytics/`, `routes/analytics.ts`, `services/analytics/`)
What people do in the apps, so Claude (MCP, admin) can say "Minghui hasn't used X yet" / "she still uses the old Y".
**Every new user-facing feature must emit its catalogue event(s)**: one line in `shared/analytics/events.ts`
(+ the Kotlin mirror `android-lab/core/…/analytics/AnalyticsEvents.kt`, parity-tested; `replacedBy` when it
supersedes an older path) and one call — web `track('area.event', { … })` (`frontend/src/services/analytics.ts`),
Lab `app.analytics.track(…)` (`data/analytics/`), worker `trackServer(…)`. **Privacy rule: ids, enums, counts,
durations, booleans only — never message text, card content, answers, recordings, tokens, URLs or e-mails**;
`sanitizeProps` (`shared/analytics/privacy.ts`) enforces it on the device and again on the server.
- Clients queue events offline (web: own IndexedDB `usage-analytics`; Lab: own Room db) and upload in sync + every
  ~60 s: `POST /api/me/usage-events { events }` (idempotent by id; NOT `/api/analytics/events` — EasyPrivacy's generic `/analytics/event` rule makes content blockers drop it in the browser; the old path stays for old Lab builds) → D1 `usage_events` (migration 0100). Screen
  views (route pattern + time on screen) come from ONE router hook per app.
- Server: `trackServer` for content created / homework assigned / push / e-mail; every Anthropic + Gemini call's
  tokens and estimated cost via a `fetch` wrapper (`services/analytics/ai-usage.ts`) and an AsyncLocalStorage
  request scope (`scope.ts`, compat flag `nodejs_als`); one JSON log line per request with the route pattern
  (`request-log.ts`, Workers Observability, sampling 1.0).
- **Cost guard** (docs/ANALYTICS.md "Cost guard", `middleware/cost-guard.ts`, mounted after auth): per-user
  rate limits — `ai` 60/min (`/api/ai/*`, sentence / coach / explain, transcribe, Ask Claude, answer checks,
  idioms), `tts` 600/min (`/api/practice/tts`), `jobs` 10/min + 30/hour (job-creating POSTs: audio lessons,
  readers/generate, picture hunts, quests, podcast episodes, session notes / drafts) via the
  `AI_RATE_LIMITER` / `TTS_RATE_LIMITER` / `JOB_RATE_LIMITER` bindings + D1 for the hour — and the daily
  AI cost cap (`AI_DAILY_COST_CAP_USD`) from `server.ai_call`; 429 `{ error, code, retry_after }` +
  Retry-After. **A new costly endpoint must be added to its group** (`costGroupFor`, tested).
- Gemini image models' picture tokens are priced at the image rate (`GEMINI_IMAGE_OUTPUT_PRICES` in
  `ai-usage.ts`); Workers Logs keep console lines only (`[observability.logs] invocation_logs = false`,
  docs/ANALYTICS.md "Workers Logs").
- Switches: `ANALYTICS_LEVEL` = off | basic | verbose (default); per user Settings → Advanced → "Share usage data"
  (`PUT /api/profile/analytics { share_usage }`, `users.analytics_opt_out`, off deletes their rows; `share_usage`
  on `/api/auth/me`). The daily cron (`[triggers]`, `scheduled()` in index.ts) prunes rows older than 180 days.
- Admin endpoints `GET /api/admin/usage/summary|adoption|timeline|counts|errors|ai` → MCP tools `usage_summary`,
  `feature_adoption`, `user_timeline`, `event_counts`, `recent_errors`, `ai_usage` (`mcp-server/src/tools/usage.ts`).
