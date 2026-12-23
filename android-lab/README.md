# 学 Lab — the experimental pure-native Android app

A pure-native Android app (Kotlin + Jetpack Compose) that lives **next to** the solid
hybrid app in `native/`, never instead of it. Same account, same API, same review
events: a review made in either app reaches the other on its next sync, exactly like
two phones. The goal is full feature parity with the web app, with a slicker, more
satisfying feel: springy card flips, rich haptics (composed primitives on the Pixel),
instant synthesized sound effects, confetti, streaks.

Status: **v1 = the study loop** — sign in, sync, study all decks or one deck with all
three card types, example sentences, undo, "Study 10 more", offline study with
background upload, prefetched audio — inside the **same tab bar as the web app** (Study ·
Chats · Progress · More for a student — no Tutor tab since Nov 2026; Students · Chats · Decks · Library · More for a tutor
account). Every other web screen already has a route: it opens natively once built, and
until then a placeholder that opens the main app at the same screen. The checklist and the
work packages are [PARITY.md](PARITY.md); how to add a feature is
[`.claude/skills/native-parity/SKILL.md`](../.claude/skills/native-parity/SKILL.md); the
shared Compose pieces are [docs/UI_KIT.md](docs/UI_KIT.md).

## Installing it (Obtainium)

The Lab app has its own id, `dev.jeromeswannack.chineselearning.lab`, so it installs
beside the main app. CI (`.github/workflows/android-lab-build.yml`) publishes each
build on `main` as a GitHub **pre-release** named `Lab v0.N` (tag `lab-v0.N`, asset
`chinese-learning-lab.apk`), signed with the same key as the main app.

In Obtainium: **Add App** → `https://github.com/jerome3o/claude-for-language`, then in
the app's additional options:

- **Include prereleases**: on
- **Filter release titles by regular expression**: `^Lab`
- **Fallback to older releases**: on (so it walks past newer main-app releases)

The existing main-app entry needs no change: Obtainium skips pre-releases unless an
entry opts in, so it keeps installing `Android v1.N` releases only. (For belt and
braces you can give it the title filter `^Android`.)

**Google Play (internal testing)**: the same builds also go to Play's internal testing track
as `chinese-learning-lab-v0.N.aab` (attached to each pre-release too). Setup, the one manual
first upload, and why a Play install can't update an Obtainium install (Google re-signs it):
[PLAY.md](PLAY.md). `versionCode` is the workflow run number for both channels.

**Chat notifications** (instant pings + Reply from the notification) need a one-time Firebase
setup — two GitHub secrets: [PUSH.md](PUSH.md). Without it the app still notifies while open
(live socket) and every ~15 minutes in the background.

PR builds upload a debug APK as the `chinese-learning-lab-debug-apk` workflow
artifact (debug-signed: uninstall before switching between debug and release). Pushes build
only on `main`; a branch builds through its PR, or with Actions → Android Lab Build → "Run
workflow" when it has none. Core parity tests, app unit tests, the debug APK and the release
build are parallel jobs; on `main` the publish job waits for all of them.

Sign-in opens Google in a Chrome Custom Tab. The worker's
`/api/auth/login?client=lab&nonce=…&challenge=…` carries the app in the OAuth state (`challenge` =
the PKCE S256 hash of a verifier kept in `Prefs.pendingAuthVerifier`) and the callback redirects to
`chineselearning-lab://auth?code=…&nonce=…` (`NATIVE_AUTH_CLIENTS` in `worker/src/services/auth.ts`);
the app only accepts the nonce it generated and trades the one-time code (60 s, single use) with the
verifier at `POST /api/auth/exchange` for the session token (`data/AuthExchange.kt`) — the token never
rides the custom-scheme link. A `session_token=` in the link is never accepted (the old pre-Oct 2026
redirect), and the pending nonce + verifier are used once. Sign out revokes the session on the server
(`POST /api/auth/logout`); Settings → Account & backup → "Sign out of all devices" revokes every session of the account.

## Layout

