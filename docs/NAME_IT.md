# 🌍 Name It (public, no account)

A picture game for friends who are learning **different** languages. One picture; everyone names what they can see in
their own language: Japanese, Spanish, German, French, Chinese or Korean. Jerome, Dec 2026: "You have like 2 minutes to
label stuff. And every time you label something, you get another 2 minutes … a little copy-paster thing kind of like
Wordle … once you're done, you can see all of the answers … a practice run where you get hints, so you can actually
turn it into a little learning session … any user in the Chinese app can create one."

A game is a **picture hunt** (docs/API.md "Picture hunt") its owner made public. Making one needs an account; playing
one needs only the link: `https://<web app>/name-it/<id>`.

## Making one

Web `/picture-hunt/:id/game` (`frontend/src/pages/NameItMakerPage.tsx`), Lab the same path
(`ui/picturehunt/NameItMakerScreen.kt`, `NameItMakerNav.kt`). Three ways in: "🌍 Make a game for friends" under the new
picture form (photo or generated; `/picture-hunt?new=game` opens it on "Use a photo"), 🌍 on any ready hunt in the
list, and the end of a hunt.

1. The hunt is built as ever (Gemini finds, Claude names in Chinese). Private.
2. **Check**: the things over the photo; a tap takes a wrong one out. At least 3 stay (`NAME_IT_MIN_OBJECTS`).
3. **"Make this public?"**: anyone with the link can see this photo, no account needed, check who is in it. The words
   are `shared/name-it/maker.ts` (Lab `core/NameItMaker.kt`, parity-tested). Nothing is public before that yes; the API
   refuses a publish without `public: true`.
4. "Making your game" (about a minute the first time), then 📋 Copy link · 📤 Share · QR · Open, and **Turn off the link**.

To change the things in a live game: turn it off, share again. That makes a NEW link; the old one stays dead.

### API

| | |
|---|---|
| `GET /api/picture-hunts/:id/game` | `{ game: NameItShare \| null }`, owner only |
| `POST /api/picture-hunts/:id/game` `{ object_ids, public: true }` | 202; a row `making` + a message on `picture-hunt-queue` (`{ huntId, game }`). Cost guard `jobs` (10 a minute, 30 an hour). Again while making / live = the same game |
| `DELETE /api/picture-hunts/:id/game` | the link is off (never rate-limited) |
| `GET /api/name-it/:id` | **public**: the `NameItGame` JSON |
| `GET /api/name-it/:id/picture` | **public**: the picture |

Code: `worker/src/routes/name-it.ts`, `services/name-it/` (`index.ts` publish / job / turn off, `names.ts` the model
call, `fake.ts` E2E), `db/name-it-queries.ts`; table `name_it_games` (migration 0203). The hunt list carries
`game: making | ready | error | off | null`.

## The names

`services/name-it/names.ts`. Made **once** per thing, when a game is first made; kept privately on the row, so turning a
link off and on again, or trying again after a failure, asks only for what is missing. **Playing never calls a model.**

- Claude (`SONNET_MODEL`, `structuredCall`) gets the picture and up to 8 things per call, side by side: their English,
  Chinese and place. It gives per language the everyday word, its article (es / de / fr), its kana (ja), its plural and
  the other answers to accept.
- **Chinese is the hunt's own name** (the one the maker saw and checked), its pinyin through `checkAuthoredPinyin` +
  `applyYiBuToneChanges`; accepted words get `appPinyin`. **Romaji and Korean romanisation are computed**
  (`shared/name-it/romanize.ts`), never the model's.
- **Code decides what is good enough** (`shared/name-it/validate.ts`): the right script per language, one plain word (no
  slash, bracket, comma, blank, emoji), a sane length, a real article, a whole kana reading. A thing with a bad name in
  any language is asked for once more with the reason; still bad = **left out** (the maker is told how many). Fewer than
  3 left = an error, nothing public.
- `settleAccepts`: an accepted word that is another thing's own name is taken off.

**Cost**: a game of 20 things is 3 calls, about 10k tokens in (the picture is ~1.6k of each call) and 6k out: an estimated
$0.10–0.15 at Sonnet prices, on top of the hunt itself. A repair round adds up to a third. Sharing again: nothing.

## What is public, and how it goes away

- The JSON is **built field by field** (`buildGame`): picture size, and per thing a number, its place, its English and its
  names. No title, prompt, maker, hunt id, deck or storage key. Tested against a row full of "SECRET".
- The picture is its **own copy** (`name-it/<id>/<random>.<ext>`), through `publicImageBytes`
  (`services/image-bytes.ts`): only what a decoder needs is copied, everything else is left behind — EXIF / GPS, XMP,
  IPTC, C2PA, comments, profiles, thumbnails, and whatever follows the picture's end (a motion photo's video). A file it
  can't take apart is **refused**, never passed through. Tested on real metadata for JPEG (also progressive, CMYK), PNG
  and WebP.
