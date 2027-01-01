# 🗺️ China map (中国地图)

A solo mini-game for learning the geography of China a little each day. Jerome, Dec 2026: "listing out the provinces
of China … you have a map of China and you have to type in the names of the places one by one until you can't think of
any more … once you can do that reliably … zoom in on a province, and then you have a bunch of cities that you need to
name." He wanted it to ground his Chinese in the geography and cultural contours of the country.

Web `/practice/geography` (More → Games & practice → 🗺️ China map) and the Lab app (the same path, native, same place).
Immersive: the game has its own chrome; the web's floating feedback button is hidden there (`hidesFeedbackFab`).

**Stages — nothing is ever locked** (Dec 2026, Jerome: "not have any like required number of days … you're only using
the counts to skip stuff as opposed to block progress. You can always do the next stage if you want to"):

1. **Provinces** — name the 34 provincial-level divisions in 汉字.
2. **Major cities** — one national map with a dot at each city to name (not split by province): the 4 一线 + the 15 新一线.
3. **Second-tier cities** — the same, the 30 二线, as two rounds: **North** (13) and **South** (17).
   **3b. The other capitals** — the 7 provincial capitals in neither list (拉萨, 乌鲁木齐, 海口, 呼和浩特, 兰州, 西宁, 银川).
4. **By province** — any of the 31, zoomed in: its prefecture-level cities (a municipality: its districts), picked from
   a grid in fame order, each with its own pips.

Plus **the basics** — the common knowledge about each place: learn the facts and say them back, then say 3 things from
memory, checked by Claude (below). A stage is **known** after 5 perfect days; then it only comes back for a review
("Progress" below). The hub's **Today** suggests what to play now.

## Stages — `shared/geography/stages.ts`, `shared/data/geography/china-stages.json`

ONE hand-written file both apps read (web imported; Lab the core resource `/geography/china-stages.json`,
`core/…/geography/GeographyStages.kt`). **Source: 第一财经·新一线城市研究所《2025新一线城市魅力排行榜》, published 28 May
2025** (the year is pinned in the file: `year: 2025`; the 2026 report changed to an index without a published tier list):

- **一线 (4)**: 上海, 北京, 深圳, 广州. **新一线 (15)**, in the ranking's order: 成都, 杭州, 重庆, 武汉, 苏州, 西安, 南京,
  长沙, 郑州, 天津, 合肥, 青岛, 东莞, 宁波, 佛山.
- **二线 (30)**, in order: 济南, 无锡, 沈阳, 昆明, 福州, 厦门, 温州, 石家庄, 大连, 哈尔滨, 金华, 泉州, 南宁, 长春, 常州,
  南昌, 南通, 贵阳, 嘉兴, 徐州, 惠州, 太原, 烟台, 临沂, 保定, 台州, 绍兴, 珠海, 洛阳, 潍坊 (each place keeps its `rank`).
  **Split north / south of the Huai** (North: 济南 沈阳 石家庄 大连 哈尔滨 长春 徐州 太原 烟台 临沂 保定 洛阳 潍坊; South: the
  other 17) because all 30 at once span 哈尔滨 to 珠海: the map could only open ~1.25× zoomed and, at 412 px, the
  Yangtze delta's dots (无锡 / 常州) sat 4 px apart; each half opens ~2.1× zoomed (the closest South pair ~7 px apart).
- **The other capitals** — a short stage of its own rather than part of tier 2: they are all in the west / far south,
  so mixing them in would have spread tier 2's frame over the whole country again.
- A stage place is a **city id** (`jiangsu.suzhou`) or, for 重庆 / 天津 / 北京 / 上海, the **municipality's region id**
  — so the city name (重庆 / 重庆市) is the accepted answer; its dot is the municipality's central district (渝中, 和平,
  东城, 黄浦). `stages.test.ts` checks every place exists in `places.ts` / the map (never an extra), each once across the
  stages, the four municipalities are major cities, and "the other capitals" is exactly the provincial capitals in
  neither list. To move to a newer ranking, edit the file and its `year` (the tests say what must hold).
