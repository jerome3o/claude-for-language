# Audio pipeline (TTS)

By default every clip the app speaks with comes from **MiniMax**, model **`speech-2.8-hd`**, voice
**`Chinese (Mandarin)_Radio_Host`** (the clear "theatre" voice), stored card clips at speed **0.8** (the admin's
`card_speed`, Dec 2026 — 0.6 before; "Card speed" below), MP3 32 kHz / 128 kbps mono (`worker/src/services/tts/settings.ts`). Since Oct 2026 **Azure Speech** is a
second provider and Google a third; which one speaks, in what order and in which voices is an
admin setting (**/admin/audio**, see "Providers" below).

## Providers (MiniMax · Azure Speech · Google)

Oct 2026: MiniMax refused every call with `2053 insufficient credit`, and Google's voice is poor,
so the pipeline got a provider layer and an admin page.

| Piece | Where |
|---|---|
| Settings (validation, voice catalogues, speed mapping, defaults) | `shared/tts/config.ts` (`TtsConfig`, `mergeTtsConfig`, `DEFAULT_TTS_CONFIG`) |
| Stored settings | D1 `tts_settings` (one row, migration 0107); `services/tts/config.ts` `loadTtsConfig` (cached 30 s per isolate) |
| The providers (HTTP + decode + error classification) | `services/tts/providers.ts`: `minimaxProvider`, `azureProvider` (`buildAzureSsml`, `classifyAzureError`), `googleProvider` |
| Limiter + account pause per provider | `durable/tts-limiter.ts`, one instance per `idFromName('minimax' \| 'azure' \| 'google')` |
| Calls + fallback order | `services/audio.ts`: `callProviderTTS` (slot → call → report), `synthesizeOrdered`, `shouldTryNextProvider`, `combineProviderFailures` |
| Admin | `routes/audio-settings.ts` (`GET|PUT /api/admin/audio/settings`, `POST /api/admin/audio/sample`, voice pool: `GET /api/admin/audio/minimax-voices`, `POST /api/admin/audio/pool-sample`), page `/admin/audio`, MCP `audio_settings_get` / `audio_settings_update` / `audio_minimax_voices` |
| Lab app (`/admin/audio`, More → Admin → Audio providers) | `android-lab/…/ui/admin/AdminAudioScreen.kt` + `AdminAudioViewModel.kt` on the same endpoints; the page's validation (`mergeTtsConfig` problems for a whole draft), catalogues, `providerRate`, `effectiveVoicePool` and `utils/ttsOrder.ts` are ported to `core/…/admin/TtsSettings.kt`, parity-tested (`parity/fixtures/tts-admin.ts` → `TtsAdminParityTest`, 600 seeded drafts). Retry failed / Run backfill / Reset ask first there (they cost money or change everything) |

**Settings** (`TtsConfig`):
- `stored_order` — providers tried, in order, for clips that are **kept**: stored clips (word, card
  sentence, sentence set) and `/api/practice/tts` (lesson / chat clips both apps cache for good).
  Default **`["minimax"]`** (= the behaviour before providers).
- `live_order` — for live playback nobody keeps (`/api/conversations/:id/tts`, role-play replies).
  Default **`["minimax", "google"]`**.
- `upgrade_backup_clips` (default **on**) — see "Current" below.
- `upgrade_backup_window_days` (1–60, default **null** = no limit) — with the upgrade on, remake only the
  backup clips of notes that come up within N days; see "Upgrade window" below.
- `voice_pool` (default **[Radio Host]**) — the MiniMax voices new sentence clips are spread over; see "Voice pool" below.
- `card_speed` (default **0.8**, 0.5–1.0) and `accepted_card_speeds` (default **[0.6]**) — the speed new stored clips are
  made at and the older speeds whose clips stay current; see "Card speed" below.
- per provider: `enabled`, `max_rpm` (hard cap; the limiter learns below it), `voices` for the roles
  `default` / `female` / `male`, `speed_factor`. MiniMax's `female` default is **Kind-hearted Auntie** since Dec 2026
  (`DEFAULT_MINIMAX_FEMALE_VOICE`; News Anchor before — see "Voices removed by ear").
A provider that is disabled or has no secrets is skipped at run time (still listed in the order).

**Fallback.** Each provider in the order is tried through ITS limiter. An **account pause** (no
credit / bad key), "not configured" or a failure → the next provider. A **plain rate limit** (the
limiter's wait, MiniMax 1002, HTTP 429) → the next provider only for an interactive caller (someone
is waiting); background work (pump, queue) waits for the first provider rather than spending the
backup on every clip. When nobody could speak: wait (the shortest wait asked for) if any provider
asked to wait, else a clip failure (`tts_clip_failures`, reasons joined `base_resp 2013 …; azure http 500 …`).

**Current.** Each provider has its own stored-clip settings hash (MiniMax: the old formula, so clips
made before providers stay current; Azure / Google: provider | voice | rate | encode). A clip is
current when its signature carries an **acceptable** hash (`storedClipPolicy`): the first usable
provider's always; every provider of the stored order's while the first one is **unavailable**
(account-paused); and always when `upgrade_backup_clips` is **off** — then a backup's clip is current
**whatever settings it was made with** ("Backup clips are kept" below). So with `["minimax", "azure"]`
while MiniMax has no credit, Azure clips are current and the backfill makes missing ones with
Azure; once MiniMax answers again they become `old_voice` and the pump remakes them with MiniMax
(upgrade on). Moving another provider FIRST makes the backfill remake every clip with it (upgrade on).
The R2 `tts-cache/` key is per provider + voice + rate (MiniMax's key unchanged); only clips of a
provider in the stored order are kept there.

### Card speed (Dec 2026)

Jerome: "Generate new audio at 0.8 rather than 0.6. Faster generation also changes the way they speak." New stored clips
(word, card sentence, sentence-set rows) are made at MiniMax speed **0.8**; the ~165k clips made at 0.6 are **kept and
stay current** — no mass remake.

- **Settings**: `TtsConfig.card_speed` (0.5–1.0, default 0.8; `/admin/audio` → "Card speed", MCP `audio_settings_update
  { card_speed }`) and `accepted_card_speeds` (≤ 4 speeds, default `[0.6]`). The code default is 0.8, so production
  follows it on deploy with **no settings call** (the stored row has no `card_speed`, `mergeTtsConfig` fills the
  default). To pin it explicitly later: `audio_settings_update({ card_speed: 0.8 })`; to go back:
  `audio_settings_update({ card_speed: 0.6 })` (0.8 clips then need `accepted_card_speeds: [0.6, 0.8]` to stay current).
  `TTS_SPEED_OVERRIDE` (wrangler var, unset) still wins over both. `services/tts/settings.ts` `houseSpeed(env, config)`.
- **"Accepted older speeds"** (`acceptedOlderCardSpeeds`, `buildStoredClipPolicy`): the house voice, every pool voice
  (× its factor) and each backup's default voice at every accepted speed are in `acceptableHashes`
  (`policy.minimaxHashes` for MiniMax) — the same idea as the voice pool's extra hashes. So a 0.6 clip is current in
  `ensureClip`, the backfill's SQL and the counts (`old_voice` unchanged); a clip at any other speed is still old.
  Taking 0.6 OUT of the list would make every 0.6 clip old voice (~165k remakes): never without Jerome asking.
  The upgrade window's backup hashes include the older speeds too (so a due Azure clip at 0.7 is still upgraded).
- **Azure** keeps its mapping `rate = 1 + (speed − 1) × 0.75`: **0.8 → 0.85** (`<prosody rate="-15%">`), 0.6 → 0.7.
  Its clips are kept backups anyway ("Backup clips are kept").
- **Each clip's rate travels in its key**: `getUniqueAudioKey(id, rate)` → `generated/<id>_<rand>-r80.mp3` (the speed
  asked for on MiniMax's scale: the card speed, a pool voice's speed, or a picked speed); a key without `-r…` is an
  older clip (0.6). The devices read it (`clipRateFromKey`) for "Listening speed" below — no new column, works offline.
- **Not changed**: practice / lesson / conversation clips (`TTS_SPEED` 0.6 and their own speeds).
- Tests: `tts-policy.test.ts` (made at 0.8, key `-r80`), `tts-providers.test.ts` (Azure 0.85; acceptable hashes incl.
  0.6), `tts-voice-pool.test.ts`, `tts-upgrade-window.test.ts`, `sentence-audio-pick.test.ts` ("the card speed").

### Listening speed (Dec 2026)

Jerome: "I'm getting better at hearing things — I'd like to start speeding the audio up, and keep speeding it up a
little over time." Settings → Listening & voices → **Listening speed**: how fast every STORED card clip plays on the device, as a
**fraction of natural speech** (not a multiplier, because clips are made at different rates: 0.6, 0.8, or a sentence's
picked speed). Free, instant, offline: nothing is regenerated.

| Piece | Where |
|---|---|
| The rule (target, ramp, clip rate from key, playback rate) | `shared/study/listeningSpeed.ts` (tests `listeningSpeed.test.ts`); Lab `core/ListeningSpeed.kt`, parity-tested (`parity/fixtures/listening-speed.ts` → `ListeningSpeedParityTest`) |
| Setting | `users.listening_speed` (JSON `{ target, ramp, ramp_max, ramp_from }`, migration 0192, NULL = default); `PUT /api/profile/listening-speed { listening_speed }` (`routes/listening-speed.ts`); carried by `/api/auth/me` and `/api/sync/changes` as `listening_speed` |
| Web | `services/listeningSpeed.ts` (localStorage mirror), `hooks/useAudio.ts` `useNoteAudio` (`player.setRate(listeningRateFor(key))`), `components/study/SentenceListenExercise.tsx` (× its 🐢), `components/settings/ListeningSpeedSetting.tsx`, `pages/StudyPage.tsx` (the end-screen line) |
| Lab | `data/ListeningSpeedStore.kt`, `Prefs.listeningSpeed`, `fx/WordAudio.kt` (`play` / `playClip`: `PlaybackParams.setSpeed(x).setPitch(1f)`), `ui/settings/ListeningSpeedSettings.kt`, `StudyScreen.kt` `DoneView` |

- **Playback**: each clip plays at `target / its own rate` (`playbackRateForClip`), clamped **0.5–2.0**, pitch kept
  (web `applyPlaybackRate` → `preservesPitch`; Lab Sonic time-stretch). A clip's rate comes from its key (`-r80`),
  **0.6 when the key doesn't say**. Only stored card clips (`generated/…` keys) — a person's recording, a tutor's
  model take, Tone ear's clips (judging pitch: always 1×) and the device voice fallback are never changed.
  Covered: the word, the card's sentence, sentence-set sentences, the Sentence round, listening cards, Hard mode's
  "Sentences by ear" (its 🐢 slows the listening speed further).
- **Slider**: 50 % – 100 % of natural speech in 5-point steps. **Default "As made"** (`target` null): every clip plays as
  it was made — the older clips at 60 % (today's experience, nothing changes for him) and the newer ones at 80 % (what
  he asked for with the faster generation). We chose this over moving the default to 80 % (which would speed every
  existing clip up 1.33× overnight) or keeping 60 % (which would slow every new clip back down to the old pace and
  undo the change he asked for). "Back to “As made”" resets it.
