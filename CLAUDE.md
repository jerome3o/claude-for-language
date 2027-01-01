# CLAUDE.md - AI Agent Guide

This is a Chinese language learning app with spaced repetition (web PWA + a native Android "Lab" app +
an MCP server). This file is loaded into every agent session, so it holds only **how to work here**, the
**rules you must not break**, and **where to look**. Feature detail lives in `docs/` — see
[Where to find things](#where-to-find-things). When you change a feature, update its doc; add a line here
only for a new cross-cutting rule or a new entry in the index.

## Development Environment (IMPORTANT)

**Jerome has no local development environment.** All development happens through
Claude Code (remote) — i.e. you, the agent, working in the ephemeral cloud
container. Practical implications:

- **You are the only one who can run anything.** Jerome cannot run `npm run dev`,
  apply migrations, inspect logs, or test locally. Don't ask him to run commands
  or "try it locally" — run the checks yourself in this container (typecheck,
  `npm test`, `vite build`, `wrangler deploy --dry-run`) before reporting done.
- **Secrets live in GitHub Actions secrets**, not a local `.dev.vars`. To make a
  new secret reach the deployed Worker, add it to the "Set Worker Secrets" step
  in `.github/workflows/deploy.yml`: an `env:` entry `NAME: ${{ secrets.NAME }}`
  plus `echo "$NAME" | npx wrangler secret put NAME` in the `run:` block (never
  `${{ secrets.… }}` inside `run:` — the value would be pasted into the script).
  Setting it in the GitHub UI alone is not enough — the workflow must push it to
  Cloudflare. Workflow actions are pinned to a full commit SHA with a `# vX.Y.Z`
  comment, and every workflow declares least-privilege `permissions:`.
- **The only path to a running/deployed app is merging to `main`** (CI in
  `deploy.yml` deploys on push to main). A feature on a branch is not live until
  it lands on main. Demos/verification of deployed behaviour therefore require
  the change to be merged.

## Agent Workflow: Feature Requests

**IMPORTANT — read before implementing anything.**

When asked to implement feature requests, use the MCP server tools in this order:

1. **List approved requests**: Call `list_feature_requests(approval_status: "approved")` to see what needs doing. Check the `agent_session_url` field — if it is set, another agent is already working on that request; skip it.
2. **Claim before you code**: Call `claim_feature_request(request_id, session_url)` using your CCR session URL (available in the system prompt as `ccr_session_url`, or find it in the conversation URL) **before** implementing. This prevents two agents from duplicating work. If the tool returns an error saying it's already claimed, skip that request.
3. **Only work on one request per session**: Implement one feature request per agent session. Do not claim or implement multiple requests in the same session unless they are trivially related.
4. **Mark done when finished**: Call `update_feature_request_status(request_id, "done")` after a successful deploy/PR.

In-app feedback items (kind `feedback` / `bug`) are rows of the same table — docs/FEEDBACK.md.

## User Preferences (Jerome)

These are Jerome's stated preferences — respect them in all implementations:

- **Study sessions**: Drill ALL cards due today in one sitting (the end of the STUDY day, not "right now"). Show the same card immediately after rating — no cooldown wait screen.
- **New day starts at 4 am** (like Anki's "Next day starts at"): he studies late, so the study day — queue, budget, daily reader, celebration, streak — turns over at a rollover hour, not midnight (`users.day_rollover_hour`, 0–6, NULL = 4; Settings → Study; `shared/study/studyDay.ts`).
- **Card types**: All three types (hanzi→meaning, meaning→hanzi, audio→hanzi) are fine as-is.
- **New cards per day**: ONE global daily budget per account — 3 new words + 6 secondary (purple) cards a day by default (`DEFAULT_STUDY_BUDGET` in `shared/decks/budget.ts`; Settings → Study → "New cards a day") — filled from the deck queue top-down. A tutor can send as much homework as she likes; the budget decides his daily load, the queue decides which deck it comes from. A NEW deck's own limits (`DEFAULT_DECK_SETTINGS`, 3 + 6) are caps on how much of the budget that deck may take.
- **Audio recordings**: Queue locally, upload during background sync (offline-first). Tutor should be able to listen to recordings.
- **Offline mode**: Must work well on the train with low/no connection. Prefetch aggressively (audio, cards, etc.) — up to ~1GB is fine.
- **Progress metrics**: Cards mastered, percentage through each deck, daily review counts. Goal: know at a glance if making good progress.
- **Session end**: Should feel satisfying — celebration/confetti/sound for monkey brain motivation.
- **Claude chat**: Wants it more powerful — agent loop where Claude can edit the current card, interactively add/edit cards from a deck.
- **Device**: Google Pixel Pro Fold 10, installed as PWA, primarily folded mode but should work well unfolded too.
- **Backups/export**: Wants backup capability but not for Anki migration (already migrated from Anki).
- **Testing**: Values reliability and testing. Prefers isolated dev environments for feature work.

## Quick Start

```bash
npm install                                   # all workspaces
cd worker && npx wrangler d1 migrations apply chinese-learning-db --local && cd ..   # local D1
echo "ANTHROPIC_API_KEY=your-key-here" > worker/.dev.vars
npm run dev            # worker + frontend (npm run dev:worker / npm run dev:frontend for one)
npm run dev:mcp        # the MCP server
```

Setup details: [docs/SETUP.md](./docs/SETUP.md). Deploying is CI's job (see [Deployment](#deployment)).

## Project Structure

```
/
├── worker/            Cloudflare Worker (Hono API): src/index.ts (entry + many routes), src/routes/ (sub-routers),
│                      src/services/ (business logic; services/content = the write path, services/claude-agent =
│                      the Claude chat harness, services/tts = TTS), src/durable/ (Durable Objects: CallRoom,
│                      ChatHub, TtsLimiter, GroupRoom), src/db/ (queries + migrations/), src/middleware/,
│                      char-dict/ (static dictionary shards served as assets), wrangler.toml
├── shared/            Pure TypeScript used by worker + frontend (and ported to the Lab app, parity-tested):
│                      scheduler/ (FSRS), decks/ (budget, study queue, bumps, up next, holds, order),
│                      study/ (study day, sessions, sentence rows…), cards/ (card standard, answer
│                      checks, word tags), lesson/ (mini-lesson spec), reader/, claude/, chats/, calls/,
│                      homework/, explorer/, chars/, chinese/ (segmenter), pinyin/, analytics/, auth/, …
├── frontend/          React + Vite PWA: src/pages/, src/components/, src/services/ (sync, offline stores),
│                      src/db/database.ts (IndexedDB via Dexie), src/hooks/, src/api/, public/_headers (CSP)
├── mcp-server/        MCP server (separate Worker, same D1): src/tools/, src/oauth/, src/ui/ (MCP Apps)
├── android-lab/       Pure-native Android app (Kotlin + Compose): core/ (pure ports, parity-tested), app/,
│                      parity/ (golden-vector generator), PARITY.md, README.md
├── native/            Capacitor Android wrapper of the PWA (native/README.md)
├── desktop/           Electron desktop app prototype (desktop/README.md)
├── e2e/               Playwright end-to-end tests (tests/*.spec.ts, tests/fixtures/)
├── scripts/           Data builders (char dict, word dict, word freq, word tags, audio loops)
├── docs/              Feature docs and references (index below)
└── .github/workflows/ deploy.yml (deploy on main), pr-checks.yml (typecheck + tests + build on PRs),
                       e2e-tests.yml (manual + nightly), android-build.yml, android-lab-build.yml, desktop-build.yml
```

The module-by-module tree (what every `shared/` folder and key file holds) is in
[docs/ARCHITECTURE.md "Code map"](./docs/ARCHITECTURE.md#code-map-moved-from-claudemd-nov-2026).

## Where to find things

Read the doc before changing a feature; it has the code map, the endpoints and the rules.

| Topic | Doc | Key code |
|---|---|---|
| Study session: queue, budget, card priority, 🔁 Today's revision (mini lesson revisions pooled into one time-boxed run a day, `shared/study/revisionPool.ts`), "Order new cards by", lead cards, ⚡ Study it today (+ 🔍 Find a card → the card actions sheet), Up next, suspend & snooze, leeches / Forget, sentence sets & sentence rows, pronunciation transcription & "Say the answer" (+ "Or say a sentence" on the English → 汉字 card, `shared/study/productionSentence.ts`; "You said" in English — the EN chip, `shared/study/youSaidEnglish.ts`), the fussy **Tone check** on spoken answers (Azure, live; `shared/pronunciation/toneCheck.ts`), Ask Claude sheet, tutor notes | [docs/STUDY_SESSION.md](./docs/STUDY_SESSION.md) | `shared/decks/`, `shared/study/`, `frontend/src/pages/StudyPage.tsx`, `frontend/src/hooks/useStudySession.ts` |
| Offline-first, sync, event sourcing (full), content service, data model, FSRS, code map; **Addresses** (original *.workers.dev / *.pages.dev hosts + jeromelanguage.com — never hard-code a host; every link the app hands out = `FRONTEND_URL`, worker/wrangler.toml) | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | `frontend/src/services/sync.ts`, `shared/scheduler/`, `worker/src/services/hosts.ts`, `frontend/src/api/apiBase.ts` |
| Database tables & columns (by migration) | [docs/DATABASE.md](./docs/DATABASE.md) | `worker/src/db/migrations/` |
| Endpoints for decks, folders, notes, cards, stats, AI deck tools, quests, picture hunt, debug reports, admin | [docs/API.md](./docs/API.md) | `worker/src/index.ts`, `worker/src/routes/` |
| Frontend routes, tab bar, learner or teacher, More & Settings (**a new feature or setting = one entry in `shared/nav/menu.ts` + Lab core `AppMenu.kt`**, never a row on a page) | [docs/ROUTES.md](./docs/ROUTES.md) | `shared/nav/`, `frontend/src/App.tsx`, `frontend/src/components/nav/` |
| Model calls (Claude / Gemini), the Claude agent harness in full, Ask Claude, pinyin check, word checks, AI word tags | [docs/AI.md](./docs/AI.md) | `worker/src/services/claude-agent/`, `worker/src/services/structured-call.ts` |
| TTS providers, limiter, stored clips, private media, conversation voices | [docs/AUDIO.md](./docs/AUDIO.md) | `worker/src/services/audio.ts`, `worker/src/services/tts/` |
| Chat (people + Claude threads), Chats tab, Coach, live delivery, push, listening mode, read-aloud voice | [docs/CHAT.md](./docs/CHAT.md) | `worker/src/services/chat/`, `worker/src/durable/chat-hub.ts`, `shared/chats/`, `shared/claude/` |
| 🗒️ Today's plan: what to do after the flashcards, the "Nice, you did 20" pop-up; a new activity = one line in its catalogue | [docs/DAILY_PLAN.md](./docs/DAILY_PLAN.md) | `shared/study/dailyPlan.ts`, `frontend/src/components/plan/` |
| ＋ Add tab | [docs/ADD_TAB.md](./docs/ADD_TAB.md) | `frontend/src/pages/AddPage.tsx`, `shared/add/` |
| Language explorer, character sheet, word chips without an LLM | [docs/LANGUAGE_EXPLORER.md](./docs/LANGUAGE_EXPLORER.md) | `shared/explorer/`, `shared/chars/`, `shared/chinese/segment.ts` |
| Mini lessons, exercise types, lesson library & editor, Anki export | [docs/LESSONS.md](./docs/LESSONS.md) | `shared/lesson/`, `worker/src/routes/lesson-editor.ts` |
| Graded readers, reader editor, reader word chips, reader queue | [docs/READERS.md](./docs/READERS.md) | `shared/reader/`, `worker/src/routes/reader-editor.ts` |
| Homework (assignments, one-off pass, library, link homework, drafts, e-mails, self-set homework `POST /api/me/homework` / MCP `add_to_my_homework`, 📚 the experimental homework stack `/homework-stack`) | [docs/HOMEWORK.md](./docs/HOMEWORK.md) | `shared/homework/`, `worker/src/routes/homework.ts` |
| Tutor dashboard, student page, insights, card flags & card hub, student profile, session-notes agent, tutor accounts | [docs/TUTORING.md](./docs/TUTORING.md) | `worker/src/routes/tutor-dashboard.ts`, `worker/src/services/tutor-notes-agent.ts` |
| Instant feedback (Jev): the rubric, routes, where it is used, the audit of every graded surface | [docs/INSTANT_FEEDBACK.md](./docs/INSTANT_FEEDBACK.md) | `shared/instant-feedback/`, `worker/src/services/jev/`, `worker/src/services/instant-feedback.ts` |
| Recording review ("Needs your ear") | [docs/RECORDING_REVIEW.md](./docs/RECORDING_REVIEW.md) | `shared/recordings/` |
| Sign-in (Google + e-mail code), sessions, invites, access requests, onboarding (full) | [docs/AUTH.md](./docs/AUTH.md) | `worker/src/services/auth.ts`, `worker/src/services/signup.ts`, `worker/src/services/email-login/` |
| MCP server: architecture, OAuth, every tool, tutor MCP Apps, debugging; the Spanish app's own connector `/es/mcp` ("Two connectors": per-app OAuth resource, only `es_*` tools) | [docs/MCP.md](./docs/MCP.md) | `mcp-server/src/`, `mcp-server/src/es-server.ts` |
| Video calls, board, materials, in-call activities (games menu, 🎲 game feedback, 🕘 game history per game), lessons, 🎯 structures to use, 📋 This lesson checklist, 📞 scheduled lessons (the "join the lesson" banner, `shared/calls/scheduledLessons.ts`), 🎧 noise cancellation (Standard / Strong, `shared/calls/noise/`), 🔗 guest links (someone without an account joins from `/g#<token>`; `shared/calls/guests.ts`, `routes/guest-calls.ts`) | [docs/VIDEO_CALLS.md](./docs/VIDEO_CALLS.md) | `worker/src/durable/call-room.ts`, `shared/calls/` |
| 🗓️ Lesson calendar a tutor and a student share: free times, trips and time zones, booking, asking for a time | [docs/CALENDAR.md](./docs/CALENDAR.md) | `shared/calendar/`, `worker/src/services/calendar.ts`, `frontend/src/components/calendar/` |
| Group classes (experimental) | [docs/GROUP_CLASSES.md](./docs/GROUP_CLASSES.md) | `shared/group/` |
| 🤝 Games in person: any in-call game on two phones side by side, no call — the guest opens a public link (`/play#<token>`, `play.html`, no account), the host's phone records (R2 `in-person-audio/`, owner only); PlayRoom DO, migration 0187 | [docs/IN_PERSON_GAMES.md](./docs/IN_PERSON_GAMES.md) | `shared/in-person/`, `worker/src/durable/play-room.ts`, `frontend/src/play/`, `frontend/src/pages/InPersonGamePage.tsx` |
| 🎉 Family party games with people who speak NO Chinese (🎮 Remote control: they tap a command, his phone says it in Chinese, he does it, they judge · 🎬 Bad subtitles: he describes a secret in Chinese, they read a word-for-word gloss and guess): 1–7 public guest phones (`/party#<token>`, `party.html`), a view per phone | [docs/PARTY_GAMES.md](./docs/PARTY_GAMES.md) | `shared/party/`, `worker/src/durable/party-room.ts`, `worker/src/routes/party.ts`, `frontend/src/party/`, `frontend/src/components/party/` |
| Audio lessons (incl. composed lessons / video-lesson recaps from MCP blocks, with real clips of the recorded lesson — libopus WASM + lamejs in the worker; hands-free "Say it back" turns — `say` blocks: the player stops, listens, checks, dings; screen off in the Lab app) + private podcast feed | [docs/AUDIO_LESSONS.md](./docs/AUDIO_LESSONS.md) | `worker/src/services/audio-lessons/`, `shared/audio-lesson/` |
| Podcasts (Lab only); checking a podcast's / Watch video's transcript timing (admin MCP `verify_transcript_timing`) | [docs/PODCASTS.md](./docs/PODCASTS.md) ("Checking the timing") | `worker/src/services/podcasts/`, `worker/src/services/transcript-timing/` |
| 📺 Watch (追剧): Chinese TV on YouTube with a timed transcript Gemini reads from the video — line by line, tap a word | [docs/WATCH.md](./docs/WATCH.md) | `shared/watch/`, `worker/src/services/watch/`, `frontend/src/pages/WatchPlayerPage.tsx` |
| 🎧 Real voices (experimental): every word of his podcasts / Watch videos / own uploads (🎧 My audio, `/my-audio`, `user_audio`, migration 0163, R2 `user-audio/` private) / recorded lessons (call pieces, call members only, WebM clips cut by `webm.ts`; `notes.source_call_id` → that lesson first on its cards, migration 0166) indexed (D1 `real_audio_*`, migration 0162; anything older or after a version bump by the hourly backfill, migration 0167) — hear a word said by real people in the explorer, the Add page and on listening cards; MCP `real_voices_search` / `real_voices_backfill`; ✨ Make flashcards from a whole recording (Watch / My audio / podcast → suggested words, phrases, names → a deck; `notes.recording_ref`, migration 0168 — that recording plays first on the cards) | [docs/REAL_VOICES.md](./docs/REAL_VOICES.md) ("Flashcards from a recording") | `shared/real-voices/`, `worker/src/services/real-voices/`, `frontend/src/components/realVoices/`, `shared/recording-cards/`, `worker/src/services/recording-cards/` |
| 🌍 Map quiz (public, no account): `/maps` — China, India, USA, Brazil, Russia; Name them all + the Daily (same 10 for everyone, Wordle-style share text); its own page `frontend/maps.html`, map data built by `npm run build:map-quiz` (Natural Earth) | [docs/MAP_QUIZ.md](./docs/MAP_QUIZ.md) | `shared/map-quiz/`, `frontend/src/maps/`, `scripts/build-map-quiz.ts` |
| 🌍 Name It (public, no account): a picture hunt its owner made a game for friends, who name what they see in Japanese / Spanish / German / French / Chinese / Korean at `/name-it/<id>` — its own page `frontend/name-it.html`; the names made once at publish, answers checked on the device, the public photo stripped of everything hidden, the link can be turned off | [docs/NAME_IT.md](./docs/NAME_IT.md) | `shared/name-it/`, `worker/src/services/name-it/`, `frontend/src/name-it/`, `frontend/src/pages/NameItMakerPage.tsx` |
| Clips · Idioms · Phone practice · Meme review · VR | [docs/CLIPS.md](./docs/CLIPS.md) · [docs/IDIOMS.md](./docs/IDIOMS.md) · [docs/PHONE_PRACTICE.md](./docs/PHONE_PRACTICE.md) · [docs/MEME_REVIEW.md](./docs/MEME_REVIEW.md) · [docs/VR.md](./docs/VR.md) | `shared/clips/`, `shared/idioms/`, `shared/phone/`, `shared/meme-review/`, `shared/vr/` |
| 💬 Conversation helper (beta): live word pop-ups while he talks with someone — Soniox diarization, deterministic "words I don't know", the struggle rules + one small check, finding the word (an explicit ask at once, Jev "is he searching?" as a router, English index `worker/char-dict/words/en-index.dat`), saved sessions; 🎙 Keep the audio (R2 `conversation-audio/`, owner only, a Real voices source) + ✨ Make flashcards from this conversation (linked back, played first) | [docs/CONVERSATION_HELPER.md](./docs/CONVERSATION_HELPER.md) | `shared/conversation/`, `worker/src/routes/conversation-help.ts`, `frontend/src/pages/ConversationPage.tsx`, `frontend/src/services/conversation/` |
| 🥽 VR worlds (语言世界): the world contract, task language, helper library, physics, building a new world | [docs/VR_WORLDS.md](./docs/VR_WORLDS.md) | `shared/vr-worlds/`, `frontend/src/vr/worlds/` |
| 🀄 Mahjong: regional rules research (东北 / 哈尔滨 / 四川 / 广东 / 国标 / 二人), the variant model + presets, the seeded engine (claims, scoring, hidden-information `viewFor`, bot), Lab parity | [docs/MAHJONG.md](./docs/MAHJONG.md) | `shared/mahjong/`, `android-lab/core/…/mahjong/` |
| 🗺️ China map (中国地图): name the provinces, then each province's cities (map data built from Natural Earth + GeoNames, `npm run build:china-map`), hints, mastery on 3 study days, unlocks in fame order; Round 3 the basics (curated facts `npm run build:china-facts`, say them back, recall checked by Claude); in a lesson as the in-call activity `geography` (the tutor's hints + clue picker; the room keeps the names off the student's socket) | [docs/GEOGRAPHY.md](./docs/GEOGRAPHY.md) | `shared/geography/`, `shared/data/geography/`, `frontend/src/pages/GeographyPage.tsx` |
| Handwriting / stroke order | [docs/STROKE_ORDER.md](./docs/STROKE_ORDER.md) | `shared/strokes/` |
| 📅 Dates by ear (听日期): a timed listening game — hear a date (bare / with year + weekday / in a sentence with 明天 · 后天 · 下个星期X), tap it into a picker; generator deterministic per seed (Lab port parity-tested), practice-TTS clips prefetched + an offline pool | [docs/DATES_GAME.md](./docs/DATES_GAME.md) | `shared/dates/`, `frontend/src/pages/DatesGamePage.tsx`, `frontend/src/services/datesGame.ts` |
| 🎧 Tone ear (听声调): quick-fire tone listening from his own words — tone mates (买/卖, 时间/实践) + near pairs, "Which tones?" distractors, the tone-confusion matrix in plain words, In a sentence frames (Claude, cached per group in D1, migration 0179); pure `shared/tones` (Lab port parity-tested), offline-first; 👂 Things you misheard (`shared/misheard/`): long-press an example sentence → compare with what he heard, kept to practise | [docs/TONES.md](./docs/TONES.md) | `shared/tones/`, `frontend/src/pages/ToneEarPage.tsx`, `worker/src/services/tone-ear.ts` |
| In-app feedback | [docs/FEEDBACK.md](./docs/FEEDBACK.md) | `worker/src/routes/feedback.ts`, `shared/feedback/` |
| Usage analytics, cost guard, AI cost; the admin-only security log + weekly health & security report (`security_events`, MCP `security_report`) | [docs/ANALYTICS.md](./docs/ANALYTICS.md) | `shared/analytics/`, `worker/src/middleware/cost-guard.ts`, `shared/security/`, `worker/src/services/security/` |
| Import / export formats (JSON, Anki .apkg) | [docs/IMPORT_EXPORT_FORMAT.md](./docs/IMPORT_EXPORT_FORMAT.md) | `frontend/src/services/anki/` |
| Running your own copy from a fork (tutor self-hosting): features → keys, accounts, resources, hard-coded addresses, secrets, keeping up to date | [docs/SELF_HOSTING.md](./docs/SELF_HOSTING.md) | `worker/wrangler.toml`, `.github/workflows/deploy.yml`, `worker/src/services/hosts.ts` |
| Product spec, end-user guide for tutors | [docs/SPEC.md](./docs/SPEC.md), [docs/TUTOR_GUIDE.md](./docs/TUTOR_GUIDE.md) | |
| 🇪🇸 The Spanish app (separate Android app for Chinese speakers learning Spanish): accounts per (e-mail, app) (`users.app`, migration 0172), the `/api/es/*` API + route allowlist for es sessions, the Spanish card standard, es-ES Azure voices, the `es-jobs` queue, which zh jobs skip it | [docs/SPANISH_APP.md](./docs/SPANISH_APP.md) | `shared/es/`, `worker/src/routes/es/`, `worker/src/services/es/`, `worker/src/services/google-sign-in.ts` |
| Lab app: parity checklist, UI kit, Play | [android-lab/PARITY.md](./android-lab/PARITY.md), [android-lab/README.md](./android-lab/README.md), [android-lab/PLAY.md](./android-lab/PLAY.md) | `android-lab/core/` |

## Native Lab app (android-lab/) — keep it at parity

`android-lab/` is a pure-native Android app (its own id `dev.jeromeswannack.chineselearning.lab`,
installed beside the hybrid app, published as `Lab v0.N` GitHub **pre-releases** by
`.github/workflows/android-lab-build.yml`). It uses the same API and review events as the web app.
Jerome wants it at **full feature parity with the web app, to the same standard**:

- **When you implement or change a user-facing feature in the web app, implement it in the Lab app
  too, in the same PR** — spawn a subagent following `.claude/skills/native-parity/SKILL.md` (it has
  the brief to give it) and review its work like your own. If the native half truly can't land in
  that PR, update its row in `android-lab/PARITY.md` (⬜/🟡 + what's missing).
- Logic that must match (FSRS, budget, queue, answer checking, and most `shared/` rules) lives in
  `android-lab/core` and is **parity-tested against the TypeScript**: `./gradlew :core:test` regenerates
  golden vectors by running the TS (`android-lab/parity/`). Changing a parity-tested TS file without the
  matching Kotlin change turns the Lab build red.
- **Crashes are reported** (`data/CrashLog.kt`, in the next debug report). Non-critical start-up work must
  go through `app.safely` / `app.scope` so a failure is reported, never a crash.
- Native sign-in uses the same code exchange as the web (`data/AuthExchange.kt`; see "Sign-in & sessions").
- **Google Play internal testing**: each `main` build also uploads an AAB to the internal track when
  `PLAY_SERVICE_ACCOUNT_JSON` is set; `targetSdk` must meet Play's target-API rule. Details:
  [android-lab/PLAY.md](android-lab/PLAY.md). The privacy policy Play links to is `/privacy`.

## Architecture rules (do not break these)

### The Spanish app is separate

The Spanish app (an Android app module next to the Lab in `android-lab/`, its API `/api/es/*`; docs/SPANISH_APP.md) is
separate: the web ↔ Lab parity rule does not apply to it, and **zh behaviour must not change**. An account is
(e-mail, `users.app`): every lookup of a user by e-mail / Google id names its app (a zh row's address is `users.email`,
an es row's `users.app_email`); an es session may only use the allowlist in `worker/src/services/es/app-guard.ts`;
a background job that reads Chinese must skip es accounts' notes (`zhDeckOwnerSql`, `services/es/scope.ts`).

### Offline-first study

**Study mode MUST work fully offline** (subway, planes, the train). All study uses IndexedDB
(`frontend/src/db/database.ts`, Dexie): no network request during card reviews, instant transitions. Decks,
notes, cards, sentences, audio are cached locally and synced in the background
(`frontend/src/services/sync.ts`). Other features (AI, TTS generation, Ask Claude) need the internet and
must **fail gracefully** — clear message, never crash, hang or block navigation. A new study-related
feature uses the offline hooks (`frontend/src/hooks/useOfflineData.ts`) and stores its data on the device.

### Event-Sourcing Architecture

**Review events are the SINGLE SOURCE OF TRUTH for card scheduling state.**

- Events are **append-only**, deduplicated by id; syncing the same event twice is safe.
- Card state (`queue`, `stability`, `difficulty`, `lapses`, `next_review_at` …) is **derived** from the
  events by FSRS (`shared/scheduler/compute-state.ts`); the stored values and `card_checkpoints` are only a
  re-derivable cache. Client and server compute it independently and must agree.
- **Sync exchanges events, not state.** Never trust scheduling fields from a sync; never write card state
  directly — store the event, then recompute the card from all its events (`recomputeCardFromEvents`).
  If computed and stored state differ, the computed state is right.
- **Forget** ("reset to New") is a separate event (`card_forgets`), merged only into the replay — never a
  review, so no count / streak / stat sees it. Suspend / snooze are holds the queue reads, never events.
- **Deletions travel as tombstones** (`deleted_items` → `/api/sync/changes` `deleted`); devices drop the rows.
- Events the server refuses come back as `orphan_event_ids` and are marked rejected, never "synced".
- An unusable stored state (NaN / negative stability …) never breaks study: it is clamped when scheduling.

Full rules and history: docs/ARCHITECTURE.md "Offline-first & event sourcing (full)".

### Data model & FSRS

- **Note** = the source of truth (hanzi, pinyin, english, audio, fun facts, sentence clue). Each note has
  **3 cards**: `hanzi_to_meaning`, `meaning_to_hanzi`, `audio_to_hanzi`. **Deck** = a collection of notes.
  **ReviewEvent** = one review (rating, time, answer, recording).
- Scheduling is **FSRS** via `ts-fsrs` (`shared/scheduler/`; wrappers `frontend/src/services/anki-scheduler.ts`,
  `worker/src/services/anki-scheduler.ts`). Ratings again 0 / hard 1 / good 2 / easy 3; queues NEW 0,
  LEARNING 1, REVIEW 2, RELEARNING 3. Short-term steps: Again ~1 min, Hard ~6 min, Good ~10 min, Easy ~2 days.
  `ease_factor` / `interval` / `repetitions` are legacy display fields.

### Content service — the one write path

```
route / Claude tool / queue job / MCP (via HTTP)  →  worker/src/services/content  →  db/queries  →  D1
```

Nothing outside `worker/src/services/content/` INSERTs / UPDATEs / DELETEs decks, notes or cards
(exceptions: card *scheduling* writes from reviews, `routes/test-auth.ts` cleanup). It creates the 3 cards,
queues TTS / sentence sets / word checks, writes tombstones, propagates audio to student copies, and fills a
new deck from `DEFAULT_DECK_SETTINGS` (`shared/decks/defaults.ts` — change new-deck defaults there only).
The MCP server never writes content to D1; its tools call the API. Detail: docs/ARCHITECTURE.md.

### Study queue, budget, study day — one definition each

- "Due today" = `selectStudyQueue` in `shared/decks/study-queue.ts`; the budget allocator = `allocateNewCards`
  in `shared/decks/budget.ts`; the study day = `shared/study/studyDay.ts` (rollover hour, default 4 am).
  Home's counts, the session, the server's per-user day and the Lab app all use these (Lab ports
  parity-tested). Never re-implement a count — call the shared function.
- Card priority: learning cards due now → ⚡ bumped cards mixed with reviews → new + review mix → learning
  cards on cooldown due today. Full queue rules (order, lead cards, Up next, holds, review-load cap):
  docs/STUDY_SESSION.md and its "Code map & API" section.

### Card standard

`shared/cards/standard.ts` holds `CARD_STANDARD`, the one text every Claude that makes cards reads (Generate,
Ask Claude, coach, chat, MCP `instructions`). Its HARD rules are enforced by `cardTextProblems` in the content
service — a card that breaks them is refused with a message saying where the content belongs:
- **hanzi is ONE clean form** — no slashes, parentheses, brackets, pipes, ellipses, blanks or placeholders.
  Alternatives / variants go in `fun_facts` (accepted typed answers in `alternatives`). TTS reads every symbol.
- **pinyin** with tone marks (nǐ hǎo, never ni3 hao3; proper Unicode ā á ǎ à …), spaces between words.
  **english**: one clear meaning; other senses in fun_facts.
- **fun_facts is the explanation** (labelled "Explanation" in both apps; the column / API name stays `fun_facts`): a plain
  reference note — each word / character, then structure / usage, then the common mistake. `explanationStyleIssues`
  (`shared/cards/explanation-style.ts`) only triggers one repair round on AI-written text (`polishExplanations`,
  `worker/src/services/explanation-rewrite.ts`) and picks cards for `POST /api/me/notes/rewrite-explanations`; it never refuses typed text.
- **sentence_clue**: one short real sentence containing the word exactly; no brackets, slashes, ellipses, blanks.
- **一 / 不 tone changes** are written (yí gè, bú shì); no other tone sandhi. ONE function applies it:
  `applyYiBuToneChanges` (`shared/pinyin/toneChange.ts`, Lab `ToneChange.kt`, parity-tested) — every automatic
  pinyin (device or Claude) goes through it.
- **An automatic sentence line is joined by WORD** ("Wǒmen xiǎng zhōumò yìqǐ chīfàn", never "wǒ men"): the
  segmenter's words (`shared/chinese/segment.ts`) through ONE helper, `wordsPinyinRaw` / `wordsPinyinLine` (a sentence
  capitalised) in `shared/lesson/answerCheck.ts` (Lab `LessonAnswerCheck`, parity-tested) — the worker's `appPinyin`
  (word lists bundled as text modules, `services/segmenter.ts`), the web's `devicePinyinLine` / `spokenPinyinLine`
  ("You said", chat, card sentences) and their Lab twins in `ui/study/Sentences.kt`; the marked "You said" line spaces
  by word with `answerDiffPinyinSpaces`.

Change the rules in `shared/cards/standard.ts` only. Reader pages follow `READER_STANDARD`
(`shared/reader/standard.ts`, docs/READERS.md).

### Pinyin check on lessons and readers

Deterministic (no model): `worker/src/services/pinyin-check.ts` lines up every hanzi + pinyin pair a lesson,
reader or audio-lesson plan carries and **corrects only the impossible** (a syllable its character never has)
on write; anything ambiguous becomes a warning, never a rewrite. Runs on every lesson / reader write path;
copies inherit the checked spec. Details + the stored-content scan: docs/AI.md.

### Calling Claude reliably

Read docs/AI.md before adding a model call. The rules:
- **Thinking counts against `max_tokens`** and the Sonnet / Opus models think by default. With forced
  `tool_choice`, set `thinking: { type: 'disabled' }`. Model constants live in `worker/src/services/models.ts`
  (`SONNET_MODEL`, `OPUS_MODEL`, `HAIKU_MODEL`) — never hard-code an id elsewhere.
- **Opus (`OPUS_MODEL`) always thinks**: `{ type: 'disabled' }`, forced `tool_choice` and `temperature` are
  400s — wrap params in `withEffort(params, …)` and use `tool_choice: auto` + an instruction naming the tool.
- **Short structured replies** use `structuredCall` (`worker/src/services/structured-call.ts`): forced tool,
  thinking off, `stop_reason` checked, validated, retried (last attempt on Haiku); throws
  `StructuredCallError` → routes answer 503 (retryable) or 502 (declined) with a human reason.
- **Every E2E path has a stand-in** checked FIRST when `E2E_TEST_MODE === 'true'` (see "E2E is hermetic").

### Claude agent harness

`worker/src/services/claude-agent/` is THE one place every Claude **chat** turn goes through —
`runClaudeTurn(env, ctx, input)` (`index.ts`): Ask Claude on a card, Coach follow-ups, plain Claude chats,
Discuss with Claude, reader / exercise questions, Practice role-plays. Threads are stored in
`coach_conversations` / `coach_messages` (all SQL in `claude-agent/store.ts`), streamed, with memory.
- A new context = one provider file in `contexts/` + a line in `contexts/index.ts` + its tools' `contexts`
  in `tools/registry.ts` (each tool declared ONCE there) + a kind in `types.ts`.
- `MODEL_POLICY` in `claude-agent/model.ts` is the only place a chat's model / thinking is chosen.
- **Prompt caching: ≤ 4 breakpoints** (last tool, static rules, per-user block, the conversation tail) —
  nothing per-card or per-request may go in the tools or the static system block; per-card facts ride in
  the first user message.
- **Privacy**: no context or tool reads `student_profiles` (the tutor's private note); the learner's agent
  sees only the learner's own rows (tested in `__tests__/privacy.test.ts`).

Full description (contexts, threads, streaming, memory, practice): docs/AI.md and docs/CHAT.md.

### Calling Gemini

Every Gemini call goes through `geminiGenerateContent` (`worker/src/services/gemini.ts`) with a model LIST
(`GEMINI_FLASH_MODELS` / `GEMINI_IMAGE_MODELS`): a retired model's 404 falls through to the next. The key goes
in the `x-goog-api-key` header, never the URL. `leastThinking(model)` picks the thinking setting per family.

### Calling Jev (instant feedback)

TypeSafe's Jev answers a batch of narrow questions about a sentence in ~0.1 s for ~$0.0001. Call it ONLY through
`askJev` (`worker/src/services/jev/client.ts`: hard timeout, one retry, never throws) and use the answer as a ROUTER
(`shared/instant-feedback`: clean / flagged / unsure) — **never as a grade** (it disagrees with Claude ~1 in 3 on a
3-way verdict). An instant ✓ without Claude only on `clean` and only where a wrong ✓ is cheap (practice). Details,
the rubric and the surface audit: docs/INSTANT_FEEDBACK.md.

### TTS & media

Read docs/AUDIO.md before touching TTS.
- **Every provider call goes through `callProviderTTS`** (`worker/src/services/audio.ts`), which takes a slot
  from that provider's `TtsLimiter` Durable Object (learned rate, interactive before batch). A new TTS path
  must use it. A refused clip books its slot and is requeued — no refuse-and-requeue churn.
- Provider order / voices are an admin setting (`shared/tts/config.ts`, `/admin/audio`). Stored clips are
  made by `ensureClip` (`worker/src/services/tts/clips.ts`) and background clips go through `tts-queue`.
- **Every response that streams an R2 object goes through `applyStoredFileHeaders`**
  (`worker/src/services/stored-file-headers.ts`); uploads store a type sniffed from the bytes.
- **`GET /api/audio/<key>` is an allowlist** (`shared/media/access.ts`): person-made media needs a credential
  (signed link, media token or Bearer) and the right person. **A new R2 key prefix goes in BOTH registries**:
  `STORAGE_PREFIXES` (`worker/src/services/admin/storage-cleanup.ts`, test-enforced) and `shared/media/access.ts`.

### Cost guard & analytics

- **A new costly endpoint (model / TTS / job-creating) must be added to its cost-guard group** (`costGroupFor`
  in `worker/src/middleware/cost-guard.ts`, tested). docs/ANALYTICS.md "Cost guard".
- **Every new user-facing feature emits its catalogue event(s)**: one line in `shared/analytics/events.ts`
  (+ the Kotlin mirror `AnalyticsEvents.kt`, parity-tested) and one call — web `track(…)`, Lab
  `app.analytics.track(…)`, worker `trackServer(…)`.
- **Privacy rule: ids, enums, counts, durations, booleans only** — never message text, card content, answers,
  recordings, tokens, URLs or e-mails (`sanitizeProps` in `shared/analytics/privacy.ts` enforces it).
- **Security-relevant refusals** (sign-in / code / token / OAuth failures) call `recordSecurityEvent`
  (`worker/src/services/security/log.ts`) — the admin-only security log (IPs + e-mails, 90 days, never codes / tokens /
  bodies) behind the weekly report; 401 / 403 / 404-probe / 429 are logged by its middleware. docs/ANALYTICS.md.

### Create, then send (tutor content)

An agent sent a 319-word deck a tutor never meant to send. Rule (MCP server `instructions` and every tutor
tool): **create content in the tutor's own account; never send anything to a student unless the tutor
explicitly asks to send that item to that named student; when in doubt, create it and ask.** Send tools
require `relationship_id` + `confirm: true`; `auto_share` defaults to false everywhere
(`mcp-server/src/tools/homework-send.ts`, `tools/create-then-send.test.ts`). docs/MCP.md.

### Sign-in & sessions

Full reference: docs/AUTH.md. The rules:
- **The session token never travels in a URL.** Every app uses a PKCE-style code exchange:
  `/api/auth/login?challenge=` → one-time `?code=` → `POST /api/auth/exchange { code, verifier }`
  (`worker/src/services/auth.ts`, `worker/src/routes/auth-session.ts`). Only the Vite dev server still
  reads `?session_token=` (E2E / screenshots).
- **Sign in with an e-mail code** (Google is blocked in mainland China): `POST /api/auth/email/start` (always the same
  neutral answer; a 6-digit code e-mailed only to an address the invite-only gate admits) → `/api/auth/email/verify` →
  a one-time code for the SAME `/api/auth/exchange` (`worker/src/services/email-login/`, limits + threat model in
  docs/AUTH.md). Never log the address, the code or the challenge.
- **Sliding 30-day sessions** (`renewSessionIfDue`). A 401 from our API sets a persistent **signed-out state**
  with a banner on every screen (`shared/auth/session.ts`, Lab `SessionRules.kt`, parity-tested) — local
  data and outboxes are kept.
- **Signing in again never wipes data**: the same account resumes with everything kept; a different account
  clears the previous one's data, asking first when something hasn't uploaded. Sign out with unsent work asks
  first. **Sign out of all devices** also revokes the MCP grants.

### Invite-only sign-up

A Google sign-in for an unknown e-mail creates a user **only if an invite admits it** (the gate is the
`/api/auth/callback` handler in `worker/src/index.ts` + `worker/src/services/signup.ts`): an invite token, an
e-mail-bound invite, a pending invitation, or `ADMIN_EMAIL` (always admitted). Otherwise an `access_requests`
row and `/?signup=invite_only`. Only verified Google e-mails ever match. Invite uses are claimed atomically
(`claimInviteUse`); an existing account is never connected by a link alone. Invite tokens are bearer
secrets — never log them. Details: docs/AUTH.md.

### Content-Security-Policy

`frontend/public/_headers` ENFORCES the CSP (plus `frame-ancestors 'none'`, nosniff, Referrer-Policy,
Permissions-Policy). **A new external origin (API, socket, image / media host, script) must be added to that
header or the browser blocks it.** Violations are reported to `POST /api/csp-report`.

### Queues, migrations, Durable Objects

- **A new queue must be added to the "Ensure Queues Exist" step in `deploy.yml`** (and `wrangler.toml`).
  Long model jobs run on a queue, not `waitUntil` (the isolate dies mid-call); clients poll a `progress` column.
- **Migrations**: `worker/src/db/migrations/NNNN_name.sql`, run in filename order; CI applies them to
  production before deploying the worker. Apply locally with
  `cd worker && npx wrangler d1 migrations apply chinese-learning-db --local`. Never edit an applied migration;
  add a new one. Update the types in `worker/src/types.ts` / `frontend/src/types.ts` and docs/DATABASE.md.
- A new Durable Object class needs a `[[migrations]]` entry; the MCP agent's DO must be SQLite-backed
  (`new_sqlite_classes`, see docs/MCP.md).

## Development Guidelines

### Mobile-first design

**This app is primarily used on mobile devices** (a Pixel Fold, mostly folded).
- Mobile styles first, then `@media (min-width: 640px)` for larger screens (≥ 1024px rarely needed).
- Touch targets ≥ 44px high; body text ≥ 16px; inputs 16px+ (no iOS zoom); rem for font sizes; no
  horizontal overflow; modals usable on small screens; one-handed navigation.
- **Sheets and long forms — the primary action never scrolls away**: every modal / bottom sheet puts its
  Save / Send / Add row in **`.sheet-footer`** (`frontend/src/index.css`) as the LAST child of the sheet's
  scrolling body (sticks to the bottom, settles at the end; `--sheet-pad` / `--sheet-pad-bottom`). Sheets size
  with `dvh`. A long form on a normal page uses `.page-footer`. Lab: wrap the sheet in `SheetScaffold`
  (android-lab/docs/UI_KIT.md). E2E: `e2e/tests/sticky-save.spec.ts`.

### When adding a feature

1. Types in `worker/src/types.ts` and `frontend/src/types.ts`; a migration if the schema changes.
2. Routes in `worker/src/routes/` (registered in `worker/src/index.ts`); API client in `frontend/src/api/`.
3. Frontend pages / components; **test on a phone viewport**.
4. **Tests**: unit tests for pure logic and services, E2E for user-facing flows and critical paths.
5. The Lab app in the same PR (see above); the analytics event; the cost-guard group if it costs money.
6. Update the feature's doc in `docs/` (and docs/DATABASE.md / docs/ROUTES.md / docs/MCP.md as relevant);
   update this file only for a new cross-cutting rule or a new row in "Where to find things".

### Running tests

```bash
npm test               # unit tests: frontend, worker, mcp-server (incl. FSRS scheduler tests)
npm run typecheck      # worker + frontend + mcp-server
npm run test:e2e       # Playwright (starts worker + frontend); npm run test:e2e:ui to debug
```

**Unit tests never reach the network**: the web app's vitest setup refuses every real `fetch` (as offline;
`shared/testing/networkGuard.ts`) and blanks `VITE_API_URL`; the Lab's test JVMs block our production hosts
(`ProductionApiGuard.kt`). Mock `fetch` / use a `MockWebServer` for anything a test must answer.

**E2E Test Auth**: specs use `/api/test/auth` (and other `/api/test/*` seeders), which only work with
`E2E_TEST_MODE=true` in `worker/.dev.vars`; `?session_token=` logs the browser in on the dev server.

**E2E is hermetic**: the workflow (`e2e-tests.yml`: manual dispatch + nightly on main) passes no real API keys
(`e2e/setup-test-env.sh` writes `test-key`s). Every model / TTS / image path a spec reaches must take its
E2E stand-in whenever `E2E_TEST_MODE === 'true'` — checked FIRST, never only "when no key is set" — or the
spec mocks the route. **Ports**: `E2E_WEB_PORT=3010 E2E_API_PORT=8797 npx playwright test` (in `e2e/`) starts
both servers on those ports (another session on 3000 / 8787); the Vite proxy and the dev WebSockets follow
(`VITE_API_PROXY`). Never commit a `frontend/vite.config.js`: Vite prefers it over `vite.config.ts`. Specs that
study a card call `skipFirstCardExplainer` (`e2e/tests/fixtures/explainer.ts`).

CI: **PR Checks** (`pr-checks.yml`) runs typecheck, unit tests and the frontend build on every PR. E2E runs
nightly on main; before a merge, run only the specs that cover your change, locally ("Before merging" below).

### Environment variables / secrets

Worker secrets (pushed by `deploy.yml` from GitHub secrets): `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`,
`MINIMAX_API_KEY`, `GOOGLE_TTS_API_KEY`, `AZURE_SPEECH_KEY` / `AZURE_SPEECH_REGION` (optional), `SONIOX_API_KEY`,
`TYPESAFE_AI_KEY` (optional — Jev, docs/INSTANT_FEEDBACK.md),
`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`, `ADMIN_EMAIL`, `NTFY_TOPIC`, `SENDGRID_API_KEY`,
`TURN_KEY_ID` / `TURN_KEY_API_TOKEN`, `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`, `FCM_SERVICE_ACCOUNT_JSON`,
`CCR_FEATURE_REQUEST_ROUTINE_URL` / `CCR_FEATURE_REQUEST_ROUTINE_KEY`; the MCP server's
`COOKIE_ENCRYPTION_KEY`. Wrangler vars in `worker/wrangler.toml`: `MINIMAX_RPM` (hard cap on the learned TTS
rate, 55) / `MINIMAX_RPM_MAX` (60), `AI_DAILY_COST_CAP_USD` (default "10", "off" = none). D1 / R2 / queue / DO
bindings are in `wrangler.toml`.

### Common tasks

- **New API endpoint**: handler in `worker/src/routes/`, register in `worker/src/index.ts`, client in
  `frontend/src/api/`, a line in the feature's doc (or docs/API.md).
- **Schema change**: new migration, types in worker + frontend, test locally with `wrangler d1 migrations apply`.
- **New card type**: `CardType` in the types, card generation in `worker/src/services/cards.ts` /
  `insertCardsForNote` (`worker/src/db/queries.ts`), the study flow in the frontend, the Lab app.

## MCP Server

`mcp-server/` is a separate Worker (same D1) at `https://chinese-learning-mcp.jeromeswannack.workers.dev/mcp` (also `https://mcp.jeromelanguage.com/mcp`)
(Streamable HTTP, OAuth via Google, existing accounts only). Tools call the main API as the signed-in user
(`mcp-server/src/api.ts`), so access checks stay in the API. Its Durable Object must be SQLite-backed
(`new_sqlite_classes`). Tool catalogue, OAuth, MCP Apps, debugging: **docs/MCP.md**. After touching an MCP App
UI run `cd mcp-server && npm run build:ui` (regenerates `src/app-html.ts`).

## Deployment

### How deployment works

**Deployment is automatic via GitHub Actions.** On push to `main`, `.github/workflows/deploy.yml`: type checks,
builds the frontend, **applies D1 migrations to production**, deploys the Worker API, sets worker secrets,
deploys the frontend to Cloudflare Pages and deploys the MCP server. Watch it with
`gh run watch $(gh run list --limit 1 --json databaseId -q '.[0].databaseId') --exit-status`. If it fails, check
the Actions log (usually a type error, a migration failure or a missing secret). Manual fallback:
`cd worker && npx wrangler d1 migrations apply chinese-learning-db --remote` then `npm run deploy`.

### Before merging: quick checks, then merge

This is a side project with a handful of users, and Jerome wants it to move fast ("I don't want checks and
guardrails to unnecessarily slow this down"). Run what the change can break, here, side by side:

1. `npm run typecheck`
2. the unit tests of what you touched (Lab: `./gradlew :app:testDebugUnitTest --tests '…'`, plus `:core:test` if a
   parity-tested rule changed)
3. for a user-facing flow, the one or two E2E specs that cover it, locally

Then open the PR and merge it (below). **Don't wait for GitHub, and don't dispatch the full E2E suite**: `deploy.yml`
runs the type check, every unit test and the build again on main, and the Android release runs its tests again; both
publish nothing when something fails. The full E2E suite (~30 min) runs every night. After merging, watch the deploy;
if main goes red, fix it forward straight away. An unrelated flaky test never holds a change up: note it, or fix it
when it is quick.

**Take the longer way only when a mistake can't be undone by the next deploy**: a migration that drops or rewrites
data, sign-in and who may see what, a page or file open to the public, anything sent to a person. Then also run all
unit tests, wait for PR Checks, and have one independent read of the diff.

### PR Merge Policy (Jerome's standing preference)

**Every session Jerome starts ends in a merged PR.** If he asked for a change, he wants it landed: don't stop at a
pushed branch, and don't ask "shall I open a PR?" or "shall I merge?". That is a standing pre-approval for every
session. He said again in Dec 2026 that merging into the live app without GitHub's checks is fine.

Merge (squash) with exactly this command, which `.claude/settings.json` pre-approves so auto mode doesn't stop to ask:
`gh api -X PUT repos/jerome3o/claude-for-language/pulls/<n>/merge -f merge_method=squash -f sha=<full head sha>`

Only pause for something destructive or truly ambiguous. Tell him what landed when it's done, not what you're about to
do; he doesn't need to hear about CI.

### PR Requirements: Screenshots for Frontend Changes (REQUIRED)

**Every PR that touches `frontend/` UI must include screenshots in the PR
body** — Jerome has no local environment, so the PR is the only place he can
see what changed before it is live. Describing the screenshots in words is
not enough; attach the images.

- Capture at the phone viewport (412×915, 2× — the app is used folded on a
  Pixel Fold): the one to three shots that show the change. More only for a
  whole new feature. Add a wider shot (≥1024px) only for screens with a
  desktop layout (editors, admin).
- How: run the app locally (`E2E_TEST_MODE=true`, `/api/test/auth` for a
  session, `?session_token=` to log in), seed realistic data (real hanzi,
  not lorem ipsum), screenshot with Playwright
  (`chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' })`
  in the remote container). Scripts go in `e2e/.scratch/` and are deleted
  before committing.
- Attach by committing the PNGs under `docs/pr-screenshots/<branch-or-pr>/`
  on the PR branch **together with a `README.md` in that folder that embeds
  them with relative paths** (`![Edit tab](02-editor-edit.png)` + a one-line
  caption each). GitHub renders that README with the images when the file is
  opened on the branch, and the PNGs also appear in the PR's "Files changed".
  In the PR body, add a "## Screenshots" section that names the folder path
  (`docs/pr-screenshots/<dir>/README.md`) and lists each shot with its
  caption. Do **not** rely on `<img src="https://…">` or `![](https://…)`
  in the PR body: the GitHub MCP tool used from remote sessions wraps every
  URL in the body in backticks, which breaks image rendering. Keep each image
  under ~500 KB. Once the PR is merged the folder may be deleted in a later
  PR if it is not referenced from docs.
- Docs-only or worker-only PRs are exempt; a PR that changes both must
  include screenshots for the frontend part.