```
android-lab/
├── core/     Pure Kotlin/JVM — the logic that must match the web app exactly
│   ├── Fsrs.kt         line-by-line port of ts-fsrs 5.2.3 (BasicScheduler, Alea fuzz)
│   ├── CardState.kt    port of shared/scheduler/compute-state.ts (replay, previews, formatInterval)
│   ├── Budget.kt       port of shared/decks/budget.ts (global budget, deck queue)
│   ├── StudyQueue.kt   getStudyQueue / selectNextItem from the web study session
│   ├── Revisit.kt      port of shared/study/revisit.ts — when finished lessons / readers come back ("revisit later", Done for good)
│   ├── AnswerKey.kt    typed-answer checking (shared/text/numberHanzi.ts + AnswerDiff)
│   ├── Pinyin.kt       port of pinyin-pro 3.28.0 `pinyin()` (editors' offline 拼音 fill); dict in resources/pinyin, regenerate: node parity/extract-pinyin-dict.mjs
│   ├── spec/           shared/lesson + shared/reader as JSON trees: validate, diff, export, the exercise catalogue (JsJson = JS semantics)
│   └── JsCompat.kt     JS number/date semantics (toFixed, Math.round, Number→String)
├── parity/   generate-fixtures.ts + fixtures/<feature>.ts: run the web's TypeScript for golden vectors
├── docs/     UI_KIT.md — the shared Compose pieces and how to screenshot them
├── app-common/  Android library shared with the Spanish app (same packages as before, moved from app/):
│                data/Api.kt + api/Http.kt + api/SyncDtos.kt (API client), ApiHosts.kt (custom domain + workers.dev fallback),
│                AuthExchange.kt, CrashLog.kt + CrashUploadWorker.kt + FreezeWatchdog.kt / FreezeRules.kt, MirrorEntities.kt (decks / notes / cards /
│                review events), ServerConfig.kt; ui/theme/Theme.kt, ui/kit/{Buttons,Rows,States,StudyCard,KitHooks}.kt
├── es-app/   the Spanish app — a separate app, see "The Spanish app" below
└── app/src/main/java/…/lab/
    ├── LabApp.kt, MainActivity.kt   singletons (repo, cache, outbox, fx) · sign-in gate + deep links
    ├── data/
    │   ├── Api.kt, Repository.kt, Db.kt, SyncWorker.kt   the core mirror + sync (web: services/sync.ts)
    │   ├── Migrations.kt            Room migrations — never destructive (unsynced events live here)
    │   ├── api/Http.kt              generic authed get/post/put/patch/delete/upload + error sentences
    │   ├── api/<Feature>Api.kt      each feature's endpoints + DTOs (extension functions on Api)
    │   └── platform/                JsonCache (offline feature data), Outbox (offline writes),
    │                                CachedResource, LabPlatform, FeatureSyncs (the sync registry)
    ├── fx/       Sounds (synthesized, SoundPool), Haptics (composed primitives), WordAudio
    └── ui/
        ├── nav/          LabShell (NavHost + tab bar), LabNav (open by web path), NavRules (port of
        │                 tabs.ts / navRole.ts / landing.ts), Routes, WebDestinations, FeatureGraphs (registry)
        ├── kit/          shared Compose pieces (docs/UI_KIT.md)
        ├── placeholder/  "not in the Lab app yet" → open the main app at the same route
        ├── home/ study/  Study tab (+ the tutor-account home) and the session
        ├── more/         More tab and its groups (what is in them: core AppMenu.kt)
        └── decks/ progress/ connections/ library/   tab-root stubs owned by packages C / D / E / G
```

**Adding a screen**: `ui/<feature>/<Feature>Nav.kt` with
`fun NavGraphBuilder.<feature>Graph(nav: LabNav)` registering web-shaped routes
(`composable(Routes.route("/readers/{id}")) { … }`), one line in `ui/nav/FeatureGraphs.kt`,
and navigate with `nav.open(Routes.reader(id))`. Offline data: a `FeatureSync` registered in
`data/platform/FeatureSyncs.kt` that fills the `JsonCache`; offline writes:
`app.outbox.enqueue…` (idempotent endpoints with a client id). Neither needs a schema change.

