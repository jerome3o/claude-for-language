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
- **Duplicates**: `shared/es/match.ts` — `EsDuplicateIndex` over ALL her notes: case and accents ignored, ñ kept,
  ¿¡ and end punctuation ignored; a leading article counts by gender and number only (el = un, la = una, los = unos,
  las = unas; "el piso" = "Un piso"), never el = la ("el capital" ≠ "la capital", "el cometa" ≠ "la cometa"); a note
  without an article matches either ("piso" = "el piso"). A duplicate or a repeat within the batch is skipped and
  named with the note she has (`skip_duplicates: false` adds it anyway).
- **Length caps** (HARD, `ES_FIELD_MAX` in `shared/es/standard.ts`, every write path): spanish ≤ 300, meaning ≤ 300
  (a capture's note carries her whole sentence, `CAPTURE_MAX_CHARS`), english ≤ 120, explanation ≤ 2000, sentence ≤ 300,
  its translation ≤ 300 characters. **Search**: `esNoteMatches` / `esMatchRank` — every query word in the Spanish, the Chinese meaning or the
  English gloss; exact Spanish first.
- **Practice for today** (the simplest thing that shows in her daily study now): `es_study_today` →
  `POST /api/es/study-today` → ⚡ bumps (`services/study-bumps.ts`, source `mcp`): `review` = a whole-note bump
  (`planned`: its new cards over the budget, due cards first, one early review), `speaking` = a card-level bump of the
  中文 → 西语 card (`meaning_to_hanzi`). ≤ 50 notes a call. Full homework (assignments, due dates) is not in this —
  out of scope for now.
- **The app** keeps the server's bumps (`EsBumps`, synced every time, offline after) and passes them to core
  `StudyQueue.build` (`bumps`) and `EsStudySession` → `selectNext` (`bumpedCardIds`) — the Lab's queue: those cards
  lead today's session. The English gloss comes down with the notes (`NoteDto.english_gloss`)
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
voice (`services/es/jobs.ts`); `{ kind: 'capture', capture_id }` → 「我没说出口的话」(below). Rate-limited → retried after the limiter's wait (≤ 20 attempts); a
gone / zh note is dropped. Handled first in `handleQueueBatch`, apart from every zh queue.

## Speech

`POST /api/transcribe/live` gives an es account a Soniox session with `language_hints: ['es', 'zh']`
(she code-switches); `POST /api/transcribe` (upload) uses Whisper told Spanish, then Soniox hinted
Spanish; the Mandarin-prompted Gemini fallback is not used for Spanish.

## 口语卡片 — speaking cards (wave 2)

The Chinese → Spanish card (`meaning_to_hanzi` on an es note: front = the Chinese meaning / situation, e.g.
「告诉医生你喉咙痛了三天」) is a **speaking card** in the app — in the normal session, and in its own sitting from
首页 → 口语卡片 (today's queue — the same `StudyQueue.build` — with only these cards; `speakingQueue` in
`es/ui/StudyRoute.kt`; a brand-new word's speaking card comes there only when it is that note's lead card — the
word is introduced in the normal session first; Home's count is the same filter). Full sentences and chunks
(¿Me podría decir…?, Es que…) are ordinary notes.

1. **🎤 开始说** → she says it in Spanish; her words appear as she speaks (Soniox live, `POST /api/transcribe/live`;
   the speaking card sends the hints **`['es']` only** in its config frame — with an A2 accent a `zh` hint can turn
   Spanish words into Chinese; other screens keep the server's `['es', 'zh']`). **⏹ 说完了** → the take's words: the live text, else the take uploaded to
   `POST /api/transcribe` (Whisper told Spanish, then Soniox). No new server route; both are on the es allowlist and
   in their existing cost-guard group.
2. The card turns: **听到你说的** (what we heard — never presented as the verdict) lined up word by word with the model answer — `shared/es/answer.ts`
   (`checkEsAnswer`; Kotlin port `android-lab/core/…/core/es/EsAnswer.kt`, parity-tested by
   `parity/fixtures/es-answer.ts` → `EsAnswerParityTest`). Deterministic: capitals, punctuation, ¿ ¡ « », filler
   sounds (eh, mmm) never matter; numbers and times written as digits are read as words (`esExpandNumbers`: "tengo
   32 años" = "treinta y dos", 250 = doscientos cincuenta / doscientas, 2026 = dos mil veintiséis, "10:30" = diez y
   media / diez treinta, "2:45" = tres menos cuarto — of the readings, the one that fits the other side). Only a
   written accent that doesn't change the sound (que / qué, tu / tú, el / él, si / sí, donde / dónde …,
   `ES_STRESS_NEUTRAL`) is status `accent`, with a separate "注意重音符号：dónde（不是 donde）" note; **ñ is its own
   letter** (año ≠ ano) and an accent that moves the stress (llegue / llegué, papa / papá, esta / está, dias / días)
   is another word. Words are aligned by an edit distance (a slip like duele / duelen lines up; else missing +
   extra); at most 200 words a side. Verdict: right / accent / close (≤ a quarter of the words off and at least half
   right) / wrong / empty.
3. **▶ 标准发音** (the card's es-ES clip, offline cache) and **▶ 我的录音** (her take) to compare; **🎤 再说一次**.
4. She rates herself: two big buttons **卡住了** (Again) / **会了** (Good), **更多** → 困难 / 简单 — ordinary review
   events (FSRS replay, `:core`). The rating buttons wait while a take records or is transcribed. Her transcript
   rides on the event's `user_answer` (≤ 500 chars, never cutting an emoji). The take itself stays on the phone
   (the recorder's cache, newest 10); it reaches the server only when the live stream gave nothing, to be
   transcribed by `POST /api/transcribe`, and is never stored on the server.

**Takes never run away.** Leaving the app mid-take (Home, a call, another app: `LifecycleEventEffect(ON_STOP)`)
throws the take away — microphone closed, live socket closed. A take ends by itself after a minute
(`EsRecorder.MAX_TAKE_MS`: the microphone closes, `onLimit` → the card turns as if she tapped 说完了). A quiet take
(loudest sample < `SILENCE_PEAK`, ≈ −34 dBFS) or a live stream that heard no words is `EsTranscript.Silent` —
"没听到你说的话", **never uploaded** (Whisper invents text on silence: "Gracias por ver el vídeo"). A live key that
arrives after Stop gave up never opens a socket (`EsDeferredLiveStream.finish` aborts).

**Transcription is a hint, not a grade.** A speech recogniser tends to "fix" a learner's mistakes into the likely
sentence (a wrong ending heard as the right one), and the accents it writes are its own. So the card (a) labels the
line 听到你说的 and always shows a caveat ("语音识别有时会把口音“纠正”成标准说法，结果仅供参考"); (b) keeps ▶ 我的录音
beside ▶ 标准发音 so she judges by ear; (c) marks every word Soniox was unsure of (per-token `confidence` < 0.6, a word =
its least sure token; `EsSoniox.unclearWords`) as **听得不太清楚** — muted italic on a tint, neither right nor wrong — and
when every difference is such a word the headline is "有的词没听清楚" instead of a verdict (`offOnlyWhereUnclear`). The
upload path (Whisper) has no confidence, so nothing is marked there. Her self-rating (会了 / 卡住了) is the decision;
the check never rates for her.

Offline: the take is recorded and kept; the card says it can't transcribe now and offers ▶ 我的录音 to compare by
ear, and 重试 once online. No microphone permission / it can't open: a message (refused for good: 去设置 opens the app's
system settings), and 不录音，直接看答案 still turns the card. **`es/audio/EsRecorder.kt`** (record 16 kHz PCM → WAV + Soniox live + the upload fallback + playback;
`rememberMicPermission`) is the app's one microphone helper, shared with 「我没说出口的话」 and 情景对话.

Analytics: `es.speaking_take { via (live | upload | offline | failed | signed_out | silent), verdict, duration_ms,
live_error }`, `es.speaking_play { which }`, `es.mic_permission { granted }`, and `mode` (all | speaking) on
`es.study_start` / `es.study_end` (+ the existing `es.card_rated`).

## 情景对话 voice role-play (wave 2)

She practises **speaking** in scenes of her life in Spain: Claude plays the other person, in Castilian Spanish,
and its line is **spoken** in her es-ES voice. Push-to-talk; nothing interrupts or corrects her during the
conversation; "结束" gives her the corrections, each one a tap away from becoming a speaking card.

**Scenarios** (`shared/es/roleplay.ts` `ES_ROLEPLAY_SCENARIOS`; the app's copy in `RolePlayStrings.kt`, checked
against it by `RolePlaySessionTest`): centro de salud (appointment with her médico de cabecera) · cita previa by
phone (TIE) · empadronamiento at the ayuntamiento · gestoría (la renta) · the landlord (a broken water heater) ·
the supermarket deli counter · the pharmacy · **自定义** (her own situation in ≤ 200 characters, Chinese is fine).
Each has the scene, who Claude plays, who she plays and her goal. **Level** A2 (short, simple sentences; its
clip at rate 0.85) or B1 (natural everyday Spain speech; rate 1.0).

**One turn** (`POST /api/es/roleplay/:id/turns`, synchronous — the line and its audio in ONE response):

1. The phone records while Soniox transcribes live (the shared `EsRecorder`, hinted **Spanish only** here — see
   "Transcription" below; the upload path when live gives nothing). Her words are ready when she lets go and
   are shown for **1.5 s** ("我们听到你说：…", `RolePlaySession.REVIEW_MS`): **重说** (or holding the button
   again) re-records the turn, **发送** sends it at once, otherwise it goes by itself.
2. The worker runs ONE Claude turn through the claude-agent harness — context **`es_roleplay`**
   (`services/claude-agent/contexts/es-roleplay.ts`): `MODEL_POLICY.es_roleplay` (Sonnet, thinking off,
   `max_tokens` 300), **no tools** (one round, in character), the persona `ES_ROLEPLAY_SYSTEM_PROMPT` (static,
   cached: Spanish only, Spain vocabulary, 1–3 short sentences, **never correct her**, understand ASR slips and
   Chinese words and carry on), the learner block = a daily sample of the Spanish words / phrases she studies
   (cached), the scene + level in the context block (per thread). ≤ 4 cache breakpoints (tested). A spoken
   line must come fast: its own Anthropic client (20 s timeout, one SDK retry). `cleanEsRolePlayReply` strips
   stage directions / Markdown before the voice reads it.
3. Her es-ES voice (`users.es_voice`, as in `GET /api/es/me`) speaks it: `callProviderTTS` (Azure, the
   TtsLimiter slot at **interactive** priority, ≤ 6 s wait) — `services/es/roleplay/speech.ts`. Nothing is
   stored: the MP3 goes back base64 in the JSON and the phone keeps it for ▶ again. A clip that can't be made
   (busy / not configured) → `audio: null` + `audio_error`; the line still shows ("对方的声音暂时不可用").
4. Her line + Claude's line are stored in one batch (an ordinary Claude thread: `coach_conversations.context_kind
   = 'es_roleplay'`, `source = 'es_roleplay'`; all SQL in `claude-agent/store.ts` `appendEsRolePlayTurn`),
   race-safe: her row is inserted only while the thread is open and under the 30-turn cap (checked IN the
   INSERT), OR IGNORE on her `client_id`; Claude's row (id `<her id>:reply`) only when hers was inserted. Two
   requests with the same `client_id` store ONE pair and both get it back. The opening line has the
   deterministic id `<thread>:open` (two racing starts keep one). A start whose opening line failed leaves an
   empty thread that her list hides (a retry with the same `client_id` reuses it).

**Latency** (estimate, good connection in Spain): live transcript ready at release (≤ 0.5 s for Soniox's final
words) → request + D1 ≈ 0.1–0.2 s → Claude ≈ 1–2 s (≈ 40–60 output tokens, no thinking, one round) → Azure
≈ 0.3–0.8 s → the voice starts **≈ 2–3.5 s** after the turn is sent — after she taps 发送, or 1.5 s later
when she lets the heard text go by itself (≈ 3.5–5 s from letting go of the button). `es.roleplay_turn.wait_ms` measures it on
the phone (release → the clip playing); `server.claude_turn { surface: 'es_roleplay' }` the model part.

**Transcription — and its limits.** Speech recognition of an A2 accent is the weak link, so:
- Soniox is hinted **`['es']` only** in a role-play (`EsRecorder(languageHints = ['es'])`): a `zh` hint can flip a
  weak accent into Chinese. A Chinese word she drops in comes out Spanish-ish; Claude carries on in role.
- She sees what was heard before it is sent (above) and under every turn ("你说的"), so she can tell when it
  misheard. Words Soniox gave a **low confidence** (< 0.6 — the recorder's `EsTranscript.Text.unclear`, mapped back to
  her words) are underlined ("划线的词可能没听准") and sent with the turn (`unsure`, stored on her message's `meta`).
- The summary treats those spans — and anything that could be a recognition error — cautiously: such an item
  starts "我们听到的是「…」" instead of calling it her mistake, and an item resting only on an unsure word is
  better left out. It can still be wrong: what was misheard and never re-recorded may be "corrected".
- The upload fallback (no live key / live failed) gives no confidences, so nothing is underlined then.

**Cost per turn** (estimate): Sonnet ≈ 1.5–3k input + ~50 output tokens ≈ $0.004–0.007 (less once the tail is
cached), Azure neural ≈ 100 characters ≈ $0.0016 → **≈ $0.006–0.009 a turn**; "结束" ≈ $0.01–0.02.

**结束** (`POST /api/es/roleplay/:id/end`, `services/es/roleplay/summary.ts`): one `structuredCall` (forced tool
`write_roleplay_feedback`, thinking off, validated, retried with the reason, the last attempt on Haiku) over the
transcript → `{ overall, corrections: [{ said, better, meaning, why, tag }] }` (`tag`: the error taxonomy, wave 3 — recorded
in `es_corrections` for 我的常见错误) — the overall line, meaning and why in
Chinese; `said` = '' for a useful phrase she didn't use. `validateEsRolePlaySummary` makes every `better` a text
the Spanish card standard accepts, so **"＋ 加成口语卡片"** (`POST /api/es/notes { spanish: better, meaning,
explanation: why }` — Claude writes the example sentence) never fails on it.
"＋ 加成口语卡片" is `POST /api/es/roleplay/:id/corrections/:i/card` (`services/es/roleplay/card.ts`, the same steps
as `POST /api/es/notes`): the correction is CLAIMED first (a marker row `<thread>:card:<i>`, OR IGNORE), so a
double tap or a retry after a lost answer never makes two notes; a failure releases the claim. `GET …/:id` and
`…/end` return `added: [i…]`. The card's explanation drops a leading "我们听到的是「…」". Stored once (a message with
`content_type = 'es_roleplay_summary'`, a deterministic id), the thread then `read_only` (a later turn → 409
`ended`). She said nothing → a fixed Chinese line, no model call. Claude memory never summarizes these threads
(`threadsNeedingSummary` skips `es_roleplay`).

**Endpoints** (`routes/es/roleplay.ts`, under the es-only `/api/es` gate; every thread scoped to its owner):
`GET /api/es/roleplay` (her conversations) · `POST /api/es/roleplay { scenario_id, level?, custom?, client_id? }`
→ 201 + Claude's opening line + audio · `GET /api/es/roleplay/:id` (lines + summary) · `POST …/:id/turns
{ text, client_id? }` · `POST …/:id/end` · `DELETE …/:id`. Errors: 400 `{ code }`, 404, 409 `ended` / `too_long`
(30 turns), 503 `{ retryable }` / 502. Cost guard: the three POSTs are in the **`ai`** group.

**E2E stand-ins** (checked first under `E2E_TEST_MODE`): the model (`fakeEsRolePlayClient`, scripted lines), the
voice (a silent MP3), the summary (`fakeEsRolePlaySummary`).

**The app** (`es-app/…/es/ui/roleplay/`): Home's 💬 情景对话 tile → the scenario list (level A2 / B1, 自定义,
以前的对话 — a conversation left half-way can be continued) → the conversation: bubbles (▶ 再听一遍 on Claude's
lines), a big **按住说话** button (hold, speak, let go; her words appear while she speaks; a tap shorter than
0.4 s sends nothing and says how), "结束" → 对话反馈 with "＋ 加成口语卡片" on each item (✓ 已加成卡片 /
添加失败，再试一次). `RolePlaySession` is the state machine (pure Kotlin, unit-tested): every failure is a calm
Chinese notice with "再试一次" (the same `client_id`), offline is said plainly ("情景对话需要联网…") and nothing
crashes. Analytics: `es.roleplay_start` / `_turn` / `_end` / `_card_added`.

**Failures, leaving, the background** (`RolePlaySession.classify`): a connection / busy-server failure → her line
stays and NOTHING new is recorded until **再试一次** (same `client_id`) or **重说** (the line dropped and, when the
answer may have been lost, the conversation re-read from `GET …/:id`); a refusal is never retried — 400
`too_long_text` "这段话太长了，分两次说吧" (and the app never sends more than 600 characters), 409 `ended` / `too_long`,
503 `retryable: false` "AI 现在用不了", 429 "说得太快了". Each conversation has its own coroutine job: leaving it
(back) cancels the review timer, any call in flight and the voice — nothing it started sends, plays or lands
afterwards. The app going to the background (ON_STOP) throws a take away, stops the voice and the review's
auto-send. A take stops by itself after 60 s (`EsRecorder.onLimit`). A silent take (`EsTranscript.Silent`) means
nothing was heard — it is never uploaded (Whisper invents words on silence); an uploaded transcript is never sent
by itself (发送).

## 跟读 shadowing (wave 3)

She hears a sentence of **her own cards**, says it right after the voice, then compares her take with the original.
For a learner whose listening is good this is the fastest way to get the words out. Home → 练习 → **🎧 跟读** (with
the number of sentences she has).

**Which sentences** (`shared/es/shadow.ts`, Kotlin port core `es/EsShadow.kt`, parity-tested by
`parity/fixtures/es-shadow.ts` → `EsShadowParityTest`): a note's example sentence (`sentence_clue` with its clip) or a
note that is itself a sentence / longer phrase (3–30 words, with its clip); the same text twice is kept once. A
sitting has 8 (`ES_SHADOW_SET_SIZE`), in this order: what she marked **还要练** (longest ago first) → sentences of words
she has already studied (a card past new) that she hasn't shadowed → shadowed before today (oldest first) → words she
hasn't met yet → what she already did today. Notes newest first, so what she is learning now comes early.

**One sentence** (`es-app/…/es/ui/shadow/`): the Spanish (and its Chinese; **隐藏文字** hides the text until she has
said it) · **0.75× / 1×** (MediaPlayer `PlaybackParams`: slower, same pitch) · **▶ 听一遍再跟读** plays the clip and
then opens the microphone by itself (▶ 只听 / 🎤 直接跟读 too) · ⏹ 说完了 → **对比一下**: what we heard lined up with the
sentence (the speaking card's Spanish answer check `checkEsAnswer` and its marks, with the same "仅供参考" caveat and
unsure words) · **▶ 原声**, **▶ 我的**, **▶ 连着听** (the original at her speed, a short pause, then her take) ·
🎤 再跟读一次 · her own rating **还要练 / 跟上了** → the next one; at the end "再来一组".

Recording is the shared `EsRecorder` (Soniox live, Spanish-only hints, the upload fallback, silence never uploaded,
thrown away on ON_STOP). **Offline**: the clips are on the phone (every sync downloads `sentence_clue_audio_url` too),
the take is recorded, and the card says it can't hear the words now — compare by ear (重试 transcribes later).
Ratings, the speed and the text toggle stay **on the phone** (`ShadowStore`, `filesDir/es-shadow.json`, cleared with
the account): practice, not review events — nothing is uploaded and FSRS never sees it. No server route.

## 动词变位 spoken conjugation drills (wave 3)

Given a Chinese sentence + the verb + the tense — 「昨天我去了超市」· *ir* · 简单过去时 — she **says the Spanish
sentence** ("Ayer fui al supermercado.") against a timer. Short sentences, not isolated forms. Home → 练习 → **🔤 动词变位**.

**The engine** (`shared/es/conjugation.ts`, Kotlin port core `es/EsConjugation.kt`): deterministic, the six persons
(**vosotros included** — Castilian) of the **presente, pretérito indefinido, pretérito imperfecto, presente de
subjuntivo**. Regular -ar / -er / -ir + the irregularities of `ES_VERBS` (~95 common verbs): whole tenses (ser, ir,
estar, dar, ver, saber, haber, oír), stem changes (e→ie, o→ue, u→ue jugar, e→i; -ir verbs' small change in the
indefinido's él / ellos and the subjuntivo's nosotros / vosotros: durmió, sintamos), irregular yo forms that carry the
subjunctive (tengo → tenga), strong preterites (tuve, hice / hizo, dijeron), and the spelling rules that keep the
sound (busqué, llegué, empecé, cojo, elijo, sigo, conozco, conduzco, construyo, leyó / leíste). A verb outside the table
is conjugated as regular with those spelling rules; a reflexive verb carries its pronouns ("me levanté"). It also
names a form: `esIdentifyForm('ir', 'iba')` → imperfecto, yo / él — every accent counts there ("de" is never dé, "se" never sé).

**The drill sets** (`shared/es/drills.ts`, data): ⚖️ **简单过去时 vs 过去未完成时** (pairs: "ayer fui" / "de pequeña
iba", "lo supe ayer" / "no lo sabía" — FIRST), 📅 简单过去时, 🕰️ 过去未完成时, 🔁 现在时（不规则）, 🌱 **虚拟式现在时**
(marked 进阶, last). The contrast set shows the verb but **not the tense** (`hideTense`: choosing it is the exercise). 14–22 prompts each, every set drills vosotros; Spain usage (the indefinido only with ayer / la
semana pasada…, never "hoy / esta mañana", where Spain uses the perfecto). Each prompt is a template ("Ayer {v} al
supermercado.") filled by the engine, so every answer is the engine's form (tests check each answer passes the
Spanish card standard). The verb table and the sets are **generated** into core `es/EsConjugationData.kt`
(`android-lab/parity/gen-es-conjugation.ts`; `EsConjugationParityTest` fails when it is stale); the engine and the
check are ported by hand and parity-tested over every verb × tense and ~1,200 seeded takes
(`parity/fixtures/es-conjugation.ts`).

**The check** (`checkEsDrill`, Kotlin `EsDrills.check`): the Spanish answer check of her words against the answer,
**the verb form deciding** — `right` (form + sentence) / `verb_ok` (the form; the rest differs: counts as right) /
`no_pronoun` (a reflexive form without its pronoun — "Ayer levanté…": 差一点：少了「me」, not counted) / `other_form` (another
form of the same verb, named only on an exact match: "你说的「iba」是 过去未完成时 · 我/他") / `wrong` (the verb isn't there) /
`empty`. The form counts when one of her words IS it, or when the word lined up in its place differs only by a
stress-neutral accent (sé heard as "se"); a "se" elsewhere never does. An item may list other right phrasings (`alt`:
"estaba durmiendo" for "dormía"). Capitals and punctuation never matter; a stress-moving accent is another word (fue ≠ fui).

**A run** (`es-app/…/es/ui/drills/`; `DrillSession` is the pure state machine, unit-tested): the set shuffled; on each
prompt the microphone opens at once and the timer runs (**6 / 10 / 15 秒 / 不计时**, remembered); ⏹ 说完了 — or the
time runs out, and what she said so far is checked → a **ding** (right) or **buzz** (wrong), short tones made on the
phone (`DrillChime`, AudioTrack, offline) · 🔥 **连对** streak · the answer with its verb form marked, what we heard, the
form she said · **其实我说对了** when the recogniser got it wrong (it counts as right) · 🎤 再说一次 (practice: the first
answer is the score) · a whole sentence right moves on by itself after 1.6 s. At the end: the score, the best streak,
the sentences she missed and **再练错的**. Leaving the app (ON_STOP) throws the take away, and nothing restarts in the
background: the auto-advance and the next prompt's microphone wait until the app is on screen again (she taps 🎤 开始说);
跟读 likewise never plays a clip that finished downloading, or opens the microphone after one, while she is away. Per set her best streak and last score stay on the phone (`DrillStore`,
`filesDir/es-drills.json`, cleared with the account); nothing goes to the server.

**Offline — self-check**: without a connection (at the start, or a take that comes back offline / signed out), and
without microphone permission, she says it aloud, taps **看答案** (or the time runs out) and decides: **我说对了 / 没说对**.
A take that can't be transcribed once (failed) is self-checked for that prompt only.

## Cost guard and analytics

`POST /api/es/notes`, the role-play's `POST /api/es/roleplay`, `…/:id/turns`, `…/:id/end`, the monologue's
`POST /api/es/monologue`, `…/:id/retry`, `…/:id/corrections/:i/card` and `POST /api/es/errors/:tag/review` are in the **`ai`**
cost group and `GET /api/es/voices/samples` (TTS the first time) in the **`tts`** group (`costGroupFor`, tested).

跟读 and 动词变位 add no endpoint (transcription is the existing `/api/transcribe*`, in its group). Analytics:
`es.shadow_start { sentences }`, `es.shadow_take { via, verdict, duration_ms, speed }`, `es.shadow_play { which, speed }`,
`es.shadow_rated { rating }`, `es.shadow_end { practised, duration_ms }`, `es.drill_start { set, mode, timer }`,
`es.drill_answer { set, tense, result, ms, mode }`, `es.drill_end { set, answered, right, best_streak, duration_ms, done }`,
`es.drill_overruled { set, tense }` (其实我说对了).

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

## 「我没说出口的话」What I couldn't say (wave 2)

Her loop: she gets stuck in real life → notes it in her own words (Chinese) → it becomes a natural Castilian
Spanish sentence + a speaking card that comes first in her next session → next day the app asks whether she
used it. **A capture is her own words: only her account's `/api/es/captures` routes read or write it** (no
tutor view, no analytics text; deleted with the account by `delete-user.ts`).

**On the phone** (`android-lab/es-app`, `data/captures/`, `ui/capture/`):
- Home: **✍️ 记下没说出口的话** (one tap) → type in Chinese, or **🎤 用中文说** (MediaRecorder AAC 16 kHz mono →
  `POST /api/es/captures/transcribe`, Mandarin, the text lands in the field to edit). Offline, the recording is
  kept and goes up with the capture (the server transcribes it). `CaptureRecorder` is a minimal local recorder;
  it can move to the shared `EsRecorder` (live Soniox) once that lands.
- **保存** writes `CaptureStore` (a JSON file, atomic) at once — the offline outbox — then uploads in the background;
  `EsRepository.sync()` and `EsUploadWorker` upload what waits (new captures, ✓ marks, deletions) and refresh the
  list. 4xx = refused (kept with its reason until she deletes it); offline / 5xx / 429 = tried again later.
- The list **「我没说出口的话」**: ✓ count + 🔥 streak, **今天的新句子** (today's study day: the Spanish version with
  ▶ — the note's es-ES clip — and the Chinese explanation; "正在变成西语…" while es-jobs works, "等联网后上传"
  offline, "没成功 · 重试"), then earlier ones. While something is pending it refreshes every 5 s; a capture turning
  ready runs a sync (its note and bump come down).
- **今天用上了吗？** (Home + list): ready captures from the last 3 study days before today, not ticked — **✓ 用上了**
  (`PUT …/used`, stored) or **还没** (asked again the next study day; on the phone only). Count = every ✓; streak = study
  days in a row with a ✓, ending today (or yesterday until today has one). Rules: `CaptureRules.kt` (study day =
  core `StudyDay`, rollover hour).

**On the server** (migration **0175** `es_captures`; `routes/es/captures.ts`, `services/es/captures/`, `shared/es/captures.ts`):

| Route | |
|---|---|
| `GET /api/es/captures` | `{ captures: [{ id, text, source, captured_at, status, spanish, meaning, explanation, note_id, audio_url, used_at, error, updated_at }] newest first (≤ 300), used: [{ id, used_at }] }` — every ✓, uncapped (the count and the streak) |
| `POST /api/es/captures` | `{ id, text, source?, captured_at? }` JSON, or multipart with `audio` (no text: transcribed here, Mandarin) → 201 `{ capture }` (200 for an id already uploaded — a stuck one, pending > 10 min, is queued again; 409 for another account's id). Content-Length checked before reading; audio types allowlisted (415). Queues es-jobs `{ kind: 'capture', capture_id }` |
| `POST /api/es/captures/transcribe` | multipart `audio` → `{ text }` (the audio is never stored) |
| `PUT /api/es/captures/:id/used` | `{ used, used_at? }` → `{ capture }` |
| `POST /api/es/captures/:id/retry` | a failed or stuck (pending > 10 min) one → pending, queued again; Claude's answer is dropped when no note was made from it, so Claude is asked again |
| `DELETE /api/es/captures/:id` | her words go; the card made from them stays |

The **es-jobs `capture` job** (`captures/job.ts`): Claude (`structuredCall`, forced tool, thinking off, `SONNET_MODEL`,
validated against the Spanish card standard's HARD rules + ≤ 160 characters + a Chinese explanation; **E2E stand-in
checked first**) writes `spanish` (what a person in Spain would naturally say, A2–B1, tú / usted as the situation needs),
`meaning` (the speaking card's Chinese prompt) and `explanation` → `createEsNote` (the content service) in the deck
**"我没说出口的话"** (`decks.source_key = 'es-unsaid'`, made on first use at the TOP of her deck queue — study_priority max + 1; the queue runs from the highest down) → the note's
**`meaning_to_hanzi` card is bumped** (`addBumps`, card-level, `planned: true`, source `other`) → `ready`. Idempotent: a run
CLAIMS the row (`claimed_at`; a duplicate message finds it taken; released when the run ends, expires after 10 min),
the answer is saved before the note, the note id right after, and a re-run reuses a note already made from the same
answer in her captures deck. A retryable model failure comes back (30 s, 60 s), the 3rd run marks it `failed`
("没能生成西语说法，请点「重试」。"); a declined one fails at once; a crash outside the model call is released and re-run,
the 3rd one marks it failed — a capture never stays pending for good (and a stuck one, pending > 10 min, is offered
重试 in the app and re-queued by a re-upload). Logs carry fixed reason codes, never her words.

**The bump on the phone**: the es app now keeps the server's active bumps (`GET /api/me/bumps`, already on the es
allowlist; `data/EsBumps.kt`) and passes them to core `StudyQueue.build` — the bumped speaking card is in today's
queue over the daily budget and mixed early (the "⚡ Study it today" rule, shared/decks/bumps.ts), and leaves the
pocket as soon as it is rated (offline too).

Cost guard (`ai`): `POST /api/es/captures`, `/transcribe`, `/:id/retry`. Analytics: `es.capture_saved { source, offline }`,
`es.capture_used { days }`, `es.capture_play { result }`, server `es.capture_created { source }`,
`es.capture_processed { outcome, attempts }`. Tests: `services/__tests__/es-captures-sqlite.test.ts`, es-app
`CaptureRulesTest`, `CaptureStoreTest`, `EsRepositoryTest` (bump), `CaptureScreenshots`.

## 一分钟独白 one-minute monologue (wave 3)

One topic a day, she talks about it for about a minute, and gets back her mistakes with better phrasings (Chinese
explanations, each one tap from a speaking card) and a **fluency indicator computed deterministically** — never by a
model. Her recordings are **kept**, so she can hear last week against today.

**Topics** (`shared/es/monologue.ts` `ES_MONOLOGUE_TOPICS`: 28 everyday Spain-life prompts in Chinese + Spanish, A2 / B1 —
"Cuéntame tu fin de semana", "Háblame de tu barrio", "Cuéntame una vez que tuviste que hacer un trámite en España"…; the
app's copy in `ui/monologue/MonologueZh.kt`, checked by `MonologueRulesTest`). The day's topic = the list in turn, one per
**study day** (days since 1970-01-01 of her study day — rollover hour included — mod the list: `esMonologueTopicFor` /
`MonologueZh.topicFor`, the same rule); **换一个题目** moves to the next. It shows offline; Home's row shows it.

**On the phone** (`es-app/…/ui/monologue/`): 首页 → 🎙️ 一分钟独白 → today's topic → **🎤 开始说**: the shared `EsRecorder`
(Soniox live, hinted **Spanish only**, as in the role-play) with its cap raised to **75 s** for this screen
(`maxTakeMs = MonologueZh.MAX_MS`; the take then stops by itself as if she tapped ⏹), a clock, the meter and her words as
she speaks → **⏹ 说完了**. A take under 5 s ("说得太短了") or a quiet one (`EsTranscript.Silent`, "没听到你说的话") is not
sent. Otherwise the WAV moves out of the recorder's cache into `files/es-monologues/` (`MonologueStore`, the **outbox** —
offline on the train the take waits, "等联网后上传", and goes up the next time the screen opens online or from its row; the
newest 30 recordings stay on the phone for ▶ offline) and is uploaded with the live transcript and its unsure words. The
answer (≈ 10–30 s, "正在分析…") opens **独白反馈**: the fluency card (**词/分钟** large, **停顿**, **填充词**, words, length,
longest pause), ▶ 我的录音, Claude's overall line, the corrections (你说的 → 更好的说法, meaning, why, the error-type chip,
**＋ 加成口语卡片**), and **我们听到你说** (the transcript, unsure words underlined, the "仅供参考" caveat). Under the topic:
**语速变化** (bars of words per minute, newest right), **听听进步** (▶ 上周 / ▶ 最近: her latest analysed monologue and the newest
one at least six days older — "比一周前每分钟多说 N 个词 🎉"), and **以前的独白** (date · wpm · pauses; tap → its feedback; an
older recording is downloaded with her session to play). 删除这段录音 deletes it (server + phone; cards made from it stay).
Leaving the app mid-take throws the take away (ON_STOP).

**Fluency, deterministic** (`shared/es/monologue.ts`, computed by the worker from the uploaded WAV + the transcript, tested):
- **words** = her words without fillers; **fillers** = filler sounds and phrases (eh, em, mmm, ah, uh, o sea, 嗯, 呃, 那个,
  就是) — words that are also real words (pues, bueno, este) are never counted;
- **pauses** from the recording's loudness: 50 ms frames, a frame is silent under max(≈ −34 dBFS, 12 % of her speaking level
  = the 90th percentile of the frames' peaks); from her first loud frame to her last (`speech_ms`), every silent run
  ≥ **0.7 s** is a pause (count, longest, share of the time);
- **wpm** = words ÷ `speech_ms` (pauses included: speech rate), null under 3 s; when the loud part is under 40 % of the take
  (a quiet microphone) the take's length is used instead, never a wild number.
The model never sees or writes these numbers (its prompt says the app measures fluency itself).

**On the server** (migration **0177** `es_monologues`; `routes/es/monologue.ts`, `services/es/monologue/`):

| Route | |
|---|---|
| `GET /api/es/monologue` | her monologues newest first (≤ 200): `{ id, topic_id, study_day, recorded_at, duration_ms, status, error, fluency, corrections, has_audio }` |
| `POST /api/es/monologue` | multipart `id, topic_id, study_day, recorded_at, duration_ms, transcript?, unsure?` (JSON array) + `audio` → **201 `{ monologue }`** analysed (200 for an id already analysed; 202 while another request analyses it; 503 / 502 `{ error, retryable, monologue }` — the recording is kept, 重试). Content-Length checked first (≤ 4 MB); only the recorder's **16-bit PCM WAV** (sniffed from the bytes, sample rate 8–48 kHz; 415 otherwise), its length read from the WAV: ≤ 80 s (413) and within max(2 s, 10 %) of `duration_ms` (400 `bad_duration`); 409 for another account's id (the recording just stored is removed again, as when the insert fails) |
| `GET /api/es/monologue/:id` | the detail: + `transcript`, `unsure`, `feedback`, `added` (corrections made into cards) |
| `GET /api/es/monologue/:id/audio` | her recording (`applyStoredFileHeaders`), **owner only** (another account gets 404) |
| `POST /api/es/monologue/:id/retry` | a failed (or stuck) one analysed again (what was heard and the fluency are kept: only Claude is asked again) |
| `POST /api/es/monologue/:id/corrections/:i/card` | "＋ 加成口语卡片": 201 `{ note_id, deck }` / 200 `{ note_id, already: true }` — claimed on its `es_corrections` row (a double tap never makes two notes), the role-play's `makeCorrectionCard` |
| `DELETE /api/es/monologue/:id` | the recording (R2) and its corrections go; cards made from it stay |

**One analysis** (`analyze.ts`, in the upload request — one model call of ≈ 10–30 s, like the role-play's 结束): the row is
CLAIMED first (`claimed_at` + a `claim_token`, 5 min — longer than the worst run; the row shows `pending` again), so a double
upload never asks Claude twice, and every write of the run (what was heard, failed, and — in ONE `db.batch` — its corrections
+ ready) applies only while it still holds the claim: a run whose claim was taken over, or whose monologue was deleted
meanwhile, writes nothing → (1) the transcript: the phone's live text,
else the stored recording transcribed here (`takeProviders(env, 'es')`: Whisper told Spanish, then Soniox) → (2) the fluency
→ both saved before the model call → (3) Claude's feedback (`feedback.ts`: `structuredCall`, forced tool
`write_monologue_feedback`, thinking off, `SONNET_MODEL`, two attempts of ≤ 45 s and no SDK retry, validated — every `better` a Spanish card text, a Chinese `why`,
each item **tagged** — retried with the reason, the last attempt on Haiku; the same "我们听到的是「…」" caution for unsure or
maybe-misheard spans as the role-play) → its corrections recorded in `es_corrections` (dated when she spoke) → ready. Nothing
heard → a fixed Chinese line, no model call. Failures: 503 retryable / 502 declined, the row `failed` with a Chinese `error`.
The phone waits up to 180 s for this answer (its upload / 重试 use a longer read timeout than the app's 60 s); a phone whose
answer was lost simply uploads the same id again and gets the stored result (or 202). The outbox lets a take go only when the
answer carries the monologue (2xx, or the route's own 502 / 503 with its body): a 429 from the cost guard or a bodiless 5xx
means nothing was stored, so the take stays on the phone and goes up again.

**R2**: `es-monologue/<user>/<id>.wav` — person-made, never collected, in **both registries**: `STORAGE_PREFIXES`
(`referencedBy: es_monologues.audio_key`) and `shared/media/access.ts` `OWN_ROUTE_MEDIA_PREFIXES` (`GET /api/audio/*` never
serves it; only its own owner-only route does). Deleted with the account (`delete-user.ts` lists its keys) and by DELETE.

**Cost per monologue** (estimate): Soniox live ≈ 75 s ≈ $0.003 (when live gave nothing, a transcription here instead:
Whisper on Workers AI, ≈ free); Claude Sonnet ≈ 1.5k input + ≈ 600–900 output tokens ≈ **$0.012–0.018**; R2 ≈ 2.4 MB a
recording (≈ 0.9 GB a year at one a day, ≈ $0.01 a month). **≈ $0.015–0.02 a monologue.** Each "＋ 加成口语卡片" ≈ $0.003
(the example sentence) + its es-ES clips.

**E2E stand-ins** (checked first under `E2E_TEST_MODE`): the transcription (`FAKE_MONOLOGUE_TRANSCRIPT`) and the feedback
(`fakeEsMonologueFeedback`). Analytics: `es.monologue_take { duration_ms, via, result }`, `es.monologue_feedback { result,
corrections, wpm, pauses }`, `es.monologue_play { which, result }`, `es.monologue_card_added { ok }`, server
`es.monologue_analyzed { outcome, corrections, transcribed }`. Cost guard (`ai`): `POST /api/es/monologue`, `/:id/retry`,
`/:id/corrections/:i/card`.

## 我的常见错误 error tracking (wave 3)

**One taxonomy** — `shared/es/errors.ts` `ES_ERROR_TYPES` (the app's copy `ui/errors/ErrorsZh.kt`, checked by
`MonologueRulesTest`): the mistakes typical of a Chinese speaker — **ser_estar**, **por_para**, **articles** (Chinese has
none), **gender_agreement** (noun gender, article / adjective agreement) — plus **verb_tense** (tense, mood, conjugation) and
**preposition**, and **other** (word choice, unnatural phrasing, a useful phrase she didn't use). Each has a Chinese title
and a one-line "why it is hard" for her.

**Tagging**: the role-play's 结束 summary and the monologue's feedback ask Claude for a `tag` on every correction (an enum in
the tool schema, `ES_ERROR_TAG_GUIDE`); `validateEsRolePlaySummary` keeps it (unknown or missing → `other`, so summaries made
before tags still read). After 结束 / an analysis, the corrections are stored once in **`es_corrections`** (migration 0177;
deterministic ids). A correction **counts** as her mistake only when her words were there, it is not a maybe-misheard
"我们听到的是…" item, and its `said` is really in what she said (her transcript / her role-play lines, compared without case or
punctuation: never a model's paraphrase) — `countsAsEsMistake`; a recognition error is never counted against her. Not tagged: 「我没说出口的话」
captures (what she could not say is not a mistake) and speaking-card takes (no model call there).

**Counts over time**: `GET /api/es/errors` → `{ types: [{ tag, total, recent, weekly: [8 numbers, oldest first],
with_cards }], total, weeks }` (7-day windows ending now, `esWeeklyCounts`); `GET /api/es/errors/:tag` → her sentences of
that kind, newest first (≤ 50; 404 for a tag that isn't ours).

**专项练习** (`POST /api/es/errors/:tag/review` → `{ note_ids, made, failed }`, `services/es/errors/review.ts`): her newest
counted mistakes of that kind (≤ `ES_FOCUS_REVIEW_MAX` = 8, one per distinct `better`) as speaking cards — a card already
made (role-play or monologue "＋ 加成口语卡片", an earlier practice) is reused, the others are made now (claimed one by one;
`makeCorrectionCard` with `fill: false`: no model call — the speaking card needs only the Spanish, its meaning and the why);
a card she deleted is never made again; a role-play correction is also claimed in the role-play's own store, so its
"＋ 加成口语卡片" never makes a second card — and their **speaking cards are bumped to today with the existing bumps**
(`addBumps`, card-level `meaning_to_hanzi`, `planned`, source `other`: the same "⚡ Study it today" pocket 「我没说出口的话」
uses; a new bump id per practice, so practising the same kind again re-opens a bump she already finished). **No new scheduler**: the phone syncs (the notes and bumps come down) and opens a speaking-only sitting of just those
notes (`StudyRoute(speakingOnly = true, onlyNoteIds = …)`); ratings are ordinary review events and FSRS takes it from there.
Cost guard (`ai`): `POST /api/es/errors/:tag/review`.

**On the phone** (`es-app/…/ui/errors/`): 首页 → 🧩 我的常见错误 → the kinds, most frequent first (emoji, title, "共 N 次 · 这周
M 次", 8 weekly bars) → one kind: its Chinese explanation, the weekly bars, **🎯 开始专项练习** ("用你说错的句子做口语卡片，最多 8
张，今天就练") and her sentences (source chip 情景对话 / 一分钟独白, date, 你说的 → 更好的说法, meaning, why, ✓ 已有口语卡片).
Online only (a calm "需要联网" otherwise). Analytics: `es.errors_view { total, types }`, `es.errors_review { tag, cards, result }`.

## Code map

- `shared/es/` — `app.ts` (AppId, `appOf`), `standard.ts` (card standard), `voices.ts` (voices, Soniox hints), `answer.ts` (the speaking card's answer check, ported to core `es/EsAnswer.kt`),
  `roleplay.ts` (情景对话: scenarios, levels, request / summary checks), `shadow.ts` (跟读: which sentences, the order),
  `conjugation.ts` (动词变位's engine), `drills.ts` (the drill sets + the verb-focused check) — ported to core `es/EsShadow.kt`,
  `EsConjugation.kt`, `EsDrills.kt` (+ generated `EsConjugationData.kt`)
- `worker/src/db/migrations/0172_es_accounts.sql`
- `worker/src/services/google-sign-in.ts` — the callback's account decision, per app
- `worker/src/services/es/` — `app-guard.ts` (allowlist), `scope.ts` (zh-only SQL), `tts.ts`, `jobs.ts`, `fill.ts`
- `worker/src/services/content/es-notes.ts` — `createEsNote`
- `worker/src/routes/es/index.ts` — `/api/es/*`; `routes/es/roleplay.ts` — 情景对话; `routes/es/captures.ts` — 「我没说出口的话」
- `worker/src/services/es/roleplay/` — `turn.ts` (the harness turn + E2E model), `speech.ts` (her voice), `summary.ts` (结束),
  `card.ts` (＋ 加成口语卡片); `worker/src/services/claude-agent/contexts/es-roleplay.ts` — the `es_roleplay` context
- `worker/src/routes/es/library.ts` — her library (decks, notes, batch, study today)
- `worker/src/services/content/es-library.ts` — decks / list / batch add / study today; `shared/es/match.ts` — search + duplicates
- `worker/src/db/migrations/0176_es_note_english.sql` — `notes.english_gloss`
- `mcp-server/src/es-server.ts`, `mcp-server/src/tools/es.ts` — the Spanish connector (`/es/mcp`)
- `worker/src/services/es/captures/` — `store.ts` (all `es_captures` SQL), `write.ts` (Claude), `job.ts`, `transcribe.ts`
- `worker/src/db/migrations/0175_es_captures.sql`, `shared/es/captures.ts`
- 一分钟独白 / 我的常见错误: `shared/es/monologue.ts` (topics, fluency, WAV pauses), `shared/es/errors.ts` (the taxonomy),
  `worker/src/db/migrations/0177_es_monologue_errors.sql`, `routes/es/monologue.ts`, `routes/es/errors.ts`,
  `services/es/monologue/` (`store.ts`, `analyze.ts`, `feedback.ts`), `services/es/errors/` (`store.ts`, `review.ts`);
  app `ui/monologue/`, `ui/errors/`; tests `services/__tests__/es-monologue-errors-sqlite.test.ts`, `shared/es/monologue.test.ts`,
  es-app `MonologueRulesTest`, `MonologueScreenshots`
- App: `android-lab/es-app/…/es/audio/` (EsRecorder), `ui/SpeakingCard.kt` + `ui/StudyRoute.kt` (口语卡片), `ui/roleplay/` (情景对话), `ui/shadow/` (跟读), `ui/drills/` (动词变位)
- Tests: `worker/src/services/__tests__/es-accounts-sqlite.test.ts`, `es-jobs-sqlite.test.ts`, `es-roleplay-sqlite.test.ts`,
  `shared/es/standard.test.ts`, `shared/es/answer.test.ts`, `shared/es/roleplay.test.ts`, `shared/es/shadow|conjugation|drills.test.ts`, core `EsShadowParityTest` / `EsConjugationParityTest`, es-app `ShadowTest`, `DrillSessionTest`, `ShadowDrillScreenshots`; the harness's `__tests__/harness|memory|privacy.test.ts` cover `es_roleplay`

## Not in wave 1

Editing / deleting Spanish notes from the app (zh note routes are not on the allowlist; add es
versions), a web version. ("What I couldn't say" and 口语卡片 landed in wave 2, above.)