- **"Speed up slowly"** (off by default): +3 points of natural speech (≈ +0.05× at 60 %) every 14 study days (the
  4 am study day) since `ramp_from`, never past **his max** (default 85 %). Turning it on while "As made" starts at
  60 % (the speed of nearly every clip he has). Moving the slider / the max or flipping it restarts the count today
  and keeps what he hears now (turning it off keeps the reached speed). The step is computed on the device, never
  stored; the session end screen says it once — "🎧 Audio is now 63% of natural speech — change in Settings" — the
  device remembers the last target it showed (web `listening-speed-seen-v1`, Lab `Prefs.listeningSpeedSeen`).
- Saving: web like the other study settings (device at once, PUT; offline → "try again when you have a connection");
  Lab through the Outbox. Analytics `settings.listening_speed { field, target_pct, ramp, ramp_max_pct }`,
  `study.listening_speed_step { target_pct }`.

### Upgrade window (Dec 2026)

While MiniMax was out of credit Azure made ~124k clips (110k sentence-set rows, 8.5k words, 5k card
sentences). Remaking every one with MiniMax once it was back would cost a lot of credit for clips nobody
will hear for months, so the upgrade can be limited to the words **coming up soon**:
`upgrade_backup_window_days` = N (admin `/admin/audio` → "Only for words coming up within", MCP
`audio_settings_update`). With `upgrade_backup_clips` on, the first provider available and a window set
(`buildStoredClipPolicy` → `policy.upgradeWindow`):

- **Every backup clip stays current** (`acceptable` = the whole stored order, as with the upgrade off): it
  is played, synced and never replaced by an ordinary clip message, `ensure-audio` or a lesson clip lookup.
- The backfill's **`upgrade` tier** (after `google`, before `old_voice`) picks the backup clips — word,
  card sentence (clue) and sentence-set rows — of the notes in the window, **soonest due first**, and makes
  them under `upgradeClipPolicy(policy)` (the backups' hashes not current), so `ensureClip` remakes them
  with the first provider. Queued copies carry `upgrade: true` (`audio_backfill_run { limit }`).
- **The window** (`services/tts/backfill.ts` `upgradeWindowSpec` / `windowCte`, one SQL CTE; the owners'
  cutoffs go in as one JSON parameter):
  - a card in learning / relearning / review (queue ≠ 0), not suspended (`card_holds`), with
    `next_review_at` ≤ the end of the owner's study day + N days (`studyCutoffMs(userStudyDay(…))` + N × 24 h:
    their time zone and "New day starts at", shared/study/studyDay.ts) — overdue cards included;
  - a note ⚡ bumped to today (`study_bumps` open) and the first (N + 1) × 3 (the default daily new-card
    budget) notes of the owner's **Up next** list — counted as due now;
  - the notes of an open one-off homework deck (`assignments` kind deck, mode one_off / both, active, due
    by then or undated; `item_ids` when the part names them) — due on its due date;
  - owners = accounts that opened the app in the last 30 days (`UPGRADE_WINDOW_ACTIVE_MS`) and the admin:
    an abandoned account's overdue pile is not "coming up".
  - **Not included**: new cards the deck queue will introduce (the budget allocator needs the whole
    queue). Once introduced they are learning cards due within minutes, so the next pass (≤ an hour, the
    hourly cron) picks them up; until then the Azure clip plays.
  - Days passing need nothing: each pass computes the window from now, so newly due notes join it.
- **Shared notes**: a student's copy in the window makes its tutor's clip once and shares it (the usual
  `shareFromSource`), even when the tutor's own note is not due; every row sharing the old key moves too.
- **The Azure clip is replaced only once the new clip exists** (`ensureClip`'s swap: fresh key, swap while
  the row still points at the old key, old object deleted only when unreferenced). A failed / refused
  MiniMax call leaves the Azure clip as it is.