**Deep links**: `chineselearning-lab:///<web route>` (e.g. `chineselearning-lab:///decks/abc`)
opens that screen, or its placeholder; `chineselearning-lab://auth?…` is the sign-in callback.
Only the app's OWN links (notifications, the widget, conversation shortcuts, PROCESS_TEXT, the call /
audio-lesson services — all sent through the non-exported `.InternalLink` activity-alias,
`ShellLinks.intent` / `viewIntent`) may open any route. A link from outside — a web page, another
app, the launcher's static shortcuts, the hybrid-style `route` extra — reaches only
`ExternalLinks`' allowlist (`ui/nav/MainAppHandoff.kt`: `/`, `/study`, `/coach` with `focus=1` only,
`/analyze`); anything else opens Home. A new way in from the app itself must go through `ShellLinks`.

**Data model**: a local Room mirror of decks, notes, cards, sentence sets and review
events. Review events are the source of truth: a card's scheduling columns are a cache
of `CardScheduler.computeCardState(events)`, recomputed whenever its events change.
Sync mirrors `frontend/src/services/sync.ts`: full sync (`/api/decks` + each deck),
incremental (`/api/sync/changes`, tombstones first), events (`POST /api/reviews`
upload, `GET /api/reviews` cursor download, `DELETE` for undone reviews), sentence sets
(`/api/sentences/changes`), then every referenced audio clip is downloaded for the train.