- Ids are 20 random characters (~115 bits). Pages and answers are `noindex`. Link previews show the generic drawn picture
  (`frontend/public/og/name-it.png`), never the photo.
- **Turn off** clears the link, the JSON and the file. Deleting the hunt and deleting the account do the same. If the file
  can't be deleted at that moment the row remembers its key (nothing serves it) and the next of those tries again; the
  storage clean-up also takes `name-it/` files no row knows. A job still running when the link goes finds its row changed
  and removes what it stored.
- Both public answers are `max-age=120` (`NAME_IT_CACHE_SECONDS`): a dead link is dead everywhere within 2 minutes. An
  open page keeps its copy until it is closed, and nobody can take back a screenshot; the turn-off question says so.
- The R2 prefix is in `STORAGE_PREFIXES` and `OWN_ROUTE_MEDIA_PREFIXES` (never served by `/api/audio/*`).

## The page

Its own Vite entry, `frontend/name-it.html` → `src/name-it/`, like the Map quiz: no sign-in, no analytics, no service
worker, no cookies sent. Two requests (the JSON, the picture as a blob), then it plays without a network.

- **Addresses**: Cloudflare Pages rewrites `/name-it/*` to the page (`frontend/public/_redirects`); the dev server does the
  same (`playPagePlugin`). When the app's own router is handed `/name-it…` it reloads into the page (`NameItRedirect`,
  `App.tsx`). The app's service worker never caches or answers any of it.
- **Start**: the picture blurred behind the six languages, the last one first. The clock starts at Start.
- **Playing** (`PlayScreen.tsx`): the picture is always whole above the keyboard (the page is sized to the visual
  viewport), 🔍 doubles it. Enter checks; the Enter of a Japanese / Chinese / Korean input method never does
  (`isComposing` / 229). A find lights up with its name on a sticker and a small pop; a wrong word only shakes. The clock
  is a deadline (`shared/name-it/round.ts`), so a phone that slept ends when it should have. The phone's Back = "I'm done".
- **The end** (`ResultScreen.tsx`): score, the result to paste, every answer on the picture (`placeLabels`: names never
  cover each other, a numbered dot where there is no room) and in the list; ▶ by the browser's own voices, hidden when it
  has none for the language.
- **Practice** (`PracticeScreen.tsx`, `shared/name-it/practice.ts`): no clock; 💡 = where it is → English → how it starts →
  the word. A word that was shown comes round again. All, or only the missed ones.
- **Remembered in this browser only** (`storage.ts`): last language, best score per game and language, sound on / off.

### Checking an answer (`shared/name-it/match.ts`)

Tier by tier, strictest first; the first tier where the word names anything decides, so **one thing's own name is never
taken for another thing**. Within a tier a thing's own name beats an accepted alternative.

| | Taken |
|---|---|
| es / de / fr | capitals, accents (ano, Kuche / Kueche, strasse, oeuf), article missing or wrong (the right one is shown), plural ↔ singular, one letter for two (botela), one slip from 7 letters, two from 11, never the first letter |
| ja | kanji, kana (either), romaji (si / shi, tu / tsu, mb / nb, long vowels any way), お optional |
| ko | hangul, romanised; loose spellings (nengjango, namoo) when they fit one thing only |
| zh | simplified, traditional, pinyin with or without tones, a measure word in front |

Two things with the same name in a language (cup and mug = taza) are found together. The accept / reject tables are in
`match.test.ts`: add a case there before changing a rule.

### The result to paste (`shared/name-it/share.ts`)

```
🔎 Name It · 🇪🇸 Spanish
🟩🟩⬜🟩🟩🟩🟩
🟩⬜🟩🟩⬜⬜🟩
🔥 10/14
https://…/name-it/…
```

The squares are the things in the picture's own order, the same for everyone, so friends can see they missed the same
ones. No word in it, no joined emoji.

## Analytics

The maker only: `name_it.publish` (objects, removed, source), `name_it.turn_off`, `name_it.share` (method). Players are
not counted at all.

## Tests

`shared/name-it/*.test.ts`, `worker/src/services/name-it/__tests__/`, `worker/src/services/__tests__/public-image.test.ts`,
`frontend/src/name-it/name-it.test.tsx`, `e2e/tests/name-it.spec.ts` (the drawn kitchen of
`e2e/tests/fixtures/kitchen-scene.ts`, found by `picture-hunt-fake.ts`), Lab `NameItParityTest`, `NameItMakerTest`,
`NameItScreenshots`.