- **Cost scope**: `audio_backfill_status.upgrade_window` = `{ days, providers, clips (to remake),
  kept_backup_clips, by_kind, eta_minutes, eta_at, summary }` ("upgrade window: 5 days → 3,120 clips to
  remake with MiniMax (~2 h at the current rate); 120,000 Azure Speech clips kept"); `kinds.*.upgrade` /
  `backup_kept`; the window's clips are in `backlog`. **Before turning it on**:
  `audio_backfill_status({ upgrade_window_preview_days: 5 })` (`GET /api/admin/audio/backfill?upgrade_window_preview_days=5`)
  adds `upgrade_window_preview`, the same numbers for that window whatever the settings are (read-only).
  The admin page's Backlog card shows the window's line.
- Pacing is unchanged: the pump at **batch** priority through the limiter, no new cost-guard group.

### Backup clips are kept (Dec 2026)

Azure's `speed_factor` went 0.75 → 0.5 → 0.75 while MiniMax was back and `upgrade_backup_clips` was off:
every Azure clip made under the other speed carried a settings hash that was no longer Azure's current
one, so it counted as `old_voice` and the pump remade it — **with MiniMax** (~1,900 clips an hour, up to
~107k sentence-set rows). A backup is a stand-in: its own settings changing must never cost a remake.

- **Kept providers** (`policy.kept` / `keptStored`, `buildStoredClipPolicy`): every backup of the stored
  order (all but the first) — unless the upgrade is **on with no window** and the first provider is
  available (then every backup clip is upgraded, as before). So: upgrade off, an upgrade window, or the
  first provider paused → the backups are kept.
- A kept provider's clip (its `audio_provider` column — `azure`, `gtts` for Google — and a non-NULL
  signature) is **current whatever its settings hash**: never `old_voice`, never picked, never replaced by a
  clip message, `ensure-audio` or a lesson clip lookup (`clipIsCurrent` / `backfillFinds` in
  `services/tts/clips.ts`; the SQL `notCurrent` in `services/tts/backfill.ts`). Not remade with the backup
  either. An **edited text** is still remade (the signature's text half must match), and a clip without
  provenance (NULL signature: a custom voice, before providers) is not kept.
- The **first provider's** own settings (MiniMax voice / model / speed) are judged exactly as before: a
  change makes its clips `old_voice`.
- **With an upgrade window** the `upgrade` tier picks a backup's clips of the window's notes by provider
  (any settings hash), and `upgradeClipPolicy` drops the backups from `kept` for them, so they are remade
  with the first provider; the rest are kept.
- **Counts**: `kinds.*.backup_kept` = the kept backup clips (outside the window when there is one),
  counted in `current`, not in `backlog`; `stored_clips.kept_backup_providers` names the providers.

### Voice pool (Dec 2026)

Jerome: "I kind of want a diversity of accents… I only want Mandarin ones… keep them normal." Until Dec 2026 every
stored clip was the one house voice (Radio Host). Now new **sentence** clips are spread over a pool of plain,
standard-Mandarin MiniMax voices that he picks by ear; **word clips keep the house voice** (the card's own word stays
in one familiar voice for tone work; the variety is in the example sentences, where hearing different speakers is
the point).

| Piece | Where |
|---|---|
| Curated voices (id, plain name, gender, one-line note) | `shared/tts/config.ts` `MINIMAX_POOL_VOICES` |
| The curation rule, the effective pool, the pick | `shared/tts/voicePool.ts`: `voicePoolExclusion`, `effectiveVoicePool`, `pickPoolVoice` (tests `voicePool.test.ts`) |
| Setting | `TtsConfig.voice_pool: [{ id, speed_factor }]` (default `[Radio Host]`), validated by `mergeTtsConfig` (curated ids only, ≤ 12, factor 0.8–1.2) |
| "Current" + making clips | `services/tts/config.ts` `voicePoolSpecs` → `StoredClipPolicy.pool`; `services/tts/clips.ts` `poolVoiceFor`; `services/audio.ts` `TTSOptions.poolVoice` (tests `tts-voice-pool.test.ts`) |
| Admin | `/admin/audio` → **Voice pool** card; `GET /api/admin/audio/minimax-voices`, `POST /api/admin/audio/pool-sample`; MCP `audio_settings_update { voice_pool }`, `audio_minimax_voices` |

- **Which voices may be in it.** Only MiniMax's `Chinese (Mandarin)_…` system voices, kept to adult, neutral, clear
  speakers: Radio Host (house), Male Announcer, Gentleman, Sincere Adult, Reliable Executive, Gentle Youth,
  Kind-hearted Auntie, Warm-hearted Aunt (News Anchor and Mature Woman until Dec 2026: removed by ear, below). Left out by `voicePoolExclusion` (matched on the id, the name
  and MiniMax's description): Cantonese; dialects / regional accents (HK Flight Attendant, Southern Young Man, anything
  describing a dialect or region); children, teens and every "Boy" / "Girl" voice (Crisp Girl, Soft Girl, Intellectual
  Girl, Bashful Girl…, Straightforward Boy, Pure-hearted Boy); elderly voices (Humorous Elder, Kind-hearted Elder,
  Gentle Senior); cute / sweet / soft / breathy / whispering styles (Sweet Lady, Warm Bestie, Cute Spirit, Lyrical Voice,
  Wise Women — the last by the denylist, its name gives nothing away); character / role voices (Stubborn Friend,
  Unrestrained Young Man, Arrogant Miss). The older non-"Chinese (Mandarin)" ids (presenter_female, female-yujie…) are
  not offered. A test keeps the curated list clean of every rule.
- **Which voice a sentence gets.** `pickPoolVoice(pool, sentence text)`: FNV-1a of the text, so a sentence keeps its
  voice (the tutor's note and every student copy, a remade clip). With both genders in the pool, half the sentences go
  to each, then a voice of that gender; so a male-heavy pool still sounds balanced. Applies to sentence-set rows and
  card sentence clues (`kind` `sentence` / `clue`) made by `ensureClip`; never to words; a pool of one voice changes
  nothing (no `poolVoice` is passed).
- **Speed.** Every pool voice speaks at the card speed (0.6, or `TTS_SPEED_OVERRIDE`) × its `speed_factor` (default 1;
  0.8–1.2 for a voice that is noticeably faster or slower), MiniMax's `voice_setting.speed`.
- **Never stale (the rule that matters).** Each pool voice's settings hash is `settingsHash(model, voice, speed)` — the
  house voice's own formula, so the house voice's hash is unchanged — and every pool hash is in `acceptableHashes`.
  So **adding voices marks no existing clip stale** and triggers no re-generation of the 100k+ clips; a MiniMax clip
  in any pool voice on the current model is current. Taking a voice OUT of the pool, or changing its speed factor,
  makes that voice's clips `old_voice` (remade by the backfill in a voice still in the pool) — say so before doing it.
  Changing the house voice is unchanged (every clip remade).
- **Backups.** The pool is MiniMax-only: when Azure stands in, it speaks its own default voice and records its own
  hash, exactly as before (`synthesizeOrdered` applies the pool voice to MiniMax only).
- **The per-user voice gender** (`users.voice_gender`, `admin_set_user_voice_gender`) is unaffected: it is the
  *sender's* voice when their chat messages are read aloud (and the learner's part in audio lessons), through the
  conversation voices, never a stored clip. Stored clips are shared (one clip per sentence row, shared with student
  copies), so they cannot follow a per-user preference.
- **Admin page** (`/admin/audio` → Voice pool): every curated voice with a ▶ sample, a checkbox and, when ticked, a
  speed factor; the house voice is always ticked; "In the pool: n female · m male"; **Check MiniMax's voice list**
  shows MiniMax's live list with what the rule leaves out and why. Saved with the other settings (sticky Save).
- **Samples**: `POST /api/admin/audio/pool-sample { voice, speed_factor? }` → `POOL_SAMPLE_TEXT`
  (我们明天早上一起去公园散步吧。) in that voice at the card speed × factor, through `callProviderTTS` (MiniMax's limiter,
  interactive), made ONCE and kept in R2 `voice-samples/pool-v1/<voice>-<speed>.mp3` (the page also keeps it for the
  visit), so replaying costs nothing. Cost-guard group `tts`. E2E stand-in (silent clip) checked first.
- **MiniMax's list**: `GET /api/admin/audio/minimax-voices` calls `POST https://api.minimax.io/v1/get_voice
  { voice_type: "system" }` (key in the Authorization header, never logged) and returns the `Chinese (Mandarin)_` voices
  with MiniMax's description, `curated`, `in_pool`, `excluded` (the reason) and `missing_from_minimax`. No TTS cost.
  E2E stand-in checked first.
- **Devices**: nothing changes. Both apps play stored clips by R2 key (web `cachedAudio`, Lab `files/audio/<key>`); a
  sentence clip in another voice is just another key.

### Voices removed by ear (Dec 2026)

Jerome tried every voice in the 🔁 New audio picker and wanted two **gone from the app entirely**: **News Anchor**
(`Chinese (Mandarin)_News_Anchor`, "speaks Cantonese-sounding Mandarin") and **Mature Woman**
(`Chinese (Mandarin)_Mature_Woman`, "sounds weird").

- **One list**: `REMOVED_MINIMAX_VOICES` in `shared/tts/config.ts` (id, name, gender, reason). They are kept there,
  not just deleted, so nobody adds them back: `voicePoolExclusion` returns the reason first, so `audio_minimax_voices`
  / the admin's **Check MiniMax's voice list** show them as `excluded: "removed by ear (Dec 2026): sounds Cantonese"`
  / `"… sounds weird"`.
- **Offered nowhere**: not in `MINIMAX_POOL_VOICES` (the pool card on `/admin/audio` and the 🔁 New audio picker's
  chips — both apps read the chips from `GET /api/sentences/:id/audio-choices`, the Lab has no copy), not in
  `MINIMAX_VOICES` (the role dropdowns), not in the conversation catalogue (`shared/lesson/voices.ts` /
  Lab `ConversationVoices.kt`: Settings → Listening & voices → Conversation voices, conversation rotation, chat read-aloud, role-play persona
  voices, clips), not in the card "Regenerate audio" voice lists (web `MINIMAX_VOICES` in `frontend/src/types.ts`,
  Lab `CardExtrasLogic.kt` / `ChatApi.kt`), not in `DATES_VOICES` (→ Kind-hearted Auntie) nor the audio lessons'
  MiniMax speakers (→ Kind-hearted Auntie + Presenter female). The default female conversation / chat voice is now
  the first shipped one, **Presenter (female)**; a learner's saved selection or per-conversation pick naming a
  removed voice is simply ignored (unknown id). An old card-regenerate request naming one gets the house voice.
- **Refused by every settings write**: `mergeTtsConfig` answers `… was removed by ear …` for a pool entry or a role
  voice (`PUT /api/admin/audio/settings`, MCP `audio_settings_update` → 400); the picker's preview refuses them (not
  curated).
- **A stored setting still naming one keeps working**: `parseStoredTtsConfig` drops it before validating — a role
  voice reads as that role's default, a pool entry is left out and **the rest of the pool is kept** (never the
  fall-back to `[house]`, which would make every other pool voice's clips `old_voice`). Production's row had
  `female: "Chinese (Mandarin)_News_Anchor"` explicitly: it reads as Kind-hearted Auntie from the deploy on, with no
  settings call. Saving the settings once (or `audio_settings_update({ providers: { minimax: { voices: { female:
  "Chinese (Mandarin)_Kind-hearted_Antie" } } } })`) makes the row say so.
- **No remake.** The MiniMax `female` role voice is in no stored clip's settings hash (stored clips are the `default`
  voice, the pool voices and the accepted older speeds; `storedClipHash`, `voicePoolSpecs`), so changing it marks no
  clip `old_voice` (tested: the policy's acceptable hashes are identical with News Anchor or Kind-hearted Auntie as
  `female`). It only names the voice a female speaker maps to on MiniMax when another provider's voice id is asked for,
  and the admin's ▶ female sample. Changing the conversation / chat / Dates / clip defaults makes new practice clips
  lazily (prefetch, first play), a handful per lesson / chat — no backfill.
- **Clips already made in them keep playing**: stored clips play by R2 key (devices + `GET /api/audio`); a clip he
  picked in one (a `p…` signature) stays current whatever the settings; previews are untouched. `POST
  /api/practice/tts` still **serves** a removed voice (`PLAYABLE_LESSON_VOICE_IDS`; `conversationProviderVoice`
  keeps it as it is on MiniMax, by its gender on a backup) — an older app version or an item already stored on a
  device (a Dates round) asks for it and gets its cached clip, never a 400. New code never asks.
- Tests: `shared/tts/voicePool.test.ts` ("voices removed by ear"), `shared/lesson/voices.test.ts`,
  `shared/chats/voice.test.ts`, `shared/study/listeningSpeed.test.ts`, worker `sentence-audio-pick.test.ts` ("voices
  removed by ear"), `tts-providers.test.ts`, E2E `admin-audio.spec.ts`, `sentence-audio-pick.spec.ts`.

**Voices.** Stored clips use each provider's `default` voice (sentence clips: a pool voice, above). Conversation lines and chat
read-aloud still pick a MiniMax catalogue voice (`shared/lesson/voices.ts`, `shared/chats/voice.ts`
— unchanged on both apps); MiniMax speaks it as is, another provider maps it by the catalogue
voice's **gender** to its `female` / `male` voice (`voiceRole`, `providerVoice` in
`services/tts/config.ts`); the app's own voice → `default`. (Two same-gender speakers in one
dialogue therefore share Azure's voice of that gender.) MiniMax voice samples
(`/api/conversation-voices/sample`) stay MiniMax only.

**Speed.** Card clips use MiniMax's scale (0.6). Another provider's
rate = `1 + (speed − 1) × speed_factor` (clamped 0.5–2): Azure's default factor **0.75** → cards
**0.7** (`<prosody rate="-30%">`). Conversations do NOT go through the factor — see "Conversation
audio" below. Google 1.0 (its `speakingRate` = the
speed, as before). Azure **HD voices** (`…:DragonHDLatestNeural`, `…:DragonHDFlashLatestNeural`)
take no `<prosody>` — they speak at their own pace (the hash records `own`) and exist only in some
regions (eastus, westeurope, southeastasia).

**The device's own voice** (Web Speech `utterance.rate`, Android `TextToSpeech.setSpeechRate`; only
when no clip can be had) speaks at **`DEVICE_SPEECH_RATE` = 0.7** (`shared/tts/config.ts`; Lab
`ChatVoice.DEVICE_SPEECH_RATE`, parity-tested) — the same slow-but-natural pace as Azure's card
rate. The Lab app used to leave Android at its default 1.0: on a Pixel that is Google's TTS engine,
and new example sentences were read "really fast in the Google Translate voice" (Oct 2026).

**New sentence sets.** A set made by Generate gets the clips a provider can make within ~4 s in the
request; the rest go on `tts-queue` at **interactive** priority (ahead of the backfill). ▶ on a row
that has no clip yet asks `POST /api/sentences/:id/ensure-audio` (`ready` + `audio_url` · `queued` ·
`failed`) and shows **"Audio coming…"** while it waits (every 4 s, ≤ 30 asks; web `SentenceSet` +
`awaitSentenceAudio`, Lab `SentenceAudioWait`) instead of reading the row in the device voice; the
device voice only when the clip can't be made or there is no connection.

**Azure Speech.** `POST https://<AZURE_SPEECH_REGION>.tts.speech.microsoft.com/cognitiveservices/v1`,
`Ocp-Apim-Subscription-Key: <AZURE_SPEECH_KEY>`, `Content-Type: application/ssml+xml`,
`X-Microsoft-OutputFormat: audio-24khz-96kbitrate-mono-mp3`. Errors: 401 / 403 → account pause
(`azure http 401` — the recovery's `resetAccountFailures` covers it); 429 → rate limit; 400 / 415 →
permanent for this text; 5xx → transient. The free tier (F0) allows 20 requests per 60 s, so the
default `max_rpm` is **15** (the limiter starts at 8/min and learns up to it). Curated voices:
Xiaoxiao 晓晓 (default, female), Xiaochen, Xiaoyi; Yunxi 云希 (male), Yunjian, Yunyang; HD Flash /
Dragon HD variants. Secrets `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION` (GitHub Actions secrets of
the same names, pushed by deploy.yml only when set); unset = Azure is skipped.
`GET /api/admin/audio/settings?azure_voices=1` lists the region's zh-CN voices (read-only; proves the key).

**Admin page `/admin/audio`**: a card per provider (configured? missing secrets, paused / working,
learned RPM, last success / error, enable, max RPM, voices per role with ▶ samples via
`POST /api/admin/audio/sample { provider, voice?, role?, text?, speed? }` — through that provider's
limiter, nothing kept), ↑↓ ordering for stored and live, the upgrade toggle, the backlog with
**Retry failed now** / **Run backfill**, sticky Save. `audio_backfill_status` also returns
`providers` (the same per-provider state) and `stored_clips` (effective order, current providers).

## Conversation audio (speed, voices, delivery)

Conversation exercises are a listening exercise, so their lines are clearly slower than native but
still natural, and the learner can tune them (Jerome, Oct 2026: with MiniMax out of credit Azure
spoke them at 0.925 — "way too fast").

**Speed = the provider's own rate** (1 = its natural pace), clamped to the part of its range that
still sounds natural (`PROVIDER_RATE_RANGE`, `shared/tts/config.ts`):

| Provider | API range | Sounds natural | Conversation default (`conversation_rate`) |
|---|---|---|---|
| MiniMax `voice_setting.speed` | 0.5–2 | 0.5–1.2 (the model re-synthesises at the pace; cards are 0.6) | **0.85** |
| Azure `<prosody rate>` | 0.5–2 (x-slow 0.5, slow 0.64) | 0.6–1.2 (neural zh-CN voices drag and smear syllables below ~0.6) | **0.75** |
| Google `speakingRate` | 0.25–4 | 0.6–1.2 (WaveNet turns robotic below ~0.6) | **0.8** |

The default is an admin setting per provider (`/admin/audio` → "Conversation speed", MCP
`audio_settings_update` `providers.<id>.conversation_rate`); a learner's own speed replaces it.

**Preferences per account** (`users.conversation_audio`, migration 0110, JSON per
`shared/lesson/conversationAudio.ts`; `GET|PUT /api/conversation-audio`, on `/api/auth/me` as
`conversation_audio: { prefs, provider, provider_name, default_speed }`, cached on the device):
`speed` (null = default), `delivery`, a preferred voice per gender per provider (the first speaker of
that gender in every conversation) and per-conversation voice choices (`exercise_voices`,
`"<provider>:<conversation key>"`, newest 200 kept). PUT merges key by key, so two devices editing
different conversations never clobber each other.

**Which voices**: `provider` = the first stored provider, the next while it is account-paused
(`activeConversationProvider`). The device resolves each conversation in THAT provider's own
voices (`resolveConversationAudio`: MiniMax = the account's enabled lesson voices, rotated per
dialogue as before; Azure / Google = their catalogues minus HD voices, which ignore the speed); a
voice of another provider (a fallback) is mapped by gender on the server (`conversationProviderVoice`).

**Delivery** (natural / conversational / calm / cheerful, `deliveryParams`): Azure
`<mstts:express-as style>` only where the voice has the style (Xiaoxiao: chat / calm / cheerful;
Yunxi: chat / narration-relaxed / cheerful; Yunjian: narration-relaxed / cheerful; Xiaoyi: gentle /
cheerful; Xiaochen, Yunyang: none), MiniMax `voice_setting.emotion` (calm, happy); Google none.
Unsupported = spoken naturally, never an error. Pitch is not offered: shifting a neural voice's
pitch sounds artificial quickly.

**Clips**: `POST /api/practice/tts { text, voice_id, speed, kind: 'conversation', delivery,
regenerate? }` → `cachedConversationTTS(…, { conversation })`: R2 `tts-cache/v2/c-<sha256 of
conv|model|voice|rate|style|text>.mp3`; `regenerate` skips the lookup and overwrites. Devices key
conversation lines by text + voice + delivery + speed (web `conversationClipKey`), so a change makes
new clips on the next play / prefetch and old ones age out of the LRU cache.

**The ⚙︎ Audio menu** on every conversation exercise (study session, homework pass, catalogue
trial; `components/lesson/ConversationAudioSheet.tsx`, Lab: the same sheet): speed chips, a voice
per speaker (Automatic + the provider's voices), delivery, **Regenerate audio** (every line made
again, then played). Applies on the device at once and PUTs the change; offline the controls are
off with "needs internet" and playback uses what is cached. Settings → Listening & voices → Conversation voices has the
speed + delivery too. Analytics: `lesson.conversation_audio_*`.

## Why this exists

Cards "sounded robotic" mostly because they had **no clip at all**: the device then read the
word with its own TTS (web `speechSynthesis`, Lab Android `TextToSpeech`). Clips went missing
because MiniMax rate-limits by requests per minute (`1002 rate limit exceeded(RPM)`), every
path called it at full speed with 3 retries inside the request, a rate-limited clip was left
empty, and nothing came back for it. A bulk import came out ~95 % silent.

## The pieces

| Piece | Where | What |
|---|---|---|
| Settings + signature | `services/tts/settings.ts` | model / voice / speed / encode → `s<hash>`; each stored clip records `<settings hash>.<text hash>` |
| Rate limiter | `durable/tts-limiter.ts` (DO `TTS_LIMITER`, one instance per provider) + `services/tts/bucket.ts` (pure) | token bucket at the LEARNED rate (AIMD, below; hard cap `MINIMAX_RPM` = 55, ceiling `MINIMAX_RPM_MAX` = 60), burst ≤ 5 → never more than rpm + burst in any minute |
| Account pause | `services/tts/account.ts` (pure + the failure-reset SQL), held by the same DO | no credit / bad key → every call paused 5 → 60 min, one probe per pause, auto-recovery (below) |
| The MiniMax call | `services/audio.ts` `callMiniMaxTTS` | the ONLY function that calls MiniMax: slot first, then the call, outcome reported back |
| Clip worker | `services/tts/clips.ts` `ensureClip` | one clip (word / card sentence / sentence-set row): idempotent, key swap, shared copies |
| Queue | `tts-queue` (`services/tts/queue.ts`) | one clip per message + the backfill pump; `max_concurrency` 2, batch 4 |
| Backfill | `services/tts/backfill.ts`, `cron.ts`, `schedule.ts` | the backlog in priority order; nightly + hourly crons |
| Admin | `routes/audio-backfill.ts`, MCP `audio_backfill_status` / `audio_backfill_run` / `audio_retry_failed` / `audio_tts_compare` | account problem, counts, limiter, throughput, ETA, retry failed clips |
| Devices | web `services/noteAudioEnsure.ts` + StudyPage; Lab `NoteAudioFixer` | ask for a missing / broken clip; "Audio coming…" |

## Rate limit

- **Every** MiniMax call goes through `callMiniMaxTTS`: stored word / sentence clips, sentence
  sets, conversation lines (`/api/practice/tts`), chat read-aloud and listening-mode
  pre-generation (`services/chat/message-audio.ts` → `tts-cache.ts`), Claude role-play replies,
  voice samples, the admin calibration.
- Two priorities. **interactive** (a card just made / edited, a tap on ▶, ensure-audio, a chat
  message): any token, may wait up to 8 s for one. **batch** (backfill, imports, sentence-set
  jobs, deck "regenerate all"): also needs a token from a slower bucket (60 % of the rate by
  day, 90 % at night) and never takes the last global token — a tap is served next.
- MiniMax `1002` / `1039` / HTTP 429 → the limiter empties both buckets and blocks (15 s
  everyone, 60 s batch); the message is **requeued with a delay (60 s)** — never retried inside
  the request. A rate limit is not a failure.
- Our own limiter's "wait" (any provider): see **Queue churn** below — a batch clip the backfill
  would find is left to the pump; any other refused clip books its slot and comes back then; an
  interactive one after the wait it was given (three times, then it counts as batch).
- No Google fallback for stored clips (Google Wavenet is "pretty terrible"). A clip that can't be
  made now waits in the queue. See "Google fallback" for the only live exceptions.
- The DO logs `{"type":"tts_limiter", …}` once a minute with tokens and last-hour counts, and
  `event: rpm_changed` / `minimax_rate_limited` whenever the learned rate moves.
- **A waiting tap reserves the next token**: when an interactive caller is told to wait, batch may
  not take a token until its retry time + 5 s. At 9/min the burst is ONE token, so without this a
  pump worker polling for a slot could take every token from under a waiting tap.

## Queue churn (bookings, the pump, paused providers)

16 Oct 2026: tts-queue processed ~250k messages and the TtsLimiter DOs took ~525k calls to make
~19k clips (~13 messages per clip; Azure 778 OK vs 12,238 refused in one hour), costing Queues
operations, DO requests and Workers Logs. Every refused batch clip came back 30–60 s later, up to
60 times, and asked MiniMax's (out-of-credit) limiter first each time. Now (`services/tts/queue.ts`,
`bucket.ts`, `limiter.ts`, `known-pauses.ts`; simulation in `tts-churn-sim.test.ts`: ~1.1 messages
and ~3 limiter calls per clip for 600 queued missing clips, 2 and 2 for forced remakes, same
throughput):
- **Left to the backfill**: a BATCH clip message the limiter refuses whose clip the backfill would
  find by itself (missing, or not made with a current settings hash — `backfillFinds`) is acked and
  dropped; the pump is nudged (one `pump` message a minute per isolate at most). The pump is the
  one paced producer of stored clips, in priority order.
- **Bookings** (`BucketState.bookings`): a refused batch caller may book its place in the limiter's
  line — the next free batch slot (`retryAfterMs` + a `ticket`). A queue message that must come back
  (a forced remake, a text edited under a current hash, a broken key) is requeued with the slot as
  its delay and the ticket in the body (`ticket: { provider, at }`); a pump / lesson-audio worker
  that waits in process books within its deadline and sleeps until the slot. A holder presenting
  its ticket gets the token (one batch token of debt allowed, since the slots already are the pacing,
  so a delivery a second late costs no requeue); a caller without one waits behind any booking due
  within an interval. A booking nobody claims stops holding others back 2 s after its time and is
  dropped after 30 s. In memory only (a DO restart forgets the line; holders then just compete).
  Interactive callers ignore the line. `snapshot()` shows `bookings` / `bookings_until`.
- **Interactive** clip messages are requeued after the limiter's wait at most
  `INTERACTIVE_REQUEUES` (3) times; after that nobody is waiting and they are treated as batch.
- **The pump** rests `PUMP_IDLE_DELAY_SECONDS` (30 s) after a tick that made nothing, so it never
  loops faster than clips come.
- **Paused providers are skipped without a call**: an account pause the isolate has seen (an
  `acquire` answering `account`, or an account error from the provider) is remembered for at most
  `KNOWN_PAUSE_MAX_MS` (2 min) — the provider is skipped without asking its DO, and the probe /
  `audio_retry_failed` still take effect within 2 minutes. Cleared by a clip from that provider, a
  settings save and `audio_retry_failed`.
- **Logs**: one `{ type: "tts_queue", <status>: n }` line per queue batch that made or failed
  something (never one per refused clip); refused-and-dropped clips are counted as
  `rate_limited_left_to_backfill`.
- `lesson_audio` deliveries wait up to `LESSON_AUDIO_SLOT_WAIT_MS` (15 s) for a booked slot per clip
  instead of giving up on the first refusal.

## Account problems (no credit, bad key)

Oct 2026: the Starter plan was cancelled before the pay-as-you-go top-up reached the API key, and
every call answered `base_resp 2053 insufficient credit`. Each clip recorded that as its own
failure, climbed the 10 min → 24 h retry ladder and 715 word clips ended up waiting until the next
day. An account problem is not about the clip, so (`services/tts/account.ts`):

- **Account codes**: `2053` insufficient credit, `1008` insufficient balance, `2056` plan quota for
  this 5-hour window, `1004` auth failed, `2049` invalid key, HTTP `401` / `403`
  (`MINIMAX_ACCOUNT_CODES` / `MINIMAX_ACCOUNT_HTTP`). `1004` used to be "permanent" per clip (7 days).
- `callMiniMaxTTS` reports `account_error` to the limiter and returns `rateLimited: true` +
  `account: <code>`: the caller waits, exactly like a rate limit — **no `tts_clip_failures` row,
  no attempt burnt**. A batch clip message is left to the backfill (others requeue after the pause, ≤ 5 min a hop); the pump sleeps; this isolate then skips the provider without a limiter call for ≤ 2 min (Queue churn).
- The limiter **pauses every call** (all priorities): 5 min, then 10, 20, 40, 60, 60… Calls that
  were already in flight when the pause began don't lengthen it. While paused `acquire` answers
  `{ granted: false, account: <code> }` at once (an interactive tap doesn't wait 8 s) and the
  denials don't count as demand for the AIMD.
- After a pause the next caller is the **probe** (one at a time; others wait for it, a probe that
  never reports frees the gate after 60 s). A clip, or MiniMax's own rate limit, **clears** the
  problem: clips whose last failure was an account error are due again now (attempts 0,
  `resetAccountFailures`) and the pump starts. Another account error doubles the pause. A network
  blip / 5xx / refused text proves nothing: the next caller probes again.
- **ntfy** (`NTFY_TOPIC`): one ping when the problem starts, one when it clears.
- State lives in DO storage key `account` (survives deploys). `audio_backfill_status` shows it
  first: `account_problem: { code, message, since, last_error_at, errors_in_a_row, paused_until,
  probing }` (null = fine) and `clips_waiting_on_account_errors`.
- **`audio_retry_failed({ error_code? })`** (`POST /api/admin/audio/retry-failed`): failed clips
  due now with attempts 0 — account errors (default), one code (`2053`, `401`) or `"all"`; also
  ends a running pause so the next call probes at once, and starts the pump. Use it after fixing
  the account instead of waiting for the next probe.
- **Balance**: MiniMax publishes **no balance / usage API for pay-as-you-go keys** (the error-code
  page says "check your balance on the platform"; the only quota endpoint,
  `GET /v1/token_plan/remains`, is for Token Plan subscription keys and refuses PAYG keys).
  `audio_backfill_status.account` says so (`balance: null`, `balance_api: false`).

## Google fallback

With the default settings Google's voice is only ever a stand-in for **live playback that nobody
keeps** (it is in `live_order`, not `stored_order`), while MiniMax can't speak (rate limit, account
pause). Anything stored — by the server or on a device — uses the stored order instead.
`generateConversationTTS` / `cachedConversationTTS` take `allowGoogleFallback` (default **off**) =
"use the live order"; a clip of a provider outside the stored order is never put in R2
`tts-cache/`. The table below describes the defaults; an admin can put Azure (or Google) in the
stored order at /admin/audio.

| Path | Kept where | Google fallback |
|---|---|---|
| Stored clips (word, card sentence, sentence set: `ensureClip`, ensure-audio, generate-audio, backfill) | R2 + both apps | **never** — queued; the device shows "Audio coming…" |
| `POST /api/practice/tts` (lesson exercises, conversation voices, readers' page audio, quests, chat Read aloud / listening clips, in-call activities) | the device keeps it **forever** (web `ttsCache`, Lab `LessonMedia` / `ChatClips`) | **never** — `503 { retryable: true }`; the device voice covers the moment and the next play / prefetch tries MiniMax again. (Before Oct 2026 a Google stand-in returned here was cached on the phone for good — why lesson / homework audio "ended up with the Google voice".) |
| Chat listening-mode pre-generation (`services/chat/message-audio.ts`) | R2 `tts-cache/` | **never** (background) |
| Voice samples (`/api/conversation-voices/sample`) | R2 | **never** (`generateMiniMaxTTS`) |
| `POST /api/conversations/:id/tts` (Lab's Read-aloud fallback when nothing is cached) | played once | **yes** (`provider: 'gtts'` in the response) |
| Claude role-play replies (`/ai-respond`, `/ai-opener`) | played once with the reply | **yes** |

Old Google clips already stored on the server are the backlog's `google` tier (regenerated by the
pump). Clips a phone cached before this change stay on that phone until its cache is cleared.

### The learned rate (AIMD)

The plan's real RPM is not known to the code (Starter = 10/min; pay-as-you-go = 60/min; it may
change without notice). The limiter learns it (pure logic `services/tts/bucket.ts`
`adaptiveBounds` / `initialAdaptive` / `rollAdaptive` / `noteRequest` / `noteRateLimited`,
unit-tested in `tts-limiter.test.ts`):
- first run: **8/min**; afterwards the persisted rate (DO storage key `adaptive`, with the last 30
  changes) — a restart or deploy keeps what was learned;
- **×1.25 (at least +2/min)** after each full minute in which someone was refused a slot (there was
  demand — an idle minute proves nothing; neither does an account pause) and MiniMax never said
  1002 / 429: 9 → 12 → 15 → 19 → 24 → 30 → 38 → 48 → 55, i.e. 8 busy minutes from the old Starter
  rate to the cap (it was +2/min: 23 minutes);
- **×0.5** on a 1002 / 1039 / 429 (plus the 15 s / 60 s block above); the minute that started with
  the 1002 earns nothing;
- floor **2/min**; ceiling `MINIMAX_RPM_MAX` (default 60) and `MINIMAX_RPM` when it is set (a hard
  cap: what we allow ourselves whatever the learning says).
- `wrangler.toml` ships `MINIMAX_RPM = "55"` (pay-as-you-go: 60/min for T2A, since Oct 2026; it
  was 9 on the 10/min Starter plan). The learned rate finds the real limit below it; a 1002 halves it.

## Provenance and the key swap

`notes.audio_voice / audio_model / audio_settings`, the same three for `sentence_clue_audio_*`,
and `note_sentences.audio_*` (migration 0103). NULL = made before provenance = "old voice".
A clip is **current** when its signature equals `<current settings hash>.<hash of its text>`,
so a changed hanzi / sentence is stale too.

`ensureClip`:
1. current → nothing (idempotent per row × field × settings × text);
2. a student's copy of a tutor deck → copy the tutor's current clip; else (no clip) the tutor's
   older one for now; else make the **tutor's** clip once and share it;
3. generate → fresh R2 key → `UPDATE … WHERE id = ? AND url IS <the key we started from>`
   (someone else changed it meanwhile → ours is dropped) → every other row pointing at the old
   key moves too → old object deleted only when nothing references it
   (`deleteUnreferencedAudio`) → `updated_at` bumped (notes: SQLite datetime; note_sentences:
   ISO), so `/api/sync/changes`, `/api/sentences/changes` and `/api/audio-manifest` carry the new
   key; both apps' caches are keyed by R2 key, so a new key is simply downloaded.
4. Failures (not rate limits) go to `tts_clip_failures` with growing retry times
   (10 min → 1 h → 6 h → 24 h; permanent errors 7 days) so one bad row never blocks the backlog.

## Backfill

Tiers (`selectBackfill`), each word → card sentence → sentence set:
1. missing clips of notes with a card due within 48 h;
2. missing clips in Jerome's (`ADMIN_EMAIL`) and recently active (opened ≤ 7 days) accounts;
3. other missing clips;
4. Google-made clips;
5. `upgrade` — only with an upgrade window: backup-provider clips of notes coming up within it, soonest
   due first ("Upgrade window" above);
6. MiniMax clips with other settings (old voice / model / speed, or NULL provenance) — and a backup
   provider's clips when the upgrade is on with no window. A kept backup's clips are never here, whatever
   their settings ("Backup clips are kept").

The **pump** (`{ kind: 'pump' }` on tts-queue) picks 9, works them 3 at a time at batch
priority (paced by the limiter), then sends itself again; it stops when nothing is left. One
pump at a time (a lease in the limiter DO). Crons (`wrangler.toml`, UTC):
- `0 23 * * *` and `0 0 * * *`: act only when it is **midnight in London** (23:00 UTC in BST,
  00:00 UTC in GMT) → night mode for 7 h (batch may use 90 %) and start the pump;
- `37 * * * *`: nudge the pump, so the backlog keeps draining by day at low priority.

## New audio on one sentence (Dec 2026)

> Since "Pick the voice and speed" (below) the menu's 🔁 New audio opens the voice + speed picker; the one-tap remake
> endpoint below stays for older app builds.

Jerome, on a card's back: 没有咖啡了他只好喝茶 "pauses after 他 instead of after 了". The long-press menu of an
example sentence (docs/STUDY_SESSION.md "Sentence practice history") offered only Hide; now it also has **🔁 New
audio**, in both apps, on the answer side's list and in the Sentence round.

- **Endpoint** `POST /api/sentences/:id/regenerate-audio` (`worker/src/index.ts` → `services/tts/remake.ts`
  `remakeSentenceClip`) → `200 { status: 'ready', audio_url }` · `503 { status: 'busy', retry_after_ms }` (Retry-After)
  · `502 { status: 'failed' }`. Only the owner of the sentence's note (`db.getNoteSentenceById`, 404 otherwise —
  tutors have no sentence-set view of a student's notes). The card's own sentence (`<note>-card`) works too: its
  clip is the note's clue clip, and row + note stay one clip.
- **The same stored-clip path**: `ensureClip(…, { force: true, priority: 'interactive', maxWaitMs: 8 s })` — the
  provider's limiter at interactive priority (`callProviderTTS`), a fresh R2 key swapped in only while the row still
  points at the old one, every row sharing the old key moved, the old object deleted once unreferenced,
  `updated_at` bumped so both apps' syncs carry the new key. **First provider only**: `stayOnBusy` (TTSOptions /
  EnsureClipOptions) keeps a BUSY first provider (rate limit, our limiter's wait) from being swapped for a backup's
  voice — the remake answers "busy" instead; an account-paused first provider still falls through to the next, as
  everywhere. Nothing is queued: the learner taps again.
- **Another voice** ("Voice pool" above): the remake passes `avoidVoice` = the row's current `audio_voice`, so with a
  pool of 2+ voices the new clip is spoken by ANOTHER pool voice (a voice that reads this sentence badly is not just
  asked again). The menu then says **🔁 New audio · another voice** (`sentenceNewAudioLabel`, Lab
  `SentenceHistory.newAudioLabel`); with only the house voice in the pool, plain **🔁 New audio**. The pool's size
  reaches the devices as `/api/auth/me` `sentence_voice_pool` (cached: web `services/sentenceVoicePool.ts`, Lab
  `Prefs.sentenceVoicePool`).
- **Cost**: the `tts` cost-guard group (`costGroupFor`) and on top **30 remakes an hour per user**
  (`CLIP_REMAKE_PER_HOUR`, `isClipRemake`, the D1 `rate_limit_counters` window — a stuck finger can't remake a
  thousand clips); 429 "You've made new audio 30 times in the last hour…". `cost-guard.test.ts`.
- **E2E**: under `E2E_TEST_MODE` the maker is a stand-in checked FIRST (`e2eRemakeTts`: a silent MP3 stored under a
  fresh key, provider `minimax`), so the swap, the sync and the device cache run for real.
- **Devices**: web `services/sentence-sets.ts` `remakeSentenceAudio` + `components/study/useSentenceNewAudio.ts`
  (the sheet: `SentenceHideSheet` `newAudio`); Lab `CardTools.remakeSentenceAudio`, `StudyViewModel.remakeSentenceAudio`,
  `ui/study/SentenceNewAudio.kt`, `SentenceHideUi.kt`. Offline → "Needs a connection", nothing asked (a 30 s timeout
  on the web). Made → the new key on the device's row (and the note's clue clip for the card's own sentence), the
  clip downloaded into the audio cache before it plays, the old key's cached file dropped; the sheet closes and
  the new clip plays. Analytics `study.sentence_new_audio { outcome: ready | busy | failed | offline | limited,
  where: list | round, ms }`.
- **The pause itself** was the TEXT, not the voice: the clip is read from the row's `hanzi` as stored (no provider
  or route strips punctuation), and the sentence had no comma between its clauses. The generators asked for it:
  the sentence-set prompt's "One clause. At most one comma, only for … 因为…所以…" and the simple top-up's "one
  clause, no comma, about 5–10 characters" (which also makes a comma-less sentence count as Simple) led the model to
  run two clauses together; the card-sentence prompt (`/api/notes/:id/generate-sentence-clue`) said "Do NOT use
  commas … the text-to-speech system may cut off at commas". All three now say: two clauses ALWAYS have their
  comma (没有咖啡了，他只好喝茶。); to keep a sentence simple drop the second clause, never the comma. 🔁 New
  audio does not change the text (edit or hide the sentence); the sentences already stored get their commas back
  from the admin repair below.

