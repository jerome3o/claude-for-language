# 🌍 Map quiz (public, no account)

A free, public map game anyone can open from a link: name every province / state / region of **China, India, the
USA, Brazil and Russia**. Jerome, Dec 2026: "A similar game [to the 🗺️ China map] … no voice mode … for China, India,
America, and maybe Brazil and Russia … a public web page, no log-in … works nicely on the phone … share it with
friends, with a Wordle-style copy-paste score so we can compare. Me and my friends are travelling to China; we need to
learn all the provinces."

**Address:** <https://zh.jeromelanguage.com/maps> (the old Pages host `chinese-learning-2x9.pages.dev/maps` works too;
the share text uses whichever host the page is on). Per country: `/maps/china`, `/maps/india`, `/maps/usa`,
`/maps/brazil`, `/maps/russia`.

It is the signed-in app's 🗺️ China map (docs/GEOGRAPHY.md) made public and wider: no account, no voice, typed
answers in English (and pinyin / 汉字 for China), five countries, and a shared Daily.

## The page — not the app

- Its own Vite entry, **`frontend/maps.html` → `src/maps/main.tsx`**, like the in-person guest page (`play.html`).
  No sign-in, no sync, no IndexedDB, **no API calls at all**, no analytics, no feedback button. It never touches the
  app's auth, so a signed-out visitor plays at once (the E2E spec asserts no `/api/` request is made).
- **Routes**: `/maps` (pick a country) and `/maps/<country>` (its two modes); `?play=all | daily` while a game is on,
  so the phone's Back leaves the game. A tiny history router in `MapQuizApp.tsx`; an unknown country shows the picker.
- **Static HTML per country, for link previews**: Cloudflare Pages serves `/maps` from `maps.html` and
  `/maps/<country>` from `maps/<country>.html`. Those copies are written after the build by `mapQuizPagesPlugin`
  (`vite.config.ts`), each with its own `<title>`, description, canonical / `og:url`, Open Graph and Twitter tags and
  `og:image` (`frontend/public/map-quiz/og-<country>.png`, 1200 × 630; `og-maps.png` for the picker). The text comes
  from `shared/map-quiz/countries.json` (via `countries.ts`); the plugin fails the build if `maps.html` drifts from it. The dev server
  rewrites `/maps*` to `maps.html`.
- **A blank page here** (Dec 2026) = the browser still had a copy of the app saved before this page existed: its service worker
  answers every address with that copy, which drew nothing. An address the app doesn't know now shows `UnknownAddress`
  (`frontend/src/components/`), which waits for the newer version. The worker's list of addresses it leaves alone
  (`navigateFallbackDenylist`) is tested against path + `?query`, so every entry must allow one.
- **Service worker**: the page registers none (a friend opening a link never installs the whole app). For the app's own
  users, the app's worker precaches `maps.html` + `maps/*.html` (so they open offline), keeps each country's map file
  once fetched (runtime cache `map-quiz`), never answers `/maps*` with the app shell (`navigateFallbackDenylist`), and
  skips the preview pictures. Everyone else: once a country is loaded, playing needs no network.
- **The app's `/maps*` route** (`MapQuizRedirect` in `App.tsx`) only reloads into the page — for an in-app link or Pages
  handing an unknown `/maps/<x>` to the app; a `?mq=1` marker stops any loop.
- **CSP**: nothing new — the page uses only `'self'` (no inline script).
- **Links to it**: web More → Games & practice → 🌍 Map quiz (public) (a full page load: `NavRow href`), the China map hub
  ("With friends? The public Map quiz"), and each page's 🔗 Share with friends button. Lab: see below.

## The data — `shared/data/map-quiz/<country>.json`