**Sync speed** (a first sync of 24 decks / 3,000 notes / 9,000 cards / 45k events): deck
downloads run 4 at a time, review pages hold 5,000 events and the next page is fetched
while the current one is written, and card states are replayed ONCE per sync, after the
events are in, in batched transactions (500 cards each, only changed rows written) — never
one transaction per card. Audio downloads run after the sync in their own background job,
outside the sync lock, so the review upload after each rating never waits for them. Every
sync records per-step timings (`SyncStatus.lastRun`: Lab settings → Last sync, and the debug
report's `sync.last_run`); `SyncBenchmarkTest` (opt-in, against a seeded local worker) and
`core/…/ReplayBenchmarkTest` measure it.

## The Spanish app (`es-app/`, `app-common/`)

A **separate** native app for Chinese speakers learning Castilian Spanish, Chinese interface (server side and
accounts: docs/SPANISH_APP.md). It lives in this Gradle project only to share code: `:core` (FSRS, the study
queue, session rules) and `:app-common` — the Lab's API client, sign-in exchange, crash reporting, core mirror
entities, theme and kit pieces, MOVED there with their packages unchanged so the Lab compiles and tests exactly as
before. The web ↔ Lab parity rule does not apply to it; a Lab change must not change it and vice versa.

- **Id / name**: `dev.jeromeswannack.chineselearning.es`, "西语口语" (working name), its own icon and Room file
  (`es.db`), sign-in scheme `chineselearning-es://auth` (`client=es&app=es` on `/api/auth/login`: the e-mail's
  'es' account; the session is checked at `GET /api/es/me` before it is kept).
- **API**: `https://api.jeromelanguage.com`, falling back for the rest of the run to the workers.dev host when the
  domain can't be reached — DNS / connect / TLS handshake, never an HTTP error — the Lab's own `ApiHosts`, now in
  `:app-common` so both apps use one mechanism. Only a request safe to repeat (GET / HEAD, or tagged
  `ApiHosts.Idempotent` like the review upload) is re-sent to the fallback; the token goes only to the two hosts.
- **Wave 1 screens** (`es-app/…/es/ui/`, strings in `Zh.kt`): 登录, 首页 (today's cards — the same
  `StudyQueue.build` as the Lab — and the three v1 features as "即将推出"), the study card (Spanish ↔ Chinese
  meaning, ▶ audio, 重来 / 困难 / 良好 / 简单 → review events, FSRS replay), 设置 (sync, debug report, version,
  sign out).
- **情景对话 voice role-play** (`es-app/…/es/ui/roleplay/`, docs/SPANISH_APP.md): scenario list → push-to-talk
  conversation (the shared `es/audio/EsRecorder`) → 结束 feedback with "＋ 加成口语卡片". `RolePlaySession` is its
  state machine (unit-tested with fakes); needs the network (says so calmly when offline).
- **跟读 shadowing / 动词变位 conjugation drills** (`es-app/…/es/ui/shadow/`, `ui/drills/`, docs/SPANISH_APP.md):
  shadowing sentences of her own cards (0.75× / 1×, her take vs the original) and spoken drills over core
  `es/EsConjugation.kt` (the conjugation engine, parity-tested; its verb table and the drill sets are GENERATED into
  `es/EsConjugationData.kt` by `parity/gen-es-conjugation.ts`). Both work offline (drills then self-checked).
- **Data** (`es-app/…/es/data/EsRepository.kt`): the mirror entities in its own database; every sync downloads
  the decks whole (small accounts) and pages review events from a cursor; ratings are review events uploaded with
  `POST /api/reviews`. Not moved from the Lab: its `Repository` (interwoven with folders, bumps, holds, forgets,
  Up next, sentences and the feature outbox), `Prefs`, `LabScreen` (its back goes through the Lab's take lock).
- **Usage analytics**: the `es.*` lines of the shared catalogue (`shared/analytics/events.ts` + core
  `AnalyticsEvents.kt`, parity-tested), platform `es-android`; `EsAnalytics` queues them in a file (props through core
  `AnalyticsPrivacy`) and uploads to `POST /api/me/usage-events` after each sync.
- **Build / release**: `./gradlew :es-app:testDebugUnitTest :es-app:assembleDebug`;
  `:es-app:recordRoborazziDebug` writes `es-app/screenshots/`. CI: `.github/workflows/android-es-build.yml` —
  GitHub pre-releases `Spanish v0.N` (tag `es-v0.N`, asset `spanish-learning.apk`, Obtainium filter `^Spanish`),
  signed with the same key as the Lab app. No Google Play upload yet.

## Outside the app: widget, shortcuts, notifications (`app/…/shell/`)

The hybrid app's native shell (`native/README.md`), rebuilt local-first. Ids, channels,
shortcut ids and labels are the Lab's own, so both apps install side by side.

- **Widget** (*Lab · due today*): the Study button's count from Room (`TodayCounts.allDecksQueue`
  — the same queue as Home and the session, so it works offline), "about N min", the one-off
  homework due now, and 学 Study / ✏️ Coach. Redrawn after every sync (`dataVersion`), after a
  rating from a notification, by the hourly check and by an inexact alarm just after midnight.
  Settings → App → *Add the home-screen widget* pins it. **Resizable** from 2×1 up; it lands as
  a compact 3×1 row. One layout per size (`ShellRules.WidgetSize`, anchors in `WIDGET_ANCHORS`):
  2×1 学 (the count as a badge on it) + ✏️, 3×1 count + caption + 学 + ✏️, 4×1 the 学 Study
  pill + ✏️, 2×2 count + homework + 学 Study + ✏️, 3×2 and up 学 Study + the labelled ✏️ Coach.
  **The coach is at every size**: ✏️ opens `/coach?focus=1` (`ShellLinks.COACH_TYPE`) — the
  coach's sentence box focused with the keyboard up. Every widget button is a 48dp tap target
  (drawn as a 42dp circle / pill, `shell_icon_*`, `shell_pill_*_tall`). Android 12+ gets a size map
  (`RemoteViews(Map<SizeF, RemoteViews>)`); older launchers get the layout for the size in the
  widget's options, redrawn on resize. A widget placed before this change keeps its old size —
  remove it and add it again to get the compact default.
- **Launcher shortcuts** Study / Coach / Analyze and **select text → Coach (Lab)**
  (`PROCESS_TEXT` → `/coach?text=…`). Every way in is a `chineselearning-lab:///<route>` link (or the
  hybrid's `route` extra), so a screen that isn't native yet opens its placeholder; links from outside
  the app are held to the external allowlist (see "Deep links").
- **Due-card notifications** (`DueCheckWorker`, hourly): sync if online, then — unless it is
  22:00–08:00, notifications are off / not allowed, signed out, a tutor account, or nothing is
  due — the most overdue *seen* hanzi → meaning card due now (never a new card: the new-card
  budget is spent in sessions). *Show answer* reveals pinyin, meaning and the example sentence;
  **Again / Good / Easy** (with the session's intervals) call `Repository.recordReview` — a real
  local event, state recomputed from events, uploaded by sync or the upload worker, so it works
  offline too — then "✓ Good · back in 4d" with *Next card*. A card notification whose card was
  answered elsewhere is withdrawn after the next sync; one still due is never replaced (you may be
  on its answer). **Homework** due today / overdue gets one notification a day per assignment.
- Android 13+ asks for the notification permission once after sign-in; Settings → Notifications →
  *Due-card notifications* switches it all off or asks again. Rules: `ShellRules.kt` (pure,
  `ShellRulesTest`); data + rating: `ShellDataTest`; screenshots: `NativeShellScreenshots`.

## Video calls (`ui/calls/`, `data/calls/`, `core/…/calls/`)

`/calls`, the live call `/calls/:id` and `/calls/:id/review`, on the same API and room protocol
as the web (docs/VIDEO_CALLS.md). Media is Google's WebRTC (`io.getstream:stream-webrtc-android`,
`org.webrtc`): `rtc/WebRtcMedia` (camera 640×480@24, mic, MediaProjection screen share),
`rtc/PeerLink` (the web's one-offerer negotiation, so a phone and a browser connect),
`CallRoomSocket` (OkHttp WebSocket, join ticket, reconnect, server clock). `ui/calls/CallController`
is the port of `useCall.ts` behind interfaces, so it is unit-tested with a fake room / media /
recorder. The mic is recorded as Opus (MediaCodec) in Ogg pages written by `core/…/calls/OggOpus.kt`,
cut into 5-min pieces and 10 s chunks (`PieceRecorder`), uploaded through the Outbox
(`CallUploads`). `CallService` is the foreground service that keeps a call alive with the screen off.
The first time the call screen opens it asks for the microphone, camera, Bluetooth (sound routing)
and notifications (the call's ongoing notification).
The camera always starts on (only a muted mic is remembered, `core/…/calls/CallDevices.kt`). Round 5:
the relationship's tutor leads — "Show for student" puts her stage tile on the student's stage once per
new show (`core/…/calls/CallFollow.kt`, driven by `CallController` through `CallLayoutHolder`), and she
can stop the student's screen share (`ui/calls/CallLead.kt`).

**Device tests** (`app/src/androidTest/`, on a phone or an emulator): only for what the real WebRTC library must show —
`CapturePostHookDeviceTest` (🎧 noise cancellation: the library calls our hook, what it writes is what the other side hears, a
muted mic is silent after it). Run `./gradlew :app:connectedDebugAndroidTest`, or in CI: Android Lab Build → Run workflow →
"device tests" (off by default; nothing else depends on it).

## Usage analytics (`data/analytics/`)

Which screens and features are used — never messages, cards, answers or recordings — so the
admin can ask "has Minghui used feature X?" (docs/ANALYTICS.md). `app.analytics.track("chat.send",
mapOf("kind" to "text"))` (or `Analytics.track(…)` where there is no `app`); the event and its props
must be in the shared catalogue (`core/…/analytics/AnalyticsEvents.kt`, parity-tested against
`shared/analytics/events.ts` — a new event is one line in each) and go through `AnalyticsPrivacy`
before they are queued. Screen views come from the shell's back stack; events wait in their own
`analytics.db` and go up after every sync and every minute in front. Settings → Advanced has the
opt-out switch.

## Crashes and freezes (`app-common/…/data/CrashLog.kt`, `FreezeWatchdog.kt`, `FreezeRules.kt`)

There is no other crash reporting, so the app reports itself (MCP `list_crash_reports`, `recent_errors`):

- **Uncaught exceptions**: the handler writes the stack, POSTs it (`/api/debug/crash`) before the process dies, and the
  next open shows "Last crash" (`LastCrashActivity`, with "Send to Claude").
- **Freezes** (`FreezeWatchdog`, rules in `FreezeRules`): a daemon thread pings the main thread every 250 ms on screen (1 s behind) with an
  **async** message (a frame's sync barrier can't hold it back) and an ordinary one. *Main blocked* = the async ping
  waited 2 s+: the main thread's stack is **sampled every tick while it is stuck** (the stacks it was stuck in, most
  frequent first — not one snapshot taken after it recovered). *UI held* = the async ping answers but the ordinary one
  waits 5 s+ on a lit screen with the app in front: no frame is being drawn (a sync barrier never lifted), with the main
  looper queue. A held ordinary message with the screen off / the app behind is normal and never reported (Dec 2026's
  false "freeze" — main idle in `nativePollOnce` at 1 am — was exactly that; the old watchdog used `Handler.post`). The
  report names the screen (`CrashLog.screen`, from the shell: an analytics route pattern, ids only) and the screens
  before it, is rewritten as it goes (a freeze the app dies in is uploaded at the next start, and shown on "Last
  crash"), and goes up when it ends or after 10 s still frozen. At most 3 per process; a paused process (oversleeping
  watchdog) is never a freeze.
- **System exit records** (`ApplicationExitInfo`, read at the next start): crashes / ANRs (with the thread dump) /
  failed starts / the CPU limit always; system kills only while the app was in use. Each names the screen that was
  showing (`thread` = `screen /study`) from the **process state summary** the watchdog keeps
  (`ActivityManager.setProcessStateSummary`, ≤ 128 bytes: screen, on screen or not, a freeze going on, when the last
  one ended). **"I had to kill it"**: the person swiping the app away / Force stop is reported only as
  `user_closed_frozen` (frozen at that moment, still "on screen" because its pause never ran, or a freeze ended < 2 min
  before) or `user_closed` (killed < 60 s after leaving the screen — a freeze the watchdog can't see, e.g. a screen that
  ignores taps, still gets a time and a screen). Low-priority: the weekly report counts them apart, never as crashes
  (docs/ANALYTICS.md).

If the app freezes: wait ~10 s before closing it (the report is sent at 10 s), or wait for Android's "isn't responding"
dialog and tap **Close app** — that records an ANR with every thread's stack.

## Parity: proving the logic matches

`./gradlew :core:test` first runs `parity/generate.sh`, which bundles
`parity/generate-fixtures.ts` with esbuild and runs it on node. That script calls the
**web app's own** `computeCardState`, `applyReview`, `getIntervalPreviews`,
`getRetrievability`, `formatInterval`, `allocateNewCards`, `normalizeNumbersToHanzi`,
`hanziAnswerKey`… on thousands of seeded cases (400 cards × up to 24 reviews with
realistic timing, 300 budget scenarios, answer edge cases, JS number formatting). Then
`ParityTest` requires the Kotlin to produce **exactly** the same values (doubles compared
for equality). A change to the TypeScript that the Kotlin doesn't follow turns the Lab
build red. CI runs this on every change to `shared/scheduler`, `shared/decks` or
`numberHanzi.ts`.

## Running things

Needs JDK 17+, the Android SDK (`local.properties` → `sdk.dir=…`) and, for the parity
tests, `npm ci` at the repo root.

```bash
cd android-lab
./gradlew :core:test                 # parity + queue engine
./gradlew :app:testDebugUnitTest     # Robolectric tests (screenshot rendering)
./gradlew :app:recordRoborazziDebug  # writes PNGs to app/screenshots/
./gradlew :app:assembleDebug         # app/build/outputs/apk/debug/app-debug.apk

# Sync contract against a real local worker (E2E_TEST_MODE=true in worker/.dev.vars):
LAB_E2E_API=http://localhost:8787 ./gradlew :app:testDebugUnitTest --tests '*SyncContractTest*'
```

**Unit tests never reach production.** Robolectric starts the real app, whose API is production, so every
Test task runs with `-Dlab.test.blockProductionApi=true` (`build.gradle.kts`) and
`ProductionApiGuard` (app-common `data/`) routes any request to our production hosts (`*.jeromelanguage.com`,
`*.workers.dev`, `*.pages.dev`) to a dead proxy: it fails at once, as offline. Use a `MockWebServer` (or a
local worker, as above) for anything a test must answer. Before Dec 2026 a CI run sent ~200 placeholder
requests (`/api/notes/n1/…`, `/api/relationships/rel1/…`) to production — the weekly security report's
"401s from cloud IPs".