## Putting the commas back (Dec 2026)

The stored sentences written under the old prompts (card sentences `notes.sentence_clue` and sentence-set rows
`note_sentences`) get their missing clause commas back, and a new clip — Jerome approved after #914. A one-off,
re-runnable ADMIN job: `services/sentence-commas/` (`rules.ts` pure, `job.ts` the run), `routes/sentence-commas.ts`,
MCP `repair_sentence_commas` / `repair_sentence_commas_status` (docs/MCP.md), tables `sentence_comma_runs` /
`sentence_comma_checks` (migration 0189).

- **Candidates** (`classifySentence`, pure, unit-tested): SQL narrows to rows with no ，/,/、/； yet; then a
  sentence whose body (final marks aside) has any clause mark (，、；：or a second sentence) is skipped. A **twin** —
  the same words WITH a comma elsewhere in the note (the card sentence vs a set row) — fixes it with no model call.
  Otherwise ≥ 8 Han characters and a clause-join signal: 了 or 吧/啊/呀/呢/嘛 before a pronoun, a linking word inside
  the sentence (所以 but not 之所以, 但是, 可是, 不过, 然后, 而且, 因此, 否则, 于是, 要不然), an opener (如果, 要是,
  假如, 虽然, 尽管, 因为, 既然, 即使, 就算, 不管, 无论, 只要, 除非, 为了) with ≥ 4 characters after it, a time clause
  (的时候 / 以后 / 之后 / 以前 / 之前) before a pronoun.
