# The Spanish app (server side, wave 1)

A **separate native Android app** for Chinese speakers learning Castilian Spanish (Spain), with a
Chinese interface and Chinese explanations. Same repository, same worker, same D1 database — its
own endpoints, its own queue and **its own accounts**. The first user is the first test user (an
A2 learner living in Spain). The Android app lives next to the Lab app in `android-lab/` (its own
application module, see that module's README); the web app does not have a Spanish side yet.

**The Chinese app (web, Lab, MCP) must behave exactly as before.** The web ↔ Lab parity rule does
not apply to the Spanish app. Everything below is new or is scoped so zh accounts see no change.

## Accounts

An account is **(e-mail, app)**. `users.app` is `'zh'` (the Chinese app — every account made before
Dec 2026) or `'es'` (the Spanish app). The same Google account signing in to the Spanish app gets a
**separate** `es` row: its own decks, notes, cards, reviews and sessions. Signing in to one app never
yields the other app's account or session.

### How it is stored (migration 0172) — and why not `UNIQUE (email, app)`

`users.email` has a UNIQUE **column constraint** from migration 0001: an automatic index SQLite cannot
drop without rebuilding the `users` table. Rebuilding `users` on D1 means `DROP TABLE users`, which
fires every `REFERENCES users(id) ON DELETE CASCADE` (deferring foreign keys does not stop cascade
actions) — it would delete every account's decks, notes and reviews. So:

- a **zh** row is exactly as before (`email` = the address, `app` = 'zh');
- an **es** row has `email` **NULL** (UNIQUE allows any number of NULLs, and no existing
  `WHERE email = ?` lookup can match it) and its address in **`users.app_email`** (lower-cased),
  unique per app: `UNIQUE INDEX idx_users_app_email ON users(app_email, app) WHERE app_email IS NOT NULL`;
- Google ids: the old `UNIQUE (google_id)` index (a named index) is replaced by
  **`UNIQUE (google_id, app)`** in the same migration transaction — one row per Google account per app;
- `services/auth.ts` `withAccountEmail` shows an es row's `app_email` as `email` to the rest of the
  worker (the session user, `/api/auth/me`, admin views) — the column itself stays NULL;
- `users.study_lang` / `support_lang` ('es' / 'zh' on es rows, NULL on zh rows) and `users.es_voice`
  (the es-ES voice of her clips; NULL = Elvira).

**Safety on production D1**: only `ALTER TABLE … ADD COLUMN` with defaults (existing rows → 'zh'),
`CREATE INDEX`, one `DROP INDEX` + `CREATE UNIQUE INDEX` pair in the same transaction (the old index
guaranteed the new one holds), and a rebuild of `access_requests` — a table **nothing references**,
so dropping it cascades nothing (the same pattern as 0126). Tested on SQLite with foreign keys on
and rows written before the migration (`services/__tests__/es-accounts-sqlite.test.ts`).

Every lookup by e-mail / Google id was given its app:

| Where | App |
|---|---|
| `findExistingUser` / `touchExistingUser` / `createUser` (`services/auth.ts`), `googleProfileRefresh` (`services/profile.ts`: an es row writes `app_email`, never `email`) | the sign-in's app |
| The Google callback's decision — now `signInGoogleUser` (`services/google-sign-in.ts`), unchanged order for zh | the sign-in's app |
| `resolveSignup` (`services/signup.ts`): invite token / e-mail-bound invite **of that app**; legacy `pending_invitations` (tutor e-mails) only for zh; ADMIN_EMAIL for both | the sign-in's app |
| `recordAccessRequest` / `markAccessRequestApprovedByEmail` (`db/invite-queries.ts`), `access_requests.app`, UNIQUE (email, app) | the sign-in's app |
| Tutor connecting by e-mail (`POST /api/relationships`, `getUserByEmail`) | zh only |
| MCP sign-in (`mcp-server/src/oauth/users.ts`: by google id, by e-mail, its access request) | the connector's: `/mcp` = zh, `/es/mcp` = es ("Her Claude") |
| Admin user refs (`resolveUserRef`, every `/api/admin/users/:ref/*` + MCP admin tools): a plain e-mail = the zh account; **`es:<email>`** = the es account; an id = either | as named |
| Account deletion (`delete-user.ts`: confirm e-mail, access requests; the ADMIN_EMAIL guard compares the zh `email` only, so the admin's es account can be deleted) | the account's |
| E-mails (chat / homework notifications read `users.email` by id) | es rows have none → no e-mail |
| `/api/test/auth` + `/api/test/auth-code` (E2E) take `app: 'es'` | as given |

### Sign-in (the same PKCE code exchange as the Lab)

1. The app makes a `verifier`, sends `challenge` = base64url(SHA-256(verifier)) and opens
   **`GET /api/auth/login?challenge=<43 chars>&client=es&nonce=<16–64 chars>&app=es`**
   (`app=es` is implied by `client=es`; `app=es` from any other client, or `app=zh` with `client=es`,
   is refused: a native app gets `chineselearning-es://auth?error=wrong_app&nonce=…`).
2. The OAuth `state` carries `.a.es` (checked against the cookie like the rest).
3. The callback redirects to **`chineselearning-es://auth?code=<one-time code>&nonce=<nonce>`**
   (or `?signup=invite_only&nonce=…` when no es invite admits the account).
4. **`POST /api/auth/exchange { code, verifier }`** → `{ session_token, expires_at }` — the es account's
   session (Bearer). Sessions slide like every other (30 days).

`POST /api/auth/logout` and `/api/auth/logout-all` work as for the Lab.

### Invites

Invite-only. An **es** account is created only when an **es** invite admits it (or ADMIN_EMAIL).
`invites.app` ('zh' default). A zh invite / `/join` link / tutor pending invitation never admits an es
account, and an es invite never admits a zh account; `POST /api/invites/:id/redeem` refuses an invite
of the other app (403 `wrong_app`).

- **Admin creates one**: `POST /api/invites { email, app: 'es', expires_in_days?, note? }` (admin only;
  e-mail bound, one use, no relationship / decks / welcome; the reply has `url: null` — the person
  simply signs in from the Spanish app) or the MCP tool **`admin_create_es_invite`**.
- An uninvited es sign-in is an `access_requests` row with `app = 'es'`; approving it
  (`POST /api/admin/access-requests/:id/approve`) makes an es invite.

## Route allowlist

`middleware/auth.ts` → `services/es/app-guard.ts` `appRouteAllowed`: after the session is resolved,
an **es** account may call ONLY these (anything else: **403 `{ code: 'wrong_app' }`** before any
handler runs). zh accounts: every route, as before.

| Method | Path |
|---|---|
| any | `/api/auth/(me\|logout\|logout-all\|exchange)` |
| any | `/api/es/*` |
| GET | `/api/sync/changes`, `/api/decks`, `/api/decks/:id`, `/api/folders`, `/api/sentences/changes` |
| GET, POST | `/api/reviews` · DELETE `/api/reviews/:id` |
| any | `/api/me/bumps*`, `/api/me/card-holds*`, `/api/me/card-forgets*`, `/api/me/up-next*`, `/api/me/study-time` |
| PUT | `/api/profile/(day-rollover\|study-budget\|new-card-order\|bury-siblings\|analytics)` |
| POST | `/api/audio/upload` (recordings) · GET `/api/media/token` · POST `/api/media/sign` · (GET `/api/audio/*` is public and checks per key) |
| POST | `/api/transcribe`, `/api/transcribe/live` |
| POST | `/api/feedback`, `/api/debug/reports`, `/api/debug/crash`, `/api/me/usage-events`, `/api/analytics/events` |

The other direction: `/api/es/*` refuses a zh session (403 `wrong_app`), except
`GET /api/es/voices/samples`, which any **admin** may call.

## Endpoints (`worker/src/routes/es/`, mounted at `/api/es`)

Its own `onError`: a failure answers only that request (`500 { error, code: 'es_error' }`).

- **`GET /api/es/me`** → `{ id, email, name, picture_url, app: 'es', study_lang: 'es', support_lang: 'zh',
  voice, voices: [{ id, label, gender }], is_admin, study_budget, day_rollover_hour }`
- **`PUT /api/es/me { voice }`** → the same; `voice` = one of `voices[].id` (or null = default) — the voice
  of clips made from now on.
- **`POST /api/es/notes { spanish, meaning?, explanation?, sentence?, sentence_translation?, deck_id? }`**
  → **201 `{ note, deck: { id, name }, filled }`**. `note` is the stored row with its 3 `cards` (the same
  shape `/api/sync/changes` sends). What she typed is checked first (400 `{ error, problems }`); empty
  fields are written by Claude (`filled: true`; 503 retryable / 502 when Claude fails and no meaning was
  given). No `deck_id` = her default deck, made on first use ("我的西语卡片", found by `decks.source_key = 'es-default'`,
so two first notes at once still make one deck). Then the content service
  stores it and es-jobs makes its clips (`audio_url` / `sentence_clue_audio_url` arrive on a later sync).
- `POST /api/es/notes` also takes **`english`** (the gloss; kept as given, never written by Claude).
- **Her library** (`routes/es/library.ts`, `services/content/es-library.ts`; what her own Claude uses — "Her Claude"):
  `GET /api/es/decks` → `{ decks: [{ id, name, description, is_default, note_count, new_notes }] }` ·
  `POST /api/es/decks { name, description? }` → 201 `{ deck, created }` (her deck with that name → 200, `created: false`) ·
  `GET /api/es/notes?q=&deck_id=&limit=&offset=` → `{ total, matched, notes: [{ id, spanish, meaning, english, explanation,
  sentence, sentence_translation, has_audio, deck_id, deck_name, status }] }` ·
  `POST /api/es/notes/batch { cards (≤ 50), deck_id? | deck_name?, skip_duplicates? }` → 201 `{ deck, created, skipped, failed }` ·
  `POST /api/es/study-today { note_ids? | spanish? | deck_id?, kind: review | speaking }` → `{ kind, added, already, not_found,
  not_found_spanish, bumps }`.
- **`GET /api/es/voices/samples`** (admin, either app) → `{ text, samples: [{ voice, label, gender, url, error? }] }`
  — the sample line in each voice, public MP3 links (`/api/es-voice-samples/<voice>.mp3`), made
  once with Azure and kept. MCP: **`admin_es_voice_samples`**.

The sync and review-event endpoints are used **unchanged** (`/api/sync/changes`, `/api/reviews`,
`/api/decks/:id`…): an es account's notes come down like any note.

## Notes and the Spanish card standard

`shared/es/standard.ts`: `ES_CARD_STANDARD` (the text Claude reads) and `esCardTextProblems` (the HARD
rules the content service enforces). The note columns are reused:

| Column | Spanish note |
|---|---|
| `hanzi` | the Spanish text — ONE clean form, Spain usage, a noun with its article, a verb in the infinitive; no slashes / brackets / ellipses / quotes / Chinese characters |
| `pinyin` | `''` — only es accounts' notes may have it empty (the zh path still requires it) |
| `english` | the meaning in Chinese (must contain Chinese) |
| `fun_facts` | the explanation in Chinese |
| `sentence_clue` / `sentence_clue_translation` | a short Spanish sentence (no Chinese) / its Chinese; `sentence_clue_pinyin` NULL |
| `english_gloss` (migration 0176) | an optional short English gloss (no Chinese, ≤ 120 characters), shown small under the Chinese meaning on the card back; NULL on every Chinese-app note |

The three cards are the usual three: Spanish → meaning, meaning → Spanish, audio → Spanish.
Write path: `services/content/es-notes.ts` `createEsNote` (the content service — the ONE write path;
an es account and its own deck only). Claude fill: `services/es/fill.ts` (`structuredCall`, forced
tool, thinking off, validated against the HARD rules; `SONNET_MODEL`; **E2E stand-in checked first**).

## Her Claude (the MCP server's Spanish connector)

Her own Claude (claude.ai) connects to **`https://mcp.jeromelanguage.com/es/mcp`** (docs/MCP.md "Two connectors" —
setup steps there): it signs in as her **Spanish** account (same Google e-mail; never the Chinese one), offers only
the `es_*` tools and says in every reply which account it acts on ("西语账号 · 西语口语").

- **Cards in bulk**: `es_add_cards` → `POST /api/es/notes/batch` (≤ 50 a call; the tool sends more in chunks). No
  Claude call on the server — her Claude wrote every field; each card is checked against the Spanish card standard
  (`esNoteInputProblem`, incl. the English gloss) and stored by `createEsNote` (the content service: 3 cards, es-ES
  clips on es-jobs in HER voice). Refused cards are listed with the reason; the rest are added.
- **Duplicates**: `shared/es/match.ts` — `esDuplicateKey` (case and accents ignored, ñ kept, ¿¡ and end punctuation
  ignored, a leading el/la/los/las/un/una/unos/unas ignored: "piso" = "el piso" = "Piso") over ALL her notes; a
  duplicate or a repeat within the batch is skipped and named with the note she has (`skip_duplicates: false` adds it
  anyway). **Search**: `esNoteMatches` / `esMatchRank` — every query word in the Spanish, the Chinese meaning or the
  English gloss; exact Spanish first.
- **Practice for today** (the simplest thing that shows in her daily study now): `es_study_today` →
  `POST /api/es/study-today` → ⚡ bumps (`services/study-bumps.ts`, source `mcp`): `review` = a whole-note bump
  (`planned`: its new cards over the budget, due cards first, one early review), `speaking` = a card-level bump of the
  中文 → 西语 card (`meaning_to_hanzi`). ≤ 50 notes a call. Full homework (assignments, due dates) is not in this —
  out of scope for now.
- **The app** syncs `GET /api/me/bumps` on every sync (stored in EsPrefs, so it works offline; a server without it
  never fails the sync) and passes it to core `StudyQueue.build` (`bumps`) and `selectNext` (`bumpedCardIds`) — the
  Lab's queue: those cards lead today's session. The English gloss comes down with the notes (`NoteDto.english_gloss`)
  into the app's own table `es_note_glosses` (EsDatabase v2, `EsMigrations.MIGRATION_1_2`) and shows small under the
  Chinese meaning on the card back. Tests: `EsClaudeCardsTest`, `EsMigrationTest`, `EsEnglishGlossScreenshots`.
- Cost guard: `POST /api/es/notes/batch` is in the **`ai`** group with `POST /api/es/notes`.
- Analytics (server): `es.cards_added { count, skipped, failed }`, `es.deck_created`, `es.study_today_set { kind, count, already }`.
- Worker tests: `services/__tests__/es-library-sqlite.test.ts`; MCP: `mcp-server/src/tools/es.test.ts`,
  `src/oauth/__tests__/oauth-flow.test.ts` ("the Spanish connector").

## Skipped jobs (the Chinese app's background work never touches Spanish notes)

| Job | How it is skipped |
|---|---|
| Sentence sets (with pinyin), word checks, AI word tags on create, card pictures, explanation polish | `createEsNote` never queues them |
| AI word tags backfill (the sync's hourly fill, MCP `backfill_word_tags`) | the sync calls it for zh accounts only, and its note queries add `zhDeckOwnerSql` (`services/es/scope.ts`) |
| The stored-clip audio backfill (Mandarin voices) | `services/tts/backfill.ts` `KIND_SQL` adds `zhDeckOwnerSql`: es notes are never picked, so a Spanish clip is never "upgraded" to Mandarin |
| Pinyin check (lessons / readers), Real voices indexing, char / word dictionary, Claude chats | es accounts cannot reach those routes (allowlist) |
| Sentence pinyin repair (hourly) | harmless: an es note's only sentence row is its card row, whose pinyin is never rewritten |
| Tutor relationships, the Claude tutor relationship, pending invitations at sign-in | the callback runs them for zh sign-ins only |
| The tutor's recording check ("Needs your ear": Mandarin transcription + Azure zh-CN score) | `POST /api/audio/upload` queues it for zh accounts only |

## Audio

Every Spanish clip is **Azure es-ES neural** (`shared/es/voices.ts`): **Elvira** (default), **Álvaro**,
**Ximena** — through `callProviderTTS` (Azure's TtsLimiter slot), SSML `xml:lang="es-ES"`, rate 0.9.
MiniMax (the house voice is Mandarin) and Google are not used for Spanish. Clips are stored like any
note clip (`generated/<noteId>_x.mp3`) by `ensureClip` with a Spanish `TtsFn` (`services/es/tts.ts`).
Needs `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` (already optional worker secrets); without them the
clip fails and the note keeps working without audio.

Voice samples: R2 `es-voice-samples/v1/<voice>.mp3` (in `STORAGE_PREFIXES`, protected; NOT served by `/api/audio/*`),
served — public, one fixed line, nobody's data — by **`GET /api/es-voice-samples/<voice>.mp3`** (`routes/es/samples.ts`,
mounted before the auth middleware; only the three voice ids, `applyStoredFileHeaders`).

## Queue

**`es-jobs`** (binding `ES_JOBS`; `wrangler.toml` + deploy.yml "Ensure Queues Exist"):
`{ kind: 'note_audio', note_id, force? }` → the word clip, then the sentence clip, in the account's
voice (`services/es/jobs.ts`). Rate-limited → retried after the limiter's wait (≤ 20 attempts); a
gone / zh note is dropped. Handled first in `handleQueueBatch`, apart from every zh queue.

## Speech

`POST /api/transcribe/live` gives an es account a Soniox session with `language_hints: ['es', 'zh']`
(she code-switches); `POST /api/transcribe` (upload) uses Whisper told Spanish, then Soniox hinted
Spanish; the Mandarin-prompted Gemini fallback is not used for Spanish.

## Cost guard and analytics

`POST /api/es/notes` is in the **`ai`** cost group and `GET /api/es/voices/samples` (TTS the first time) in
the **`tts`** group (`costGroupFor`, tested).

Analytics: wave 1 records the existing server event **`server.content_created { kind: 'note', count: 1,
via: 'es' }`** for every Spanish note. The `es.*` catalogue events (and an `es-android` platform) are
NOT in this PR: the catalogue is parity-tested against the Lab's `AnalyticsEvents.kt`, so they land
together with the Android app (add both lines in one PR). Suggested:
`'es.account_created': ['invited']` (server), `'es.note_created': ['filled']` (server), and the app's
own client events; area `'es'`; platform `'es-android'`.

## Admin page (web)

The web Admin page lists es invites and es access requests with a **"Spanish app"** badge; an es invite has no
link (`url: null`), so its row shows no link / QR / Copy — only "signs in from the Spanish app with that Google
account". The ntfy access-request alert names the app.

## Code map

- `shared/es/` — `app.ts` (AppId, `appOf`), `standard.ts` (card standard), `voices.ts` (voices, Soniox hints)
- `worker/src/db/migrations/0172_es_accounts.sql`
- `worker/src/services/google-sign-in.ts` — the callback's account decision, per app
- `worker/src/services/es/` — `app-guard.ts` (allowlist), `scope.ts` (zh-only SQL), `tts.ts`, `jobs.ts`, `fill.ts`
- `worker/src/services/content/es-notes.ts` — `createEsNote`
- `worker/src/routes/es/index.ts` — `/api/es/*`; `routes/es/library.ts` — her library (decks, notes, batch, study today)
- `worker/src/services/content/es-library.ts` — decks / list / batch add / study today; `shared/es/match.ts` — search + duplicates
- `worker/src/db/migrations/0176_es_note_english.sql` — `notes.english_gloss`
- `mcp-server/src/es-server.ts`, `mcp-server/src/tools/es.ts` — the Spanish connector (`/es/mcp`)
- Tests: `worker/src/services/__tests__/es-accounts-sqlite.test.ts`, `es-jobs-sqlite.test.ts`, `shared/es/standard.test.ts`

## Not in wave 1

Editing / deleting Spanish notes from the app (zh note routes are not on the allowlist; add es
versions), the `es.*` analytics events, a web version, the v1 features ("What I couldn't say", reverse
speaking cards, AI voice role-play).