- **The map**: the whole country is drawn, opened on the stage's box (`geoStageFrame`: its dots' box padded, ≥ 24% of
  the map wide); pinch-zoom goes on from there (the Pearl River Delta — 广州 / 佛山 / 东莞 / 深圳 — needs it). Province
  outlines are only background (never marked); dots are small (3.6 px, 4.5 px named); **labels only for named / missed
  dots**, the rest stay dots; the hinted dot pulses with a ring (`-hint-ring`).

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
  in a national stage a city of another stage "洛阳 (河南) is one of the northern second-tier cities — not one of the major
  cities", any other city "义乌 is in 浙江 — not one of the major cities", a municipality of another stage "北京 is one of
  the major cities — not one of the southern second-tier cities", a province "四川 is a province — name the major cities";
  a city in the provinces round "成都 is a city in 四川 — name the provinces"; in a city round another province's city
  "苏州 is in 江苏, not 四川" and a province "广东 is a province — name the places in 四川"; anything else "X — not a
  province". The same name means this round's place first (海南 in 青海's round is the prefecture, 吉林 in 吉林's round
  the city, 河北 in 天津's round the district).
- **Hints** (`hintGeoRound`): the best-known unnamed place (a place hinted before and still unnamed comes back first) is
  highlighted — blue, pulsing, shaken (a small one also gets a ring) — and its first character shown (广＿). Another
  press shows one more character; the whole name comes with its pinyin (and is then a miss, below); then Hint is off and **↻ Another place** moves to
  the next one. `revealChar: false` (for a call, where the tutor prompts him herself) only highlights. A place named after
  a hint on part of its name counts **with a hint**, never unaided. Extras are never hinted.