- **The model**: batches of 25 in ONE `structuredCall` (`SONNET_MODEL`, forced tool `punctuate_sentences`, thinking
  off, system prompt cached, the last attempt on `HAIKU_MODEL`): per sentence `changed: false` or the sentence with
  its comma. ≈ $0.4 per 1,000 sentences sent (≈ 60 input + 30 output tokens each; `estimateCommaUsd`); twins cost
  nothing. E2E_TEST_MODE: `fakeCommaClient` (a comma at the first signal) is checked before any real call.
- **The hard check** (`checkCommaFix`): with the punctuation out the characters are IDENTICAL, same order; only ，
  is inserted (≤ 3, between two characters, never next to another mark or inside quotes) plus at most one 。/？/！
  at the end of a sentence that had none (a final mark alone = unchanged). Anything else is refused and the
  sentence keeps its text. **Pinyin** (`punctuatePinyin`): the stored pinyin is lined up with the characters
  (`alignWordSyllables`) and gets "," after the syllable before each comma (and the final . ? !) — words are never
  regenerated; a comma that would split a pinyin word refuses the fix; pinyin that can't be lined up (tone
  numbers …) is left as it was (`pinyin_kept`).
- **The write** goes through the content service, `repunctuateSentence` (`services/content/sentences.ts`; refuses
  anything but punctuation), compare-and-set on the text read: a card sentence through `db.repunctuateNoteClue`
  (notes.updated_at → `/api/sync/changes`; its card row follows via `syncCardSentences`, and a set row now saying
  the same words is merged into it), a set row through `db.repunctuateNoteSentence` (every row of the note touched →
  `/api/sentences/changes`; the cached breakdown is kept — same words). The clip is then stale (its signature
  includes the text): `{ kind: 'clip', priority: 'batch' }` on tts-queue — `ensureClip` through the provider's
  limiter, the old key swapped and deleted once unreferenced, devices download the new key.
