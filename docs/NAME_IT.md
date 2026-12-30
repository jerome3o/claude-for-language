# 🌍 Name It (public, no account)

A picture game for friends who are learning **different** languages. One picture; everyone names what they can see in
their own language: Japanese, Spanish, German, French, Chinese or Korean. Jerome, Dec 2026: "You have like 2 minutes to
label stuff. And every time you label something, you get another 2 minutes … a little copy-paster thing kind of like
Wordle … once you're done, you can see all of the answers … a practice run where you get hints, so you can actually
turn it into a little learning session … any user in the Chinese app can create one."

A game is a **picture hunt** (docs/API.md "Picture hunt") its owner made public. Making one needs an account; playing
one needs only the link: `https://<web app>/name-it/<id>`.

## Making one: one tap, the link at once

Jerome, Dec 2026, after the first version: "The process to make the game was super laborious … We could just generate the
link early, and put in a placeholder … and it will just work when it works for other people."

Web `/picture-hunt` → `/picture-hunt/:id/game` (`frontend/src/pages/PictureHuntsPage.tsx`, `NameItMakerPage.tsx`), Lab the
same (`ui/picturehunt/PictureHuntsScreen.kt`, `NameItMakerScreen.kt`, `NameItMakerNav.kt`).

1. Take or choose a photo (or describe a picture) and tap **🌍 Make a game for friends**. "Anyone with the link can see
   this photo." stands right by that button: **the tap is the yes**. There is no second question, and no review first.
2. The next screen has the working link: 📋 Copy · 📤 Share · QR · Open. Under it "Getting it ready, about a minute. You can
   send the link now", with what it is doing. The maker can leave; no phone is needed any more.
3. The hunt is built, the names are made, the game goes live under that link by itself.
4. Live: **"Something wrong? Take it out"** (tap things out or back, at least 3 stay (`NAME_IT_MIN_OBJECTS`), Save: the
   same link, no model call, players get it within 2 minutes) and **Turn off the link**, at any moment, while it is being
   made too.

A picture hunt that exists already: 🌍 in the list or at its end → the photo, the same sentence, **Get the link**. All
words are `shared/name-it/maker.ts` (Lab `core/NameItMaker.kt`, parity-tested).

**The link never changes** through failures and retries: the row keeps its `public_id`, the maker sees what went wrong and
one "Try again". Only turning it off ends it; sharing again then makes a new one.

| What fails | The maker sees | A friend sees |
|---|---|---|
| the upload itself | the error on the form, the photo still chosen; no link was made | |
| finding the things (or fewer than 3 named) | the reason + Try again (the whole chain again) | "isn't ready yet … needs to try again" |
| the names, or copying the photo | the same; Try again asks only for what is missing | the same |
| a job that died without a word | after 20 min (hunt) / 10 min (names) the same | the same |
| turned off or deleted while being made | the link is off | the "isn't here any more" page |

### API

| | |
|---|---|
| `POST /api/picture-hunts/upload?public=true`, `POST /api/picture-hunts` `{ …, public: true }` | 202 `{ hunt, game }`: the hunt and its game together, `game.url` final. Without `public` nothing is public |
| `GET /api/picture-hunts/:id/game` | `{ game: NameItShare \| null }`, owner only. `url` whenever the link isn't off |
| `POST /api/picture-hunts/:id/game` `{ public: true, object_ids? }` | 202; also "Try again". No `object_ids` = everything found, also when the hunt isn't built yet. Again while making / live = the same game. Cost guard `jobs` |
| `PATCH /api/picture-hunts/:id/game` `{ object_ids }` | a live game with just these things, same link; 409 when it isn't live. Never a model call |
| `DELETE /api/picture-hunts/:id/game` | the link is off (never rate-limited) |
| `GET /api/name-it/:id` | **public**: 200 the `NameItGame` JSON; **202 `{ "state": "making" \| "failed" }`** (5 s cache) before that; 404 (never cached) once off or never there |
| `GET /api/name-it/:id/picture` | **public**: the picture; 404 until the game is live |

