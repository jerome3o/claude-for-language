# 🗺️ China map (中国地图)

A solo mini-game for learning the geography of China a little each day. Jerome, Dec 2026: "listing out the provinces
of China … you have a map of China and you have to type in the names of the places one by one until you can't think of
any more … once you can do that reliably … zoom in on a province, and then you have a bunch of cities that you need to
name." He wanted it to ground his Chinese in the geography and cultural contours of the country.

Web `/practice/geography` (More → Practice → 🗺️ China map) and the Lab app (the same path, native; More → Practice).
Immersive: the game has its own chrome; the web's floating feedback button is hidden there (`hidesFeedbackFab`).

- **Round 1 · Provinces** — name the 34 provincial-level divisions in 汉字.
- **Round 2 · Cities** — one province at a time, zoomed in: its prefecture-level cities (a municipality: its districts).
- **Round 3 · The basics** — the common knowledge about each place: learn the facts and say them back, then say 3
  things from memory, checked by Claude (below).

## The data — `shared/data/geography/china-map.json`

ONE generated file both apps draw (web through `shared/geography/data.ts`, imported into the lazy page chunk so it is
precached and works offline; Lab as a core classpath resource `/geography/china-map.json`, `core/…/geography/
Geography.kt` `ChinaMapData`). ~170 KB: 34 outlines as SVG path data in a projected frame (1000 × 844), a label point,
a box and a `dot` flag (香港, 澳门: too small to see, drawn with a ring), fame order, accepted answers, and every place's
point and rank.

**Built by** `npm run build:china-map` (`scripts/build-china-map.ts`) from:

- `shared/geography/places.ts` — the hand-curated list (names, full names, pinyin, English, kinds, seats). **Change a
  name here and rebuild**; `geography.test.ts` fails while the JSON is behind.