- **The whole name shown = missed** (Dec 2026, Jerome: "if I do enough hints such that it reveals the whole name it should
  probably count as a fail / miss"). `round.revealed` holds the places a hint showed in full (`isGeoRevealed`). He can
  still type the name to fill it in and go on ("上海 — filled in, counts as missed", red on the map), and it is said
  gently: the button reads **💡 Show the name** when the next press would do it (`geoNextHintReveals`), the note under the
  chip "That's the whole name, so it counts as missed. Type it to go on." (`geoRevealNote`), the count "12 / 19 · 1 missed".
  It counts as missed everywhere — the counts, the colours, the headline, "To learn", the saved result (`missed`, not
  `hinted`). Part of the name is still **with a hint**. A perfect day is what it was (no hint at all), and rounds already
  saved are not rewritten.
- **The end**: all needed places named (the last one fills in, then the end after 0.9 s) or **I give up** (✕ with
  something named does the same; with nothing named it just goes back). The end screen is the **explorable map** (next
  section) with the summary in its sheet: how many he got and "3 to learn" (`geoEndHeadline`), unaided / with a hint /
  missed, **the ones to learn first, then the ones with a hint, as chips** that open their card, **Practise these N**, the
  perfect days, confetti + fanfare when perfect. **Done, ↻ Again and Next: … →** (Today's suggestion, when it is another
  stage) are fixed under it.
- **Practise these N** (`practiseGeoRound`): a round of only the missed + hinted places, on the same map (the others are
  small grey dots; naming one says "北京 — not one of these 7"). `practice: true`: **never kept or uploaded**, so it is
  neither a perfect day nor a day without one; its end offers ↻ Again and ▶ the whole stage.

## Explore — the end screen's map and 🔎 from the hub

Jerome, Dec 2026: "after finishing the cities mini game I want to be able to click around on this map, see the name, see
some of the facts, maybe some pictures? a mini google maps style ux ig just for the city dots". Rules and copy:
`shared/geography/explore.ts` (Lab `GeographyExplore.kt`, parity-tested); the same screen after any round (provinces,
national dots, a province's cities) and from the hub.

- **The map fills the screen**, a sheet covers its lower part (the summary, or the list of places from the hub). One
  finger pans, two pinch, a double tap / ＋ zooms ×2.2, a double tap **held and slid** zooms with one finger (down = in, up
  = out, ×2 per 100 px, about the tapped spot, `geoSlideZoom`; a double tap that began on a dot closes the card it opened), ⤢ shows it all again; on the web also the wheel. Pull the sheet
  down for a full-screen map.
- **Tap a dot (or its name)** → its **card** slides up in the sheet; the dot is ringed and the map glides so it stands in
  the middle of what the card leaves free (`geoCameraFor`). Another dot changes the card in place. ‹ › or a sideways
  swipe steps through the places: missed, with a hint, then the rest in fame order (`geoExploreOrder`). Drag up or
  **More** = everything; drag down, ✕, Back, Escape or a tap on the empty map closes it (Back from "everything" goes to
  half first).
- **The card** (`geoPlaceCard`): 汉字 (tap it, or "字 Characters", for the word explorer: characters, meanings, stroke
  order, + Add as card — source `geography`), pinyin, English, ▶, "Capital of 湖北 Húběi" / "City in …", how he did
  ("Named on your own" / "with a hint" / "Missed — the hint showed the whole name"), a picture with its credit, two facts
  (`geoBriefFacts`: not "X is the capital of Y", which the line above says), all of them when it is up.
- **The facts are listened to first** (Jerome, Dec 2026: "nothing, just audio, and then reveal the hanzi and then the pinyin
  and so forth"): a fact starts as its ▶ and "Tap to reveal"; each tap adds a line — 汉字, pinyin, English — and one more
  hides it again, like an example sentence. **Show all** / **Hide all** over the list when the card is up. Open lines stay
  while the card is up (‹ › and back too); closing it hides them again.
- **Tapping** (`geoTapPlace`): the nearest dot within 28 px of the finger, or the province under it. Close dots are kept
  apart by zooming: opening a place zooms until its nearest neighbour is ≥ 27 px away (`GEO_DOT_GAP_PX`), so 广州 / 佛山 /
  东莞 / 深圳 and 上海 / 苏州 are each one tap from the other; `geoZoomRange` lets a pinch go at least that far.
- **Names** (`geoPlaceLabels`): each tries eight sides of its dot and is left out where nothing is free — the chosen place
  first, then the missed, the hinted, the rest — so more names appear as you zoom; close in, pinyin and the provinces'
  names (faint) too.
- **Unfolded / desktop** (≥ 760 px): the card stands beside the map.
- **🔎 Explore** on every stage of the hub (and ▶ Play / 🔎 Explore over the province tiles; `?explore=<stage or province
  id>` on the web): every name shown, a list of places, ▶ Play this stage. It is only reachable from the hub, never during
  a round, and records nothing (no result, no progress).
- The text is in the bundle, so it all works offline; pictures need the network the first time.

### City facts

`shared/geography/city-facts-source.ts` → `china-facts.json` `cities` (the same build and pinyin as the basics):
**315 facts for 52 cities** — the 15 major cities that aren't municipalities (7–8 each), the 30 second-tier cities and the
7 other capitals (5–7 each). The four municipalities use their Round 3 facts, so every place of the national stages has
facts; so has every province but 台湾. Another prefecture-level city shows its province's facts that name it (乐山: the
Giant Buddha), most have none; its card then has the name, the province and the characters. City facts are only for the
cards: Round 3 and the in-call clues use the provinces' facts as before.

**Accuracy**: conservative, neutral, one short sentence each; every city's facts were read against the Chinese Wikipedia
articles listed in its `checked`, and a claim that wasn't there was dropped or reworded to what the article says. To add
one: put it in the source with the article that says it, `npm run build:china-facts`, read the pinyin.

### Pictures

`shared/data/geography/china-photos.json` + the files in `frontend/public/geography/photos/` — **58 photos**: the 56 places
of the national stages, 香港 and 澳门. A province shows its capital's ("广州 Guangzhou: the Canton Tower …"). None: 台湾,
the prefecture-level cities outside the national stages, the municipalities' districts, the extras.

- **Real photographs from Wikimedia Commons**, public domain / CC0 / CC BY / CC BY-SA only, never AI-made, each looked at
  (it shows what it says). Each entry: what it shows, title, author, licence,
  licence link, source page. The credit is on the picture; the whole list is on `/about/licences`. `explore.test.ts`
  fails on an entry with anything missing, another licence, no file, or a file without an entry.
- **Served as static files of the web app**: cropped to 16:9, ≤ 960 px, WebP ≤ 80 KB (3.8 MB in all). Not hot-linked
  (Commons asks apps not to, and it would send a learner's address to a third party), not in R2 (nothing to upload or
  clean up), and **not precached**: a picture is fetched when its card first opens and kept (web: the service worker's
  `geography-photos` cache; Lab: `GeoPhotoStore`, from the web origin into the app's files). So **the APK doesn't grow**
  and nobody downloads 3.8 MB to play. Offline and never seen, or a failed load: the card without a picture.
- To add one: the file as `<id with - for .>-1.webp`, an entry with its full credit, and look at it on a card.

## Progress — `shared/geography/progress.ts`, the hub's words `shared/geography/hub.ts`

- A finished round becomes a `GeoRoundResult` (`geoRoundResult`): client id, kind (`provinces` | `national` | `cities`),
  scope ('china', the stage id, or the province id), **the study day** it was played on (`shared/study/studyDay.ts` —
  the account's rollover hour; web `studyToday()`, Lab `StudyDayClock.todayKey()`), times, total, unaided / hinted /
  missed / extras (ids), hints, gave up, via (solo / call), client.
- **Perfect** (`isPerfectGeoResult`): every needed place named, none after a hint (a round where all were named with a
  hint is "complete", not perfect; ✕ / I give up with places missing is not perfect; ✕ after the last name — the round
  has already ended — is).
- **Known** (`geoStageStatus`): **5 perfect study days** (`GEO_KNOWN_DAYS`, Jerome's number) — several perfect rounds on
  one day count once.
- **The review schedule** — deterministic, derived from the results alone (no new state: web, Lab and server agree):
  the first review is due **7 days** after the day it became known; a perfect day on / after the due day **doubles** the
  interval (7 → 14 → 28 → 56 → **90** cap); a perfect round before it is due changes nothing; a day with rounds but none
  perfect makes it due again **in 2 days** and **halves** the interval (never below 7). Only results up to today count
  (a later study day from another device's clock counts from that day). Not FSRS on purpose: a stage is one long recall,
  not a card, and the doubling rule is easy to read off the hub.
- **States**: `new` (never played) · `learning` ("2 of 5 perfect days", "· ✓ today" once today's perfect round is in) ·
  `known` ("✓ Known · review in 6 days" — ▶ plays it anyway) · `due` ("Review due"). Never 🔒.
- **Today** (`geoSuggestedStage`): the first stage in order — provinces, major, tier 2 north, tier 2 south, the other
  capitals, then each province's cities by fame — that is due, or not known and not already perfect today. Nothing left:
  "All done for today 🎉".
- **The end screen** (`geoStageEndLine`) says what the round counted for and **which study day**: "Perfect day 2 of 5 —
  counted for Tue 22 Dec", "Tue 22 Dec already counted", "🏆 Known! … a review in 7 days", "✓ Review done … next review in
  14 days", "Not perfect this time — it comes back for a review in 2 days". Its **Next →** is Today's suggestion.
- **Old results keep counting**: the provinces / per-province rows from before the stages are the same kinds and scopes.

### The perfect-day bug (fixed Dec 2026)

Jerome: "it doesn't seem to remember the perfect days … I did it yesterday and it was fine, but it doesn't seem to have
remembered that for the provinces." What the code showed:

- **Lab — the round was never kept (the cause).** `GeographyState.flush()` cleared `pending` and then wrote the round
  (JsonCache + outbox, both suspending on IO). Clearing `pending` re-keyed the screen's `LaunchedEffect(state.pending)`,
  which cancelled that very coroutine at the next frame, mid-write; the host's `runCatching`s swallowed the
  cancellation. The round lived only in memory: the end screen and the hub showed it, the next opening didn't, and it
  was never uploaded (so the web never saw it either). Now the write runs `NonCancellable` and `pending` is cleared only
  after it (`GeographyGameTest.aPerfectRoundIsKeptEvenWhenKeepingItTakesAWhile` fails on the old code), and the host no
  longer swallows a cancellation.
- **Lab — a lost update.** The pull (on opening, and the hourly `GeographyStore.Sync`) and keeping a round both
  read-modify-wrote `geography/results`; one could write over the other. `GeographyStore` now holds a lock, and the
  state MERGES the pull into what it has instead of replacing it (the web page does the same).
- **Lab — every round arrived as `client: web`**: the API's Json drops defaults; `via` / `client` are `@EncodeDefault`.
- **Web**: the round is kept in IndexedDB before the upload and the pull only merges (`services/geography.test.ts`);
  the page now merges the pull into its state too (a round finished while it was on its way stayed in IndexedDB but not
  on screen). Nothing else in the web path could drop a day.
- **The study day** is the same rule at save and read (the round is stamped when it ends; the hub only counts distinct
  stamped days) — but the day turns over at **4 am**, so "yesterday at 11 pm" and "today at 1 am" are ONE study day and
  count once. That is the rule Jerome chose; the end screen now names the day a perfect round counted for, so it's visible.

### Storage and sync (both apps share it)

Per account, offline-first, the 🎧 Tone ear pattern:

| | Web | Lab |
|---|---|---|
| Rounds kept (known / reviews offline) | Dexie `geographyResults` (v41) | JsonCache `geography/results` |
| Rounds to upload | Dexie `geographyOutbox` (v41), `flushGeographyOutbox` in every sync + after a round | the outbox (kind `geography-result`), drained after the round or by the sync |
| The account's rounds pulled | `pullGeoResults` on opening the game (online) | `GeographyAppHost.pullResults` on opening + `GeographyStore.Sync` (hourly) |

**The server** (`worker/src/services/geography.ts`, `routes/geography.ts`, migration 0197 `geography_results`; no new
migration for the stages — `kind` / `scope` are text): `POST /api/me/geography/results { results }` validates each with
`cleanGeoResult` (`shared/geography/results.ts`: a known kind — provinces / cities, and `national` with a stage id
since Dec 2026, old rows stay valid — scope and places of that scope, sane times, the total recomputed; a malformed one is `rejected` so the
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

**The "whole name shown = missed" rule changes nothing here** (decided Dec 2026): a highlight shows no character, and the
character clue never gives the last one (`geoClueOptions`), so the room can't show a whole name; how much to help is the
tutor's call, and it stays "after a hint". The rounds share the summary, so if a name ever were shown in full it would count
as missed there too; `geoCallViewFor` filters `revealed` like `hinted`. The public Map quiz (docs/MAP_QUIZ.md) has the same rule.

The same game inside a video call with the tutor: activity kind `geography` (`shared/call-activities/geography.ts`, docs/
VIDEO_CALLS.md "In-call activities → China map"). Either of them picks the round (provinces, a national-dots stage, a
province's cities, a place's basics); names either of them types or says fill in on both maps; the tutor highlights a place (no character — she prompts
him) and picks clues only she sees the options of (a character, pinyin, 简称, capital, facts with the name blanked,
neighbours, English); the room never sends the hinted place's name or an unshown clue to his socket, picks a 💡 / ↻
highlight at random among the 5 best-known unnamed places (a fixed "first unnamed" would give it away — he has the
round's list), and his map carries no place ids until a place is named. Accepted: the highlighted outline is this app's
own bundled atlas, so the shape itself could be matched against it — the same as a student who knows his geography
(details: docs/VIDEO_CALLS.md "The secret stays with the guide"). A finished round is
written to his own `geography_results` (`via: 'call'`), so it counts towards "known" and the reviews like a solo round.
In a national-dots round the namer's hint is a point (never an outline), there is no neighbours clue, and his unnamed
dots carry no ids. The map
data's `neighbours` (each region's bordering regions, from shared outline vertices in `build-china-map.ts`, 澳门 ↔ 广东
added by hand) feeds the neighbours clue.

## Audio

Every ▶ on the map says a place's name or a fact (practice TTS, one voice, one speed): about 1,050 texts, the same for
everyone — `geoClipTexts(region?)` (`shared/geography/clips.ts`, Lab `GeographyClips`, parity-tested) lists them, the open
province's first.

- **Made ahead**: `worker/src/services/geography-clips.ts` — a chain of `tts-queue` messages makes what R2 lacks, at batch
  priority. The cron starts it every night (new facts) and every hour until the last one is there.
- **On the device**: opening the map downloads them all, two at a time, in the background, also after the map is left; the
  open province's first (web `prefetchGeoAudio`, Lab `data/geography/GeoAudio`). Then ▶ is instant and works offline.
- The Lab's `LessonSpeaker` keeps its clips in the same place as lessons and readers (`LessonMedia`), so either's download
  serves both.

## Screens

- **Web** `pages/GeographyPage.tsx` (+ `.css`), the map `components/geography/ChinaMapView.tsx` (SVG; pinch / ctrl-wheel
  to zoom, drag to pan once zoomed, double-tap or ⤢ to reset; labels and dots keep a pixel size at any zoom). The input is
  the app's voice-first box `VoiceTextInput` (compact, starting in typing mode, `autoSubmit`: a spoken take is checked as
  soon as it is transcribed — the SAME live Soniox / upload transcription as "Say the answer"; offline it falls back to
  typing with the reason). `?play=provinces | <province id>` starts a round at once; `?explore=<stage | province id>`
  opens the map to look around. The explorable map: `components/geography/ExploreView.tsx` (the sheet), `ExploreMap.tsx`
  (camera, gestures, dots and names), `PlaceCard.tsx`, `Explore.css`.
- **Lab** `ui/geography/GeographyScreens.kt` (stateless `GeographyScreen` + `GeographyGame`), `GeographyState.kt` (the
  page's logic, a `GeographyHost` for the device), `ChinaMapCanvas.kt` (the same paths parsed with `PathParser` on a
  Canvas; pinch to zoom, pan once zoomed, double-tap / ⤢ to reset; labels with a halo; the hint's shake and pulse),
  the explorable map `GeographyExploreScreen.kt` + `GeographyExploreCanvas.kt`, pictures `data/geography/GeoPhotoStore.kt`,
  `GeographyNav.kt`, `data/geography/GeographyDevice.kt`, `data/api/GeographyApi.kt`. The input is `VoiceTextField`
  (compact, typing first, auto-submit). `LabScreenFrame` pads for the keyboard, so the box stays above it.
- Dark mode: web tokens (`data-theme="dark"`), Lab `LabTheme(dark)`.

## Analytics

`geography.round_start` (`round` = provinces | national | cities, `stage` = provinces | major | tier2_north |
tier2_south | capitals | province, `state` = new | learning | known | due before it, `suggested` = Today's pick, `offline`), Round 3 `geography.fact_said` (`result` = the
practise check's, `topic`, `first`), `geography.fact_check` (`claims`, `accurate`, `inaccurate`, `unsure`, `facts`, `lang`), `geography.round_end` (`round`, `stage`, `named`, `total`,
`hinted`, `revealed`, `hints`, `gave_up`, `perfect`, `known` = this made the stage known), `geography.hint` (`round`, `level`, `another`,
`revealed`); round start / end also `practice`. The explorable map: `geography.explore_open` (`round`, `stage`),
`geography.place_open` (`round`, `stage`, `place` = its id, `via` = map | chip | step, `from` = end | hub, `facts`, `photo`),
`geography.place_more` (`place`, `from`), `geography.fact_reveal` (`place`, `step` = 1 characters | 2 pinyin | 3 English, `all`, `from`). Server
`geography.results_uploaded` (`count`, `rejected`). Ids, counts and enums only — never what he typed. The input box records
`voice_input.used` with `surface` = `geography`.

## Code map

| | Web / worker | Lab |
|---|---|---|
| Places (input of the build) | `shared/geography/places.ts`, `names.ts`; `scripts/build-china-map.ts` | — |
| The map data | `shared/data/geography/china-map.json`, `shared/geography/data.ts` | core resource; `Geography.kt` `ChinaMapData` |
| Rounds, hints, copy | `shared/geography/round.ts` | `core/…/geography/Geography.kt` (`GeographyParityTest`, `parity/fixtures/geography.ts`) |
| The national stages (lists, dots, frames) | `shared/geography/stages.ts`, `shared/data/geography/china-stages.json` | `core/…/geography/GeographyStages.kt` (parity-tested) |
| Results, known, the review schedule, Today, the hub's words | `shared/geography/progress.ts`, `hub.ts`, `results.ts` | `Geography.kt` (parity-tested) |
| Round 3: facts, the check's shape, stand-in, progress | `shared/geography/facts.ts`, `facts-source.ts`, `facts-build.ts`; `scripts/build-china-facts.ts`; `shared/data/geography/china-facts.json`; server `worker/src/services/geography-facts.ts` | `core/…/geography/GeographyFacts.kt` (parity-tested); `ui/geography/GeographyFactsScreen.kt` |
| The explorable map: camera, taps, names, cards, pictures | `shared/geography/explore.ts`; `city-facts-source.ts`; `shared/data/geography/china-photos.json`, `frontend/public/geography/photos/`; `components/geography/Explore*.tsx`, `PlaceCard.tsx` | `core/…/geography/GeographyExplore.kt` (parity-tested); `ui/geography/GeographyExplore*.kt`, `data/geography/GeoPhotoStore.kt` |
| Tests (Explore) | `shared/geography/explore.test.ts` (the reveal rule, practice, dot picking, names, cards, every picture's credit and file), e2e `geography-explore.spec.ts` | `GeographyParityTest` (explore), `GeographyExploreTest`, Roborazzi `geography-14…23` |
| Device | `frontend/src/services/geography.ts` | `data/geography/GeographyDevice.kt`, `data/api/GeographyApi.kt` |
| Server | `worker/src/services/geography.ts`, `routes/geography.ts`, migration 0197 | — |
| Screens | `pages/GeographyPage.tsx`, `components/geography/ChinaMapView.tsx` | `ui/geography/` |
| Tests (Round 3) | `shared/geography/geography-facts.test.ts`, `worker/src/routes/__tests__/geography-facts.test.ts`, e2e `geography-facts.spec.ts` | `GeographyParityTest` (facts), `GeographyGameTest.round3LearnAndRecall`, Roborazzi `geography-facts-01…04` |
| Tests | `shared/geography/geography.test.ts` (data sanity: 34 regions by kind, every city inside or by its province, names = places.ts, unique answers per round; answers, hints, perfect days, validation), `stages.test.ts` (the lists and year, every place exists, the capitals, dots / frames, national rounds and their lines, known + the schedule, Today, the hub's words), `frontend/src/services/geography.test.ts` (kept on the device, the pull merges), `worker/src/routes/__tests__/geography-results.test.ts` (national next to old rows), e2e `geography.spec.ts` | `GeographyParityTest`, `GeographyGameTest` (incl. the perfect-day bug), Roborazzi `GeographyScreenshots` (`geography-01…23`) |