- **A run**: `POST /api/admin/sentence-commas/runs { scope: <user id / email> | "all", dry_run = true, limit }`
  (admin; cost guard `jobs`). Card sentences first, then set rows, in id order; on card-check-queue
  (`{ kind: 'sentence_commas', jobId }`); progress (phase + cursor + counts + sample) saved after every batch; a
  delivery hands itself on after 45 s. One run at a time (a run touched in the last 15 min is returned instead).
  - **dry run**: nothing written; counts EVERY candidate in scope (`candidates`, `twins`, `for_model`, `by_signal`),
    sends the first `limit` (20, ≤ 50) to Claude for a before → after sample, `estimate_usd` for a real run.
  - **real run**: at most `limit` (300, ≤ 5000) sentences worked on — run again to continue. Each decision is a
    `sentence_comma_checks` row (fixed / unchanged / rejected, by a hash of the text), so a sentence is never asked
    about twice (an edited one is looked at again); a failed call records nothing and is asked again next run.
- Run it on Jerome's account first (dry, then real), then `scope: "all"`.

### Stray foreign words (Dec 2026)

A stored sentence read 她connais原谅你一次就不错了 — a French word inside the hanzi; its pinyin skipped it and the
voice read it aloud.

- **The rule** (ONE function, `sentenceScriptProblem` / `strayLetters` in `shared/cards/sentenceScript.ts`, unit
  tested): a Chinese sentence is Han characters, Chinese punctuation and (sparingly) digits. Any other letter run —
  Latin, accented, full-width, Greek, Cyrillic, kana, hangul … — is a stray foreign word, except the explicit
  `LOAN_TOKENS` (KTV, WiFi / Wi-Fi, OK, AI, PM2.5, T恤's T, X光's X …; single letters only as capitals) and letters
  that are part of the card's own word (卡拉OK). `cardTextProblems` does not cover it (and is parity-tested with
  the Lab app), so this sits beside it.
- **New sentences can't have one.** Every generator checks it and drops / re-asks through its normal path: the
  sentence-set generator (`keepSimpleSentences` → structuredCall asks again when nothing is left; its prompt has
  rule 7), the card-sentence generator (`POST /api/notes/:id/generate-sentence-clue`: asked once more, else 502),
  🎧 Tone ear (`cleanToneSentences`), the clues of cards made from calls (`calls/report.ts`), chat flashcards,
  ✨ enrich words and recording cards (the clue is left out). The content service refuses a NEW `sentence_clue` with
  one on create (`noteInputProblem`) and edit (`updateNote`; an unchanged old clue never blocks another edit), so
  Claude's card tools, Generate deck and MCP get the message and retry. `CARD_STANDARD` says it too.