`kept_ids` on the row is a list of hunt object ids, or `"all"` while nobody has chosen (`ALL_KEPT`): the hunt that isn't
built yet has no ids. The API always answers with real ids. The job is `runHuntJob` (`services/name-it/index.ts`): the hunt,
then the game waiting for it. Every step writes only while its row still says `making` under the same `public_id`, so a link
turned off, deleted or tried again in the meantime is never brought back, and what the late job stored is removed.
Older Lab versions keep working: they publish a ready hunt with `object_ids` and read the same fields.

Code: `worker/src/routes/name-it.ts`, `services/name-it/` (`index.ts` publish / job / turn off, `names.ts` the model
call, `fake.ts` E2E), `db/name-it-queries.ts`; table `name_it_games` (migration 0203). The hunt list carries
`game: making | ready | error | off | null`.

## The names

`services/name-it/names.ts`. Made **once** per thing, when a game is first made; kept privately on the row, so turning a
link off and on again, or trying again after a failure, asks only for what is missing. **Playing never calls a model.**

- The plain everyday word (tree, not pine); a more exact one is accepted.
- Claude (`SONNET_MODEL`, `structuredCall`) gets the picture and up to 8 things per call, side by side: their English,
  Chinese and place. It gives per language the everyday word, its article (es / de / fr), its kana (ja), its plural and
  the other answers to accept.
- **Chinese is the hunt's own name**, its pinyin through `checkAuthoredPinyin` +
  `applyYiBuToneChanges`; accepted words get `appPinyin`. **Romaji and Korean romanisation are computed**
  (`shared/name-it/romanize.ts`), never the model's.
- **Code decides what is good enough** (`shared/name-it/validate.ts`): the right script per language, one plain word (no
  slash, bracket, comma, blank, emoji), a sane length, a real article, a whole kana reading. A thing with a bad name in
  any language is asked for once more with the reason; still bad = **left out** (the maker is told how many). Fewer than
  3 left = an error, nothing public.
- `settleAccepts`: an accepted word that is another thing's own name is taken off.

**Cost** (estimated from the prompt sizes at Sonnet prices, not measured): a full photo of 35–40 things is about $0.20 for the
names in six languages (5 calls) and about $0.18 for the hunt itself (Chinese names and notes, 4–5 calls, plus two Gemini
Flash looks). A small scene is a third of that. A repair round adds a little. Taking a thing out, sharing again, playing:
nothing.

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
- **Still being made** (`Waiting` in `NameItApp.tsx`): "The picture is being prepared". The language can be picked already.
  The page asks again every 6 s (25 s after a failure: "the person who made it needs to try again"), only while somebody
  looks at it, at once when they come back; a missed answer is nothing. The answer says `making` or `failed` and nothing
  else: no picture, title, progress or reason. The game opens in place, without a reload.
- **Start**: the picture blurred behind the six languages, the last one first. The clock starts at Start.
- **Playing** (`PlayScreen.tsx`): the picture is always whole above the keyboard (the page is sized to the visual
  viewport), 🔍 doubles it. Enter checks; the Enter of a Japanese / Chinese / Korean input method never does
  (`isComposing` / 229). A find lights up with its name on a sticker and a small pop; a wrong word only shakes. The clock
  is a deadline (`shared/name-it/round.ts`), so a phone that slept ends when it should have. The phone's Back = "I'm done".
- **The end** (`ResultScreen.tsx`): score, the result to paste, every answer on the picture (`placeLabels`, `shared/picture-hunt/labels.ts`:
  names never cover each other, the sky's name goes on the sky and off the small things there, a numbered dot where there is
  no room; something this big is outlined, not coloured in) and in the list; ▶ by the browser's own voices, hidden when it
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

The maker only: `name_it.publish` (source, from = new / hunt / retry), `name_it.edit` (objects, removed), `name_it.turn_off`, `name_it.share` (method). Players are
not counted at all.

## Tests

`shared/name-it/*.test.ts`, `worker/src/services/name-it/__tests__/`, `worker/src/services/__tests__/public-image.test.ts`,
`frontend/src/name-it/name-it.test.tsx`, `e2e/tests/name-it.spec.ts` (the drawn kitchen of
`e2e/tests/fixtures/kitchen-scene.ts`, found by `picture-hunt-fake.ts`; "(slow 12)" in the caption makes that take 12 s), Lab `NameItParityTest`, `NameItMakerTest`,
`NameItScreenshots`.