- **Outlines: [Natural Earth](https://www.naturalearthdata.com/) 1:10m admin-1 states & provinces — public domain.**
  Its default (de facto) boundaries. Taiwan's counties and Hong Kong's districts are dissolved into one outline each; the
  separate Paracel Islands unit and far-offshore specks are left out for legibility. Projected with an Albers
  equal-area conic (standard parallels 25° N / 47° N, central meridian 105° E — the usual projection for a map of
  China), simplified with [mapshaper](https://github.com/mbloch/mapshaper) (run through `npx`, not a dependency) keeping
  shared borders shared.
- **Points: [GeoNames](https://www.geonames.org/) cities1000 — CC BY 4.0** (attribution: GeoNames, geonames.org). Each
  place's seat found by its Chinese name within its province (an autonomous prefecture / league / prefecture by its
  seat: 延边 → 延吉, 阿坝 → 马尔康 …). Where GeoNames has no row under the Chinese name (some districts of 重庆 / 天津,
  崇明, 都江堰, 峨眉山, 瑞丽), the seat's coordinates are entered by hand in `places.ts` (`AT`); 大兴安岭 is given a
  point inside 黑龙江 (its seat 加格达奇 lies over the border in 内蒙古).
- Hints prefer the well known: regions by `fame` (the list's order), cities by `rank` (the capital first, then the seat's
  population; a municipality's districts keep the list's order; extras last).

### Data choices

- **The 34** as Chinese textbooks list them — 23 provinces, 5 autonomous regions, 4 municipalities, 2 SARs — the list a
  learner of Chinese meets. The UI stays neutral: names and outlines only, no political labels; Taiwan has no capital in
  the data and no city round.
- **City rounds for the 31 on the mainland.** 香港, 澳门 and 台湾 have no city round (different administrative systems).
- **Cities = prefecture-level divisions**: prefecture-level cities, autonomous prefectures (延边, 凉山, 西双版纳 …),
  leagues (兴安, 锡林郭勒, 阿拉善) and prefectures (阿里, 喀什 …). A municipality's round is its districts (北京's 16,
  上海's 16, 天津's 16, 重庆's 26 districts — its counties are left out). 三沙 is left out (no land on the map).
  Province-administered county-level cities (济源, 仙桃 …) are left out.
- **Extras**: a few very famous county-level cities (义乌, 昆山, 都江堰, 峨眉山, 曲阜, 敦煌, 延吉, 格尔木, 满洲里, 武夷山,
  井冈山, 香格里拉, 石河子, 瑞丽) fill in when named (dashed dots), never needed and never hinted.

## A round — `shared/geography/round.ts`

Pure and serialisable (`GeoRound`); the Lab port `Geography.kt` is parity-tested.

- **Answers** (`answerGeoRound`): hanzi only. Each place has its accepted forms in `answers` (`shared/geography/
  names.ts`): the short or the full name — 广东 / 广东省, 内蒙古 / 内蒙古自治区 / 内蒙, 北京 / 北京市, 香港 /
  香港特别行政区; cities 苏州 / 苏州市, 延边 / 延边州 / 延边朝鲜族自治州, 朝阳 / 朝阳区, 浦东 / 浦东新区, 兴安 / 兴安盟,
  阿里 / 阿里地区, 博州 / 巴州 / 克州. The text is NFKC-normalised and cut into runs of characters (anything else —
  spaces, 、，。, letters — separates); each run is read greedily, the longest accepted name at each point, so "广东广西湖南"
  (how speech comes out) works as well as "广东、广西 湖南".
- **Feedback** (`geoMatchLine`, the same words in both apps): ✓ new (the new ones in one chip); "四川 — already named";
  a city in the provinces round "成都 is a city in 四川 — name the provinces"; in a city round another province's city
  "苏州 is in 江苏, not 四川" and a province "广东 is a province — name the places in 四川"; anything else "X — not a
  province". The same name means this round's place first (海南 in 青海's round is the prefecture, 吉林 in 吉林's round
  the city, 河北 in 天津's round the district).
- **Hints** (`hintGeoRound`): the best-known unnamed place (a place hinted before and still unnamed comes back first) is
  highlighted — blue, pulsing, shaken (a small one also gets a ring) — and its first character shown (广＿). Another
  press shows one more character; the whole name comes with its pinyin; then Hint is off and **↻ Another place** moves to
  the next one. `revealChar: false` (for a call, where the tutor prompts him herself) only highlights. A place named after
  a hint counts **with a hint**, never unaided. Extras are never hinted.
- **The end**: all needed places named (the last one fills in, then the end after 0.9 s) or **I give up** (✕ with
  something named does the same; with nothing named it just goes back). The end screen: the missed in red on the map
  with their names + pinyin, unaided / with a hint / missed counts, the perfect days, the list to learn (hanzi, pinyin,
  English), ↻ Again (or **Next: 上海 →** when this round opened the next city round), confetti + fanfare when perfect.
  **Every place on the summary can be tapped** — any region or city dot on the map, named or missed, and each "To learn"
  name — and opens the word explorer on its short name (福建, not 福建省; source `geography`): its characters, meanings,
  stroke order, ▶ and + Add as card (Jerome: "make these clickable so I can pull up the characters"). Web
  `ChinaMapView onPlaceTap` (a drag / pinch is never a tap); Lab `ChinaMapCanvas onPlaceTap` + `geoPlaceAt` (the region
  whose outline holds the point, a tiny place's ring, the nearest city dot) → `lookUpPlace`.

## Progress — `shared/geography/progress.ts`

- A finished round becomes a `GeoRoundResult` (`geoRoundResult`): client id, kind, scope ('china' or the province id),
  **the study day** it was played on (`shared/study/studyDay.ts` — the account's rollover hour; web `studyToday()`, Lab
  `StudyDayClock.todayKey()`), times, total, unaided / hinted / missed / extras (ids), hints, gave up, via (solo / call),
  client.
- **Mastery** (`isGeoScopeMastered`): every needed place named **without a hint on 3 different study days**
  (`GEO_MASTERY_DAYS`) — several perfect rounds on one day count once.
- **Unlocks** (`geoCityRounds`): every city round is locked until the provinces are mastered; then the first in fame order
  opens (北京, 上海, 广东, 四川, 浙江, 江苏, 重庆, 陕西, 云南, 西藏, 新疆, 福建, 湖北, 山东, 天津, 湖南, 海南, 河南, 广西,
  黑龙江, 辽宁, 内蒙古, 安徽, 江西, 河北, 山西, 贵州, 吉林, 甘肃, 青海, 宁夏); mastering a province's cities opens the
  next. A province already played (e.g. picked by the tutor in a lesson) stays open.
- The hub shows Round 1's perfect-day pips and today's best (`geoScopeProgress`: most unaided, then most named, then
  fewest hints), and Round 2's list with 🔒 / ▶ (pips) / ✓.

### Storage and sync (both apps share it)

Per account, offline-first, the 🎧 Tone ear pattern:

| | Web | Lab |
|---|---|---|
| Rounds kept (mastery / unlocks offline) | Dexie `geographyResults` (v41) | JsonCache `geography/results` |
| Rounds to upload | Dexie `geographyOutbox` (v41), `flushGeographyOutbox` in every sync + after a round | the outbox (kind `geography-result`), drained after the round or by the sync |
| The account's rounds pulled | `pullGeoResults` on opening the game (online) | `GeographyAppHost.pullResults` on opening + `GeographyStore.Sync` (hourly) |

**The server** (`worker/src/services/geography.ts`, `routes/geography.ts`, migration 0197 `geography_results`):
`POST /api/me/geography/results { results }` validates each with `cleanGeoResult` (`shared/geography/results.ts`: a
known kind, scope and places of that scope, sane times, the total recomputed; a malformed one is `rejected` so the
device drops it; a finish more than a day in the future is refused), stores idempotently by (user, id), at most 200 a
request; `GET /api/me/geography/results` → `{ results (newest first, ≤ 5000), day_rollover_hour }`. Only the user's own
rows. Not a costly path (no cost-guard group). Deleted with the account. Counted as unsent work before signing out.

## Round 3 · The basics — `shared/geography/facts.ts`

Jerome: "I mean like common knowledge … what language is predominant, what kind of people are there, are there any big
companies, what is the economy like, something about the history … first you can just read them and then repeat them
back … next time … say them without reading them … They just have to be facts. So we need to have some kind of check."

- **The facts** — `shared/geography/facts-source.ts` (curated, conservative: only well-established facts), 8–10 per place
  for the 33 places with a city round or a SAR (台湾 none: the UI stays neutral), covering the capital, the 简称, the main
  dialect or language, notable peoples, economy and big companies, a key point of history, food, geography. One short
  Chinese sentence each + English. **`npm run build:china-facts`** (`scripts/build-china-facts.ts`) writes
  `shared/data/geography/china-facts.json` (both apps read it; Lab a core resource) with each fact's id
  (`<place>.<topic>[n]`) and **pinyin made by the app's own automatic pinyin** (the worker's `appPinyin`: the segmenter's
  words joined, 一 / 不 changes, a sentence capitalised — the card standard) plus `shared/geography/facts-build.ts`:
  place and landmark names capitalised (places exactly as `places.ts` writes them: Xī'ān, Nèi Měnggǔ), an apostrophe only
  where a word can't be read without one, a year apart from 年. Where the segmenter cuts a name wrongly the source gives
  the pinyin by hand (4th element). `geography-facts.test.ts` fails while the JSON is behind the source.
- **Learn** (web `components/geography/FactsView.tsx`, Lab `GeographyFactsScreen.kt`): each fact (topic, Chinese,
  pinyin, English) with the coach's **🎤 Practise saying it** row relabelled "Say it back" (web `PractiseSentence`, Lab
  `PractiseSentenceRow`): ▶ plays it (practice TTS, cached), 🎤 records with the same live transcription and checks it
  like a spoken answer ("You said …"). A take that is a match / sounds right / contains it (`isFactSaidRight`) marks the
  fact **✓ Said**. The session (one id) is kept and re-kept as more are said.
- **Recall**: "Say 3 things about 四川" (`GEO_RECALL_TARGET`) — said or typed, 中文 or English (the box's language).
  `POST /api/geography/fact-check { region, text }` → `{ claims, summary }`. Each claim: ✓ **accurate** (true of THIS
  place on general knowledge — not only the list), ✗ **not quite** + a one-line correction, ? **unsure** (vague /
  unverifiable — never guessed); `fact_id` = the listed fact it says the same as (ticked off; accurate claims only, each
  fact once). Say more to add claims; 3 accurate = confetti. Offline: "The check needs a connection", the text kept.
- **The check** (`worker/src/services/geography-facts.ts`): ONE `structuredCall` — forced tool `record_fact_check`,
  thinking off, `SONNET_MODEL` with the last attempt on `HAIKU_MODEL`, system prompt cached, his text capped at 600
  characters, at most 8 claims, validated by `cleanGeoFactCheck` (a bad shape is asked again with the reason). Cost guard
  `ai`. 503 `{ retryable }` busy / not configured, 502 declined, 400 bad request. **E2E_TEST_MODE**: the deterministic
  stand-in `fakeGeoFactCheck` (a piece sharing a listed fact's distinctive words is accurate, 不是 / "not" inaccurate, the
  rest unsure), checked first.
- **Progress** (`geoFactsProgress`): facts said back and facts ticked off (ever), good recall days (a recall round with ≥ 3
  accurate) — **3 good days master a place's basics** (`GEO_FACT_MASTERY_DAYS`). No lock: every place is open, in fame order.
- **Storage**: a `GeoFactsResult` (kind `facts_learn` / `facts_recall`, scope = the place, study day, facts, claims /
  accurate / inaccurate) in the same table and outbox as the map rounds (web Dexie `geographyFacts` v42 + `geographyOutbox`;
  Lab JsonCache `geography/facts` + the outbox). The server lets a later version of the same id replace the earlier (a
  learn session with more said); `GET /api/me/geography/results` returns them as `facts`, apart from `results` (so an
  older app that only knows map rounds is unaffected). Not added as cards (a later option).

## In a lesson — the in-call China map

The same game inside a video call with the tutor: activity kind `geography` (`shared/call-activities/geography.ts`, docs/
VIDEO_CALLS.md "In-call activities → China map"). Either of them picks the round (provinces, a province's cities, a place's
basics); names either of them types or says fill in on both maps; the tutor highlights a place (no character — she prompts
him) and picks clues only she sees the options of (a character, pinyin, 简称, capital, facts with the name blanked,
neighbours, English); the room never sends the hinted place's name or an unshown clue to his socket, picks a 💡 / ↻
highlight at random among the 5 best-known unnamed places (a fixed "first unnamed" would give it away — he has the
round's list), and his map carries no place ids until a place is named. Accepted: the highlighted outline is this app's
own bundled atlas, so the shape itself could be matched against it — the same as a student who knows his geography
(details: docs/VIDEO_CALLS.md "The secret stays with the guide"). A finished round is
written to his own `geography_results` (`via: 'call'`), so it counts for mastery and unlocks like a solo round. The map
data's `neighbours` (each region's bordering regions, from shared outline vertices in `build-china-map.ts`, 澳门 ↔ 广东
added by hand) feeds the neighbours clue.

## Screens

- **Web** `pages/GeographyPage.tsx` (+ `.css`), the map `components/geography/ChinaMapView.tsx` (SVG; pinch / ctrl-wheel
  to zoom, drag to pan once zoomed, double-tap or ⤢ to reset; labels and dots keep a pixel size at any zoom). The input is
  the app's voice-first box `VoiceTextInput` (compact, starting in typing mode, `autoSubmit`: a spoken take is checked as
  soon as it is transcribed — the SAME live Soniox / upload transcription as "Say the answer"; offline it falls back to
  typing with the reason). `?play=provinces | <province id>` starts a round at once.
- **Lab** `ui/geography/GeographyScreens.kt` (stateless `GeographyScreen` + `GeographyGame`), `GeographyState.kt` (the
  page's logic, a `GeographyHost` for the device), `ChinaMapCanvas.kt` (the same paths parsed with `PathParser` on a
  Canvas; pinch to zoom, pan once zoomed, double-tap / ⤢ to reset; labels with a halo; the hint's shake and pulse),
  `GeographyNav.kt`, `data/geography/GeographyDevice.kt`, `data/api/GeographyApi.kt`. The input is `VoiceTextField`
  (compact, typing first, auto-submit). `LabScreenFrame` pads for the keyboard, so the box stays above it.
- Dark mode: web tokens (`data-theme="dark"`), Lab `LabTheme(dark)`.

## Analytics

`geography.round_start` (`round` = provinces | cities, `offline`), Round 3 `geography.fact_said` (`result` = the
practise check's, `topic`, `first`), `geography.fact_check` (`claims`, `accurate`, `inaccurate`, `unsure`, `facts`, `lang`), `geography.round_end` (`round`, `named`, `total`,
`hinted`, `hints`, `gave_up`, `perfect`, `mastered`), `geography.hint` (`round`, `level`, `another`), server
`geography.results_uploaded` (`count`, `rejected`). Counts and enums only — never names. The input box records
`voice_input.used` with `surface` = `geography`.

## Code map

| | Web / worker | Lab |
|---|---|---|
| Places (input of the build) | `shared/geography/places.ts`, `names.ts`; `scripts/build-china-map.ts` | — |
| The map data | `shared/data/geography/china-map.json`, `shared/geography/data.ts` | core resource; `Geography.kt` `ChinaMapData` |
| Rounds, hints, copy | `shared/geography/round.ts` | `core/…/geography/Geography.kt` (`GeographyParityTest`, `parity/fixtures/geography.ts`) |
| Results, mastery, unlocks | `shared/geography/progress.ts`, `results.ts` | `Geography.kt` (parity-tested) |
| Round 3: facts, the check's shape, stand-in, progress | `shared/geography/facts.ts`, `facts-source.ts`, `facts-build.ts`; `scripts/build-china-facts.ts`; `shared/data/geography/china-facts.json`; server `worker/src/services/geography-facts.ts` | `core/…/geography/GeographyFacts.kt` (parity-tested); `ui/geography/GeographyFactsScreen.kt` |
| Device | `frontend/src/services/geography.ts` | `data/geography/GeographyDevice.kt`, `data/api/GeographyApi.kt` |
| Server | `worker/src/services/geography.ts`, `routes/geography.ts`, migration 0197 | — |
| Screens | `pages/GeographyPage.tsx`, `components/geography/ChinaMapView.tsx` | `ui/geography/` |
| Tests (Round 3) | `shared/geography/geography-facts.test.ts`, `worker/src/routes/__tests__/geography-facts.test.ts`, e2e `geography-facts.spec.ts` | `GeographyParityTest` (facts), `GeographyGameTest.round3LearnAndRecall`, Roborazzi `geography-facts-01…04` |
| Tests | `shared/geography/geography.test.ts` (data sanity: 34 regions by kind, every city inside or by its province, names = places.ts, unique answers per round; answers, hints, mastery, unlocks, validation), `worker/src/routes/__tests__/geography-results.test.ts`, e2e `geography.spec.ts` | `GeographyParityTest`, `GeographyGameTest`, Roborazzi `GeographyScreenshots` (`geography-01…08`) |