- **The stored ones** are a class of their own in the repair job above (`classifySentence` → `letters`, checked
  before the comma rules; SQL also picks any row with such a letter via GLOB). They go in the same batches, each
  marked `[foreign word: "connais" · the card's word: 原谅 · English now: "…"]`; Claude returns the sentence with
  the word taken out or the obvious Chinese in its place, and `english` when the English no longer matches (else the
  old English is kept). `checkLettersFix`: no stray letters left, the card standard's HARD rules, the card's word
  still in it, every Han character of the original kept in order with ≤ 4 added per foreign word. The pinyin is
  then REBUILT by the app — `appPinyinWithWord` (the card's word read as the card reads it) / `appPinyin`, i.e.
  `wordsPinyinLine`, word-joined — the only case where the repair makes new pinyin. Written by
  `rewriteSentenceText` (content service; a set row's cached breakdown is dropped — the words changed) and its clip
  queued at batch priority. One that can't be validated (or Claude says it can't be saved) is dropped by
  `dropSentence`: a set row is deleted (the note touched, so devices drop it; the Sentence round's / listening
  card's normal top-up writes new ones), a card sentence is cleared from its note (its clip deleted once
  unreferenced).
- **Report**: `counts.letters` / `letters_fixed` / `letters_dropped` (a dry run: would be), sample rows with
  `via: 'letters'`, `before` / `after`, `english_before` / `english_after`, `pinyin_after`, outcome `would_fix` /
  `would_drop` (dry) or `fixed` / `dropped`, and a line in `summary`.

## Pick the voice and speed (Dec 2026)

Jerome: "On the long-press 🔁 New audio for a sentence: let me choose between a few voices and the speed with a slider,
listen to it, regenerate if I want, and then confirm." 🔁 New audio (above) no longer remakes at once: it opens a small
panel **in the same sheet** (both apps, the answer side's list and the Sentence round).

- **Voice chips**: every curated pool voice (`MINIMAX_POOL_VOICES`, not only the ticked pool; News Anchor and Mature
  Woman were removed by ear in Dec 2026, "Voices removed by ear" above), the clip's current voice marked "· now" and
  chosen (none when its voice is no longer a chip). **Speed slider**: the GENERATION speed, 0.5–1.0 in 0.05 steps, "slower … natural", starting
  at the admin's card speed (0.8), with words ("80% · A little slow"; `shared/tts/clipChoice.ts`, Lab `ClipChoice`).
- **▶ Preview** → `POST /api/sentences/:id/audio-preview { voice, speed, discard? }` → `{ status: 'ready', preview_key,
  voice, speed }` · 503 busy · 502 failed · 400 (not a curated voice / speed out of range). MiniMax only (a backup would
  speak another voice): `callMiniMaxTTS` → `callProviderTTS` (its limiter, interactive, ≤ 8 s). The take is stored in
  R2 under a fresh `generated/<row>-sentence_<rand>-r<speed>.mp3` key with `customMetadata` (owner, sentence, voice,
  speed, model, text hash) and **written to no row**: the sentence keeps playing its old clip. The device plays it (at
  his listening speed). **↻ Try again** = another preview with the same settings (MiniMax's takes vary); `discard` = the
  take it replaces, deleted if unreferenced. Changing a chip / the slider after a take shows "Changed — ▶ Preview to
  hear it" and greys ✓ Use this.
- **✓ Use this** (the `.sheet-footer` / `SheetScaffold` footer) → `POST /api/sentences/:id/audio-preview/use
  { preview_key }` → `{ status: 'ready', audio_url }` · 404 gone (not his take of this sentence) · 409 changed (the
  sentence's text changed since). No provider call: that exact take becomes the clip — `writeClip` (the row only while
  it still points at its old key) + `moveSharedKey` + the old object deleted once unreferenced, `updated_at` bumped so
  syncs carry it. The card's own sentence (`<note>-card`) picks its note's clue clip. Then the sheet closes and the new
  clip plays (web `adoptSentenceClip`, Lab `CardTools.adoptSentenceClip`: the row, the note's clue, the cache).
- **A per-sentence override that sticks**: the signature is `pickedClipHash(model, voice, speed)` (`p…` instead of
  `s…`, `services/tts/settings.ts`). `clipIsCurrent` / `backfillFinds` (`services/tts/clips.ts`) and the backfill's SQL
  (`notCurrent`: `LIKE 'p%'`) treat it as current whatever the admin's voice, pool, card speed or provider order — the
  backfill, a pool change and the upgrade never "fix" it back. Only an **edited text** remakes it (the text half of the
  signature must match), in the normal pool voice. 🔁 again replaces it with a new pick.
- **Student copies**: one clip per sentence row, shared by key — a tutor's pick moves to the student copies sharing the
  old clip (and a student's pick on his copy moves the tutor's row too, as every 🔁 New audio always did).
- **Closing without using a take**: `POST /api/sentences/:id/audio-preview/discard { preview_key }` (best effort, free);
  any take that slips through is unreferenced `generated/` and the storage cleanup collects it after 7 days.
- **Choices**: `GET /api/sentences/:id/audio-choices` → `{ voices, current_voice, current_speed (from the key),
  speed (the card speed), min_speed, max_speed, step }`. Owner only on every route (`db.getNoteSentenceById`).
- **Cost**: preview AND use count against the **30 an hour** remake cap (`CLIP_REMAKE_PATHS`) and the `tts` cost-guard
  group; choices / discard are free. **E2E**: `e2ePreviewMaker` (a silent clip, length by speed) is checked FIRST.
  Offline → the menu's button is off, "Needs a connection".
- **Analytics** `study.sentence_audio_pick { action: open | preview | retry | use | close, outcome, where, voice_index,
  speed_pct, takes, ms }` (the voice as its index in the curated list, never a name).
- Code: worker `services/tts/remake.ts` (`sentenceAudioChoices`, `previewSentenceClip`, `useSentencePreview`,
  `discardSentencePreview`), routes in `index.ts`; web `components/study/SentenceAudioPicker.tsx`,
  `useSentenceNewAudio.ts`, `SentenceHideSheet.tsx`, `services/sentence-sets.ts` (`sentencePickStep`,
  `adoptSentenceClip`); Lab `ui/study/SentenceAudioPicker.kt`, `SentenceNewAudio.kt` (`SentencePickOps`, `PickOutcome`),
  `data/api/SentenceAudioPickApi.kt`, `StudyViewModel.sentencePick`. Tests: `sentence-audio-pick.test.ts`,
  `cost-guard.test.ts`, `SentenceSet.newAudio.test.tsx`, Lab `SentenceNewAudioTest`, E2E `sentence-audio-pick.spec.ts`.

## Lesson audio prefetch

Oct 2026: in a homework mini lesson in the Lab app, a scramble's answer played a few seconds after
Check — often on the next card. The clip was fetched only when it had to play: a one-off homework
lesson is never in today's rotation, so the sync never prefetched it, and `/api/practice/tts` made it
then and there (an R2 `tts-cache/` miss = a MiniMax call). Now every clip is on the phone before
Check is pressed:

- **One list of clips** — `lessonAudioClips(spec, resolveConversation)` (`shared/lesson/audioClips.ts`,
  Lab `core/…/LessonAudioClips.kt`, parity-tested by `parity/fixtures/lesson-audio.ts`): per exercise,
  the default-voice texts it speaks (`exerciseTtsTexts`: a scramble's answer, choice / match /
  listen options, translate / describe references, note sentences, dictation, oral-expression
  question / hints / example…) and every conversation line in its speaker's voice at the resolved
  speed / delivery (`resolveConversationAudio`). `orderClipsForPrefetch(clips, current)` = that
  exercise first, then the ones after it, then the earlier ones, each clip once.
- **Sync** (`prefetchCustomLessonMedia`, Lab `LessonStore.prefetchMedia`): the lessons
  `lessonsToPrefetch` picks — today's, every lesson with OPEN homework (one-off passes included),
  the locked / unlocked ones and the next 3 new ones — 3 clips at a time, only while online.
- **Opening a lesson** (web `hooks/useLessonAudio.ts` in `StudyCustomLesson`, Lab
  `LessonRuntime.prefetchOpenLesson` from `LessonPlayer`): every clip still missing is fetched at once,
  the exercise on screen first; moving on refocuses (`createClipPrefetcher` / `LessonAudioPrefetcher`,
  3 at a time). Not from the editor preview (its text changes as it is typed).
- **One request per clip**: a clip being fetched is joined, never asked for twice (web `ttsCache`'s
  in-flight map, Lab `LessonMedia`'s per-key lock) — pressing Check while it downloads just waits.
- **No late audio**: the player's `speak` is cache-first; when the exercise changes, a clip still on
  its way is dropped (web `createLessonSpeaker().cancelPending`, Lab `LessonAudio.cancelPending`; its
  download still finishes into the cache) — it never plays on a later exercise. A playing clip plays on.
- **Server pre-generation** (`worker/src/services/lesson-audio.ts`): every write of a `custom_lessons`
  row (create, assign / homework copy, update, push update, session-notes agent) queues
  `{ kind: 'lesson_audio', lesson_id }` on **tts-queue**. The consumer re-reads the lesson, computes the
  owner's clips (their conversation voices / speed / delivery, as their device resolves them) and
  `ensurePracticeClip`s each into R2 `tts-cache/` at BATCH priority through the limiter (an R2 HEAD
  first; stored order only); ~40 s per delivery then it sends itself again; a rate limit puts it back
  ≥ 60 s later (≤ 20 times). So a device's fetch is an R2 hit.
- Analytics `lesson.audio` when a lesson closes: `hits` / `misses` (fetched when asked for) /
  `stale` (dropped late) / `max_wait_ms` / `clips` / `prefetched` — counts only.

## Devices

- **Web** (`services/noteAudioEnsure.ts`, StudyPage): a card with no word / sentence clip, or a
  clip that fails to load, calls `POST /api/notes/:id/ensure-audio` (interactive; ≤ every 20 s,
  ≤ 6 times per note per page load). `queued` → "Audio coming…" next to Play; on reveal the
  card waits for the real clip instead of reading the word in the device voice, and plays it
  when it arrives. A tap on Play still uses the device voice meanwhile; offline nothing changes.
- **Lab**: `NoteAudioFixer` does the same (`queued` is pending, not a failure).

## Playing audio on the web (one module)

Every clip the web app plays goes through `frontend/src/utils/audioPlayback.ts` (Nov 2026: the reader's scrubber, chat
voice / listening bubbles, the voice take's preview, clips and the admin voice samples each made their own
`new Audio()` before):

- **`createAudioPlayer()`** — a clip start to end (study cards, sentences, lessons, Read aloud). In the Android hybrid
  app it goes to the native bridge (`window.AndroidAudio`, v1 play/stop · v2 cache + tuning · v3 `setRate`; see
  `native/README.md`), elsewhere one managed `<audio>` element per player.
- **`createMediaTrack({ ambient?, group?, loop?, volume? })`** — a clip that pauses, seeks, shows its progress, loops or
  plays under another one: the reader scrubber's phrase blocks, chat voice messages (`group: 'chat-voice'` = one at a
  time) and listening bubbles, the voice take's preview, a clip's voice lines and its music bed (`ambient`: never
  counted as "playing", so background caching doesn't wait on the loop). Element-only on purpose: no bridge version
  has pause / seek / position / duration or a second output, so these played through the WebView's `<audio>` before
  too — nothing changes for any bridge version. One element per track, every object URL revoked, the speed with the
  pitch kept (`applyPlaybackRate`), the live-player count and the clip diagnostics, and playback activity
  (`isAudioPlaying` / `whenAudioIdle`) while sound plays. Tests: `utils/audioTrack.test.ts`.
- **`speakFallback(text, { gender, lang, onStart })`** (`services/audioCache.ts`) — THE device voice when no clip can
  play (offline and never downloaded): cancels what the device was saying, a Chinese voice from `pickChineseVoiceFrom`
  (zh-CN, on-device first, the speaker's gender when recognisable), `DEVICE_SPEECH_RATE`; rejects where there is no
  speech synthesis (the Android WebView). `useAudio` / `useTTS`, chat Read aloud (`speakWithBrowserTTS` = it with a
  gender) and the VR room all use it.

## Playback rules (moving on, the microphone)

Jerome (Nov 2026, mostly the Lab app, mini lessons and homework passes): "Audio plays (e.g. giving me the answer), then
I click to the next question and it CONTINUES playing" and "word-order questions play the answer — I tap record to
practise speaking (🎤 Say it again), the audio keeps playing and gets picked up by the recording." Two rules, each in
ONE place per app — a **playback bus** every app player joins:

1. **Moving on stops every clip.** Next / Continue / skip / the retry round's next / ↺ undo / start over / leaving a
   mini lesson, the next card (or the end) of a study session or homework pass, leaving Study: `stopAllPlayback()`
   (web) / `PlaybackBus.stopAll()` (Lab). Not only a clip still loading (the old `cancelPending`, which left a playing
   clip alone) — the clip playing, a conversation mid-line AND its pending line gaps (the sequence compares
   `playbackGeneration()` / `PlaybackBus.generation` and goes no further), a sentence row's ▶, "Play my recording",
   the tutor's model clip, the device voice.
2. **A recorder opening the microphone stops everything, and nothing starts while it records.** Every take takes a
   hold first — `holdMic()` / `PlaybackBus.holdMic()` — and releases it when the recorder has stopped (or failed to
   start). While a hold is open every player refuses to start (web: a player's `play` "ends" unheard — `onEnded`
   fires, no sound —, a track's `play` resolves false, the device voice stays quiet; Lab: `PlaybackBus.mayPlay()` is
   checked before a clip starts and again when it is prepared), so an auto-play queued before the tap (a clip still
   downloading, a listening message arriving) can't leak into the take.

Where it lives:

- **Web** — `frontend/src/utils/audioPlayback.ts` (`stopAllPlayback`, `onStopAllPlayback`, `playbackGeneration`,
  `holdMic`, `isMicOpen`): a `createAudioPlayer` joins while it plays or holds a claim (so a clip still on its way is
  dropped — `isCurrent` turns false), a non-ambient `createMediaTrack` while it plays (the bus pauses it: `onPause`
  fires); a stopped clip never fires `onEnded` (a sequence must not go on) but `onInterrupted`, and `useNoteAudio` /
  `useAudioPlayer` reset their "playing" state. The device voice (`speakFallback`) is cancelled by a listener in
  `services/audioCache.ts`. Holds: `useAudioRecorder` (every take: the read card, Say the answer / Say it again,
  sentence rows 🎤, the Sentence round, oral expression, Coach practise, voice dictation boxes, the tutor's model
  recording) and the chat's `VoiceComposer`. Moving on: `StudyCustomLesson` (`moveOn` + unmount), the study card
  (a cleanup on `card.id`, so it runs before the next card's auto-play; the homework pass uses the same card), the
  pass's Got it / Not yet / ↺ (`HomeworkPassPage`: the same word may come straight back).
  Tests: `utils/playbackBus.test.ts`, `hooks/useAudioRecorder.mic.test.tsx`, `components/StudyCustomLesson.playback.test.tsx`.
- **Lab** — `data/audio/PlaybackBus.kt` (members held weakly): `WordAudio`, `LessonAudio` (an awaited conversation
  line settles false at once when stopped), `LessonSpeaker`, `QuestSpeech`, `DeviceChineseVoice`, `VoiceRecorder`'s
  "Play my recording", the chat (`ChatViewModel`, listening bubbles), the reader's scrubber. Holds: `VoiceRecorder`
  (study takes, Say it again, Say the answer, voice dictation / the kit's voice boxes, the recording queue),
  `LessonRecorder` (lesson takes), `ChatVoiceRecorder`. Moving on: `LessonPlayer.movedOn()` (+ leaving),
  `StudyViewModel.present` / `presentNext` (every next card, pass word, undo, the end), `passAnswered` /
  `passUndone` and `onLeave`. Tests:
  `PlaybackBusTest`, `LessonPlaybackStopTest`.

**Exempt by design** — continuous listening and live media never join the bus: the audio lesson / podcast players,
Watch (YouTube), the lesson / clips music beds (web `ambient` tracks), call audio, chimes and the goal listener (a call
holds no mic hold), sound effects (Web Audio / SoundPool). Inside the reader, "▶ Play whole story" plays on page after
page (nothing in the reader moves on); leaving the reader (or the session moving on) stops it.

## Private media (who may fetch an R2 object)

`GET /api/audio/<key>` (`worker/src/routes/media.ts`) serves the whole bucket by an ALLOWLIST,
`shared/media/access.ts`:

| Access | Prefixes | Served |
|---|---|---|
| public | `generated/` (TTS clips), `reader-images/`, `lesson-images/`, `note-images/` (generated pictures), `avatars/` (profile photos, shown on the /join page) | to anyone, `Cache-Control: public, max-age=31536000` |
| private | `recordings/` (study takes, recorded note pronunciations, old chat voice `recordings/messages/`, lesson answers `recordings/lessons/`), `calls/`, `note-uploads/` (uploaded card photos), `lesson-notes/`, `feedback/` (in-app feedback screenshots: their author + admins, docs/FEEDBACK.md), `board-images/` (🖼 pictures on a call's board page: both people of the ACTIVE relationship, or a solo board's owner — `board_images` row, services/calls/board-images.ts; never a guest; docs/VIDEO_CALLS.md "Pictures and link cards on the board") | with a credential, to someone allowed (below); `private, max-age=3600`, `Referrer-Policy: no-referrer` |
| none | everything else — `chat-media/`, `audio-lessons/`, `tutor-recordings/`, `materials/`, `picture-hunts/`, `screenshots/`, `debug/`, `podcast-episodes/`, `tts-cache/`, `voice-samples/`, unknown prefixes | 404 — each has its own authenticated route (or nothing fetches it by key) |

Every response goes through `applyStoredFileHeaders` (`nosniff`, `CSP: sandbox`, anything not
audio / video / a raster picture as an attachment). Podcast episode copies are NOT public:
they are third-party audio, played through `GET /api/podcasts/episodes/:id/audio` (signed in) and
fetched by the transcriber through its own signed link — a public mirror would be an open re-host.

**Credentials for a private key** (any one; cookies are not one):
- `?exp=&sig=` — a signed link for that one key (HMAC from `SESSION_SECRET`, `services/media-signing.ts`),
  minted by the API only for a caller it has checked: `GET /api/calls/:id` pieces (6 h), lesson-attempt
  `audio_url` (1 h), `POST /api/audio/upload`'s `url`, and `POST /api/media/sign { keys, ttl_s ≤ 86400 }`
  (checks each key; the MCP tools use it with 24 h, `mcp-server/src/tools/media.ts`, so a recording
  in a claude.ai transcript stops working the next day). Tampered / expired → 403.
- `?mt=<token>` — the user's media token (`GET /api/media/token`, 3 days): the web app appends it to
  private keys' `<audio src>` / `<img src>` (`getAudioUrl` / `getReaderImageUrl`, `api/mediaToken.ts`;
  refreshed at start-up and every sync when under 2 days are left). Each request is still authorised.
- `Authorization: Bearer <session>` — the Lab app on every download / stream from the API
  (`Api.mediaHeaders`, `Api.download`, `WordAudio`), the web's `fetch` of a private key.

**Who may see it** (`services/media-access.ts`): the owner (review / note / attempt / lesson-note row),
or the TUTOR of an owner in an active relationship (not the other way round); call audio → the call's
members; an old chat voice message → the two people of the chat. Nothing else; 404 otherwise.

**Offline**: both apps keep their copies by R2 KEY — web `cachedAudio` (IndexedDB, keyed by the key),
Lab `files/audio/<key>` (`Repository.fileName`) — never by URL, so a new token or a re-signed link never
re-downloads anything and cached recordings play offline as before. The web service worker's
`audio-cache` (CacheFirst by URL) leaves the private prefixes out (`vite.config.ts`, kept in step by
`api/mediaToken.test.ts`).

**Old clients** (before Oct 2026): anything that fetched a private key anonymously now gets 401 — old
Lab builds' recording players (tutor recordings, note history, lesson answers) until updated; their
call review still plays (the server's `audio_url` is signed now). Generated clips and pictures — what
study needs offline — are unchanged for every version.

## Operating it

- Status: MCP `audio_backfill_status` (or `GET /api/admin/audio/backfill`): `account_problem`
  first (null = fine), backlog by kind ×
  state, clips by provider / model / voice, failures, limiter (`learned_rpm`, `rpm_cap`,
  `last_rate_limited_at`, `rpm_history`, night, last hour), measured clips/min, the ETA and
  `eta_at_learned_rpm` (backlog ÷ the batch share of the learned rate).
- Kick: `audio_backfill_run` (`limit` also queues that many clips at once).
- Upgrade cost scope: `audio_backfill_status({ upgrade_window_preview_days: N })` → `upgrade_window_preview.summary`;
  then `audio_settings_update({ upgrade_backup_clips: true, upgrade_backup_window_days: N })`.
- After fixing the account: `audio_retry_failed` (failed clips due now + probe at once).
- Plan RPM: `MINIMAX_RPM` in `worker/wrangler.toml` `[vars]` is a hard cap a little under the
  plan's limit (55 for pay-as-you-go's 60/min).
- Perceived speed after a model change: `audio_tts_compare` returns durations for the old and
  new model; if they differ, set `TTS_SPEED_OVERRIDE` (0.5–2) — the settings hash changes and the
  backfill regenerates everything at the new speed.

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### Audio Storage & the TTS pipeline (read docs/AUDIO.md before touching TTS)
- Generated TTS audio and user recordings stored in Cloudflare R2
- Audio URLs follow pattern: `/{bucket}/{type}/{id}.mp3`
- Types: `generated` (TTS), `recordings` (user voice)
- **Every response that streams an R2 object goes through `applyStoredFileHeaders`** (`worker/src/services/stored-file-headers.ts`): `nosniff`, `CSP: sandbox`, and `Content-Disposition: attachment` for anything that isn't audio / video / a raster picture (HTML / SVG never inline). Uploads store a type sniffed from the bytes, never the uploader's (`sniffOriginalType`, `lessonNoteFileType`, `screenshotImageType`). CORS echoes only the apps' own origins (`services/cors-origins.ts`, `CORS_EXTRA_ORIGINS` for more).
- **`GET /api/audio/<key>` is an allowlist** (`shared/media/access.ts`, `routes/media.ts`, docs/AUDIO.md
  "Private media"): generated clips / pictures + avatars are public; person-made media (`recordings/`,
  `calls/`, `note-uploads/`, `lesson-notes/`, `feedback/` — feedback screenshots: author + admins, `board-images/` — board pictures: the board's two people) needs a credential — a signed link `?exp=&sig=` (the API
  signs `audio_url`s it returns; `POST /api/media/sign` for the MCP tools, 24 h), the web's media token
  `?mt=` (`GET /api/media/token`, `api/mediaToken.ts`, used by `getAudioUrl`), or the Lab's
  `Authorization: Bearer` (`Api.mediaHeaders`) — and the right person (`services/media-access.ts`: owner,
  their tutor, call members); everything else is 404. Device caches stay keyed by R2 key, never URL.
  A new R2 prefix goes in BOTH registries (STORAGE_PREFIXES and shared/media/access.ts).
- **Providers: MiniMax · Azure Speech · Google** (docs/AUDIO.md "Providers"): which one speaks, in what
  order (`stored_order` for anything kept, `live_order` for played-once audio), voices per role
  (default / female / male), enabled + max RPM and "upgrade backup clips" are an ADMIN SETTING —
  `shared/tts/config.ts` (`TtsConfig`, validation, voice catalogues, speed mapping), D1 `tts_settings`
  (migration 0107), `services/tts/config.ts` (cached 30 s, `storedClipPolicy`), page **/admin/audio**,
  `GET|PUT /api/admin/audio/settings`, `POST /api/admin/audio/sample`, MCP `audio_settings_get` /
  `audio_settings_update`. Defaults = MiniMax only for stored clips (`speech-2.8-hd`, Radio Host, 0.6),
  Google live fallback. Providers in `services/tts/providers.ts`; every call goes through
  `callProviderTTS` / `synthesizeOrdered` (`services/audio.ts`): that provider's limiter + account
  pause, fallback on account pause / failure (a plain rate limit falls back only for interactive).
  A backup provider's clip is "current" while the first provider is paused (or always with upgrade off).
  Other providers map a MiniMax catalogue voice by gender. Azure: secrets `AZURE_SPEECH_KEY` /
  `AZURE_SPEECH_REGION` (skipped when unset), SSML + `<prosody rate>`, F0 default 15 RPM.
- **Every provider call goes through `callProviderTTS`** (`services/audio.ts`; `callMiniMaxTTS` for
  MiniMax-only paths), which asks that provider's `TtsLimiter` Durable Object (idFromName = provider) for a slot (a LEARNED rate — AIMD: starts at 8/min, +2 per clean busy
  minute, ×0.5 on a 1002, floor 2, capped by `MINIMAX_RPM` = 55 (pay-as-you-go) and `MINIMAX_RPM_MAX` = 60;
  interactive before batch, a waiting tap reserves the next token;
  a 1002 / 429 is requeued 60 s later, never retried in the request). A new TTS path must use it.
- **No refuse-and-requeue churn** (docs/AUDIO.md "Queue churn"; 16 Oct 2026: ~250k tts-queue messages
  and ~525k limiter calls for ~19k clips): a refused BATCH clip the backfill would find (`backfillFinds`)
  is dropped and the pump nudged; any other refused clip BOOKS its slot in the limiter's line
  (`AcquireOptions.book` → `ticket`) and is requeued with that delay + ticket; in-process batch waiters
  (pump, lesson audio) book within their deadline and sleep; an account-paused provider is skipped
  without a DO call for ≤ 2 min (`services/tts/known-pauses.ts`). Simulated in `tts-churn-sim.test.ts`.
- **Account problems** (no credit 2053 / 1008 / 2056, bad key 1004 / 2049 / HTTP 401 / 403;
  `services/tts/account.ts`): every call paused 5 → 60 min, never a clip failure; one probe per pause
  clears it (account-failed clips retried, pump started, ntfy on start + clear). Status:
  `audio_backfill_status.account_problem`; on demand: MCP `audio_retry_failed`. MiniMax has no balance
  API for pay-as-you-go keys.
- **Google fallback only for live playback nobody keeps** (`allowGoogleFallback`: chat `/tts`, role-play
  replies). `/api/practice/tts` is MiniMax only (503 retryable) because both apps cache it on the device.
- **Stored clips** (word, card sentence, sentence-set row) are made by `ensureClip`
  (`services/tts/clips.ts`): idempotent by a settings + text signature (`audio_settings`,
  `audio_voice`, `audio_model`, migration 0103), fresh key, swap only while the row still
  points at the old key, copies sharing the key move too, old object deleted only when
  unreferenced, `updated_at` bumped. Background clips go through **`tts-queue`**
  (`services/tts/queue.ts`); the backlog (missing → Google → old voice) drains via the pump,
  nightly at London midnight + hourly crons. Admin: MCP `audio_backfill_status` / `audio_backfill_run` / `audio_retry_failed`.

- `POST /api/sentences/:id/regenerate-audio` — 🔁 New audio: one sentence row's clip remade now by the first stored-clip
  provider (owner only; `tts` group + 30 an hour; "New audio on one sentence" above).
- `GET /api/sentences/:id/audio-choices`, `POST /api/sentences/:id/audio-preview`, `…/audio-preview/use`,
  `…/audio-preview/discard` — pick a voice + speed for one sentence ("Pick the voice and speed" above).
- `PUT /api/profile/listening-speed` — "Listening speed" ("Listening speed" above).

### Conversation voices (`worker/src/routes/conversation-voices.ts`, `services/conversation-voices.ts`)
- `GET /api/conversation-audio` - the account's conversation-audio prefs + the active provider, its default speed, speed steps, voices (with the deliveries each supports)
- `PUT /api/conversation-audio` - partial update `{ speed?, delivery?, voices?: { <provider>: { female?, male? } }, exercise_voices?: { "<provider>:<key>": [voice|null…] | null } }` (400 + `problems`)
- `POST /api/practice/tts` with `kind: 'conversation'` - a conversation line: `speed` = the provider's own rate (clamped), `delivery`, `regenerate`; `voice_id` may be any provider's conversation voice
- `GET /api/conversation-voices` - catalogue + `enabled`, `customised`, `default_enabled`, `default_source` (admin | app), `is_admin`, `speed`
- `PUT /api/conversation-voices` - `{ enabled: string[] }` (known ids, ≥ 1 female and ≥ 1 male; 400 with `problems`) or `{ reset: true }`; an admin's selection is everyone else's default
- `GET /api/conversation-voices/sample?voice=` - `{ audio_base64, content_type }`: the sample line in that voice, MiniMax only (no fallback voice), made once and kept in R2 (`voice-samples/v1/…`)