One file per country (~55–95 KB, ~30 KB gzipped), **fetched lazily** when that country opens: imported with Vite's
`?url` (`src/maps/data.ts`), so each is a hashed static asset, never in a bundle. Shape (`shared/map-quiz/types.ts`):
the frame (`width` 1000 × `height`), `noun` / `nounOne`, `source`, optional `insets` (the USA's frame lines) and the
regions: `id`, `name`, `answers`, `kind`, `optional`, `hanzi` / `pinyin` (China), `path` (relative SVG path data),
`label`, `bbox`, `dot`.

**Built by** `npm run build:map-quiz` (`scripts/build-map-quiz.ts`, deterministic; `node scripts/.cache/build-map-quiz.mjs
usa` rebuilds one) from:

- **Outlines: [Natural Earth](https://www.naturalearthdata.com/) 1:10m admin-1 states & provinces — public domain**
  (no attribution required; credited on the page anyway). Its default view. Projected per country, fitted to a
  1000-unit-wide frame, simplified with [mapshaper](https://github.com/mbloch/mapshaper) (run through `npx`, not a
  dependency; `-dissolve2` then `-simplify` keeping shared borders shared), specks under ~1 unit² dropped (never a
  region's biggest piece).
- **China**: the in-app game's own outlines and 汉字 answers (`shared/data/geography/china-map.json`, built by
  `scripts/build-china-map.ts` from the same Natural Earth file) — the same 34, so the two games agree.
- **The lists, names and accepted answers**: `shared/map-quiz/lists.ts`, hand-curated. Change a name there and rebuild;
  `mapQuiz.test.ts` fails while the JSON is behind.

| Country | Regions | Projection |
|---|---|---|
| China | the 34 provincial-level divisions — the in-app game's list (23 provinces, 5 autonomous regions, 4 municipalities, 2 SARs, as Chinese textbooks list them) | Albers 25° / 47° N, 105° E (from the China map) |
| India | 28 states + 8 union territories (the 2020 list: Ladakh separate; Dadra & Nagar Haveli and Daman & Diu one UT) | Albers 12° / 28° N, 80° E |
| USA | the 50 states; **Washington, D.C. an optional extra** — it fills in when named, never counts, is never hinted or in a Daily | Albers 29.5° / 45.5° N, 96° W; Alaska (at 0.35 scale) and Hawaii in insets; the north-western Hawaiian islands left out |
| Brazil | 26 states + the Federal District | Albers 2° / 22° S, 54° W; the Atlantic islands (Fernando de Noronha, Trindade) left out |
| Russia | **the 83 federal subjects as internationally recognised** — 21 republics, 9 krais, 46 oblasts, 2 federal cities, 1 autonomous oblast, 4 autonomous okrugs. **Crimea and Sevastopol are not included** (Natural Earth's default view draws them with Russia; the list follows the UN General Assembly position). Natural Earth's minor-island unit is left out | Albers 50° / 70° N, 100° E; Chukotka east of 180° wrapped on |

- **Tiny places** (`dot`: biggest piece under 14 units across — Moscow, Saint Petersburg, D.C., Hong Kong, Macao,
  Chandigarh, Puducherry, Lakshadweep) get a ring so they can be seen, highlighted and coloured. Natural Earth's two
  Moscows carry swapped ISO codes; the build swaps them back (`NE_ISO_FIX`; a test checks the city is the small one).
- **Neutral**: names and outlines only — no flags, no capitals, no political labels. Natural Earth's default (de facto)
  boundaries; India's northern states as Natural Earth draws them.

## Answers — `shared/map-quiz/match.ts`

- `normalizeAnswer`: case, diacritics, spaces, hyphens, apostrophes and dots are ignored and `&` reads `and` —
  `São Paulo` = `sao paulo`, `Hawai'i` = `Hawaii`, `Jammu & Kashmir` = `Jammu and Kashmir`; Chinese characters pass
  through (NFKD folds full-width letters).
- Every accepted form is in the data. Examples: Tibet / Xizang / 西藏, Inner Mongolia / Nei Mongol / Neimenggu / 内蒙古 /
  内蒙 / 内蒙古自治区, 广东 / 广东省 / Guangdong, Hong Kong / Xianggang, Macau / Macao; Orissa → Odisha, Pondicherry →
  Puducherry, Uttaranchal, J&K; Bashkiria → Bashkortostan, Yakutia → Sakha, St Petersburg, "Krasnodar" / "Krasnodar
  Krai", "Novosibirsk" / "Novosibirsk Oblast" / "… Region"; Distrito Federal / Brasília. **China: English, toneless
  pinyin and 汉字 all count**; "shanxi" is 山西 and "shaanxi" 陕西. No US postal codes (NE, IN, OK … begin other names).
  Not bare "Moscow" for the oblast (that is the city), not bare "Altai" (two neighbours). One key never names two
  regions (tested).
- **As you type** (`matchInput`, checked on every keystroke against the regions not yet named): a new region fills in
  at once and the box clears. If the text is also the start of another unnamed region's name — Pará / Paraná / Paraíba,
  Mato Grosso / Mato Grosso do Sul, Sakha / Sakhalin, Moscow / Moscow Oblast — it waits for **Enter** ("↵ Enter for
  Pará — or keep typing"); once the longer ones are named, the short one fills at once. An optional extra never makes a
  name wait ("Washington" names the state; go on typing "DC" for D.C.). The rest of a longer form of the name just
  taken is swallowed (广东 then 省; New York then State). Already named → "… — already named"; not a region on Enter →
  "✗ "Atlantis" isn't one of USA's states", the box shakes. IME composition (Chinese input) is never checked mid-way.

## Modes

1. **🗺️ Name them all** (`AllGame.tsx`): the clock counts up (or down, with the optional **⏱ 10-minute limit**,
   remembered); the named / total count; **💡 Hint** highlights, pulses and shakes a random unnamed region (a small one
   also gets a ring) and shows its first letter — for China its first 汉字, or pinyin's first letter with "Hints in:
   Pinyin" — another press one more letter, **↻ Another** a different region. A region named after a hint on it counts
   **with a hint** (🟨) — unless the hints had already shown its **whole name** (`hintShowsName`): then it can still be
   typed to fill it in, but it counts as **missed** (🟥, "To learn"), the same rule as the app's own China map
   (docs/GEOGRAPHY.md). Best rounds already saved on a device are left as they are. **Give up** (tap twice). The end: the map — named green, with a hint yellow, **missed red and
   labelled** (China in 汉字; labels where they fit, zoom in for the rest) — the counts, a "New best" badge, the list to
   learn (China: 汉字 · pinyin · English), confetti when perfect, the share box, ↻ Play again, 📅 Today's Daily.
   Labels appear on named regions while playing (where they fit).
2. **📅 Daily** (`DailyGame.tsx`, `shared/map-quiz/daily.ts`): **the same 10 regions for everyone that UTC day, per
   country** — `dailyRegionIds` shuffles the counted regions (sorted by id, so file order never matters) with mulberry32
   seeded by FNV-1a of `"<YYYY-MM-DD>:<country>"`. **Changing a list or this function changes everyone's Daily** (a
   test pins one day's pick). One at a time: the region is highlighted and zoomed into view; type its name, 💡 for its
   first letter (each press one more), or Skip. 🟩 first try, no hint · 🟨 after a wrong guess or with the hint · 🟥 skipped, three wrong
   (`DAILY_MAX_WRONG`) or its whole name shown by the hints (typing it then moves on; a Daily already played keeps its
   saved marks); text that names no region doesn't count as a guess ("check the spelling"). The answer shows (with
   汉字 + pinyin for China) and it moves on. One go a day per country; reopening shows the result.

The map (`MapView.tsx`): SVG, `vector-effect: non-scaling-stroke`; pinch / ctrl-wheel (plain wheel in a game) / ＋ − to
zoom up to 24×, drag to pan once zoomed, double-tap or ⤢ to reset; labels and rings keep their pixel size. Memoised:
typing never redraws it.

## Share — `shared/map-quiz/share.ts`

```
🗺️ Map Quiz · China · Daily 2026-12-19
🟩🟩🟨🟩🟥🟩🟩🟩🟨🟩 9/10 · 1:42
https://zh.jeromelanguage.com/maps/china

🗺️ Map Quiz · China · Name them all
🟩🟩🟩🟩🟩🟩🟩🟩🟨🟥 31/34 · 3 hints · 6:05
https://zh.jeromelanguage.com/maps/china
```

The Daily's squares are its 10 answers; Name them all's are 10 squares in proportion (`scaledSquares`: largest
remainder; never all green unless perfect, a red one whenever anything was missed). The page's own origin goes in the
URL. **📤 Share score** uses `navigator.share` where there is one (phones) with a **📋 Copy** beside it; otherwise
**📋 Copy score** copies (clipboard, else a hidden textarea). The text is shown above the button too. Nothing personal.

## Local storage — `src/maps/storage.ts`

`localStorage` keys `mapquiz:v1:…`, every access in try/catch (private mode = nothing remembered): `best:<country>:all`
(more named, then fewer hints, then faster — `isBetterAll`), `daily:<country>:<date>` (ids, marks, time), `streak`
(the **Daily streak**: consecutive UTC days with any country's Daily finished — `bumpStreak` / `currentStreak`),
`prefs` (theme, China's hint script, the time limit). No account, nothing leaves the device.

## Look

Phone first (412 px), its own stylesheet `src/maps/maps.css` (not the app's): the game screen is sized to the **visual
viewport** (`--mq-vh` from `visualViewport`, plus `interactive-widget=resizes-content`), so the answer row stays above
the keyboard; touch targets ≥ 44 px, inputs ≥ 16 px; **dark mode** follows the system, or the 🌙 / ☀️ toggle
(`html[data-theme]`). The China map's colours: green named, yellow with a hint, red missed, blue the hint / target.

## Analytics

None. The app's analytics (docs/ANALYTICS.md) is per account — events upload with the user's session — and has no
anonymous path, so this page records nothing (and never calls the API).

## Lab app

Web-only by design (a public page for anyone with a link) — `android-lab/PARITY.md`. Lab More → Games & practice → 🌍 Map
quiz (public) opens it in the browser.

## Code map & tests

| | |
|---|---|
| Types, answers, Daily, share, country text | `shared/map-quiz/` (`types.ts`, `match.ts`, `daily.ts`, `share.ts`, `countries.ts` + `countries.json`) |
| Lists (build input) | `shared/map-quiz/lists.ts` |
| Build | `scripts/build-map-quiz.ts` → `shared/data/map-quiz/*.json` |
| Page | `frontend/maps.html`, `frontend/src/maps/` (`MapQuizApp`, `AllGame`, `DailyGame`, `MapView`, `parts`, `storage`, `share`, `data`) |
| Build glue | `vite.config.ts` (`mapQuizPagesPlugin`, the entry, the service-worker rules), `public/map-quiz/og-*.png` |
| Unit tests | `shared/map-quiz/mapQuiz.test.ts` — data sanity (counts per country and kind, unique ids, no shared answers, sizes, dots, Moscow, Crimea absent, JSON = lists, China = the in-app list), normalising, the alternates, typing letter by letter, Enter on ambiguous names, D.C., hints, the Daily (stable per date + country, never D.C., order-independent, pinned), marks, streaks, durations, both share texts, squares, best |
| E2E | `e2e/tests/map-quiz.spec.ts` — signed out at `/maps/usa`: name states, a wrong one, a hint, give up, copy the score; the Daily (🟩🟩🟨🟥…) and its copied score; best + Daily remembered, the streak; no `/api/` request. China: 汉字 / English / pinyin, Back |
