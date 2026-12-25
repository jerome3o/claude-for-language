# 🎉 Family party games (Dec 2026)

Jerome: "I want to practice Chinese, but I also want to interact with my family … something that would be fun for someone
who doesn't speak Chinese and me who's learning … it has to be actually fun for them, beyond them just being graced with
my presence."

Two games in one room, played in person. **The family has the power, the secrets and the judging; he is the one who
struggles, listening and speaking.** They never read or need Chinese: everything on their phones is English and pictures.

- **🎮 Remote control** — they tap pictures into a command ("Put a banana on your head"); his phone SAYS it in Chinese; he
  does it; they judge.
- **🎬 Bad subtitles** — he describes a secret out loud in Chinese; they read a blunt word-for-word English gloss of what he
  actually said ("this animal very big, live at Africa") and race to guess it.

He hosts from the web (`/party-games`) or the Lab app (More → Games & practice → **Family party games**). The family joins
by a QR code / link on a public web page: no account, no app, a first name. 1–7 phones; one phone can be passed round.

## A room

1. **Start a party** → the QR code (`/party#<token>`), 📋 Copy link, 📤 Share. One open party per host: a new one closes the old.
2. **Each phone is an animal** (🐼 熊猫, 🦊 狐狸, 🐰 兔子 …; tap to change). His phone calls people by it — "把勺子拿给熊猫" — so a typed
   name never goes into a voice clip and he learns eight animals. **Who's who** (🐼 熊猫 xióngmāo = Ana) is on his screen.
3. He picks a game and **Easy Chinese / Harder**. Late joiners, leaving, locking the phone and coming back all work, in any
   phase. ⋯ → who is in, ➕ Invite someone else (the QR again), 🏁 Stop this game, 👋 End the party. **✕ on a face** (Lab: tap it),
   in the lobby and in ⋯, removes a phone; it may scan the code again. To keep it out: **🔄 New link (the old one stops
   working)** under the QR — phones already in stay in, by their seat key.
4. After the last round: scores, **2–3 silly awards** from what really happened (`awards.ts`), 🔁 Again, the other game — no
   rescanning — and, on his phone only, "Your Chinese from this game" with ▶ and + Add as card.

😂 👏 🔥 😱 ❤️ fly over everyone's screen from whoever is waiting. Sound, vibration (not on iPhones), confetti, screen kept on.

## 🎮 Remote control

| Phase | The boss | The other phones | His phone |
|---|---|---|---|
| `build` (60 s, then a random one is sent) | action → thing → place / person; the English sentence builds; 🎲 | "Ana is plotting…" | who's who; "🎲 Too slow — surprise me" |
| `cue` 3·2·1 (waits up to 9 s more for the voice clip) | the command, "🤐" | the same | 👂 Listen! |
| `act` 45 s | the command + ✓ Did it! / 😂 So close / ✗ Nope | the same | 👂 (tap = again, free), the clock, "worth 135", hints, ✋ Done!, 🏳️ |
| `reveal` (14 s or Next) | result, points, votes | the same | + 汉字, pinyin, ▶, + Add as card |

- **Hints cost**: 🐢 −10, 汉字 −25, pinyin −25, 🆘 English −60. Doing it right = 100 + up to 50 for speed − hints (never under 20);
  so close = half, and the boss gets 40; nope = 0, and **the boss gets 100**.
- **The majority decides; a tie goes to him.** ✗ / 😂 open after 8 s or when he says Done (nobody can fail him before he has
  moved). 8 s after the first vote — counted from when ✗ opens, if that is later (`voteDeadline`), so an early ✓ never shuts the
  others out — it is decided, whoever is asleep; when everyone here has voted, at once. Nobody votes at
  all → no points, and the game waits for a tap instead of playing on alone.
- The boss is whoever has set the fewest, never the same phone twice running when there is another. 5–8 rounds (`roundsFor`).

**The Chinese** is a curated grammar (`shared/party/commands.ts`), no model: 13 actions with one or two slots; a later slot's
options depend on the earlier pick, so nonsense and breakage can't be built (a plate on a head, the TV remote in the sink, a
pillow in a shoe). Easy: 把袜子放在头上。 Harder: more words and longer sentences — 拿一只袜子，放在熊猫的头上。 倒着走到门口。
用香蕉摸一下鼻子。 `allCommands()` lists every combination (483 easy + 1,348 harder with all eight animals) and
`commands.test.ts` checks each: well-formed, its measure word, every syllable a reading of its character, 一 tone changes, and
no two commands that sound the same but mean different things. **A new word is one line there**; the test says what's wrong.

**The voice**: his phone asks `POST /api/party/:id/speech { round }`; the worker asks the room for the round's sentence and makes
the clip with the practice TTS (`cachedConversationTTS`; the sentences are a finite set, so each is made once for everyone). His
phone gets audio, not text. No voice → 503 `{ say }` and the phone's own Chinese voice says it.

## 🎬 Bad subtitles

- He gets a card: picture, English, 汉字, pinyin and **words he may not say** (`shared/party/secrets.ts`, 138 secrets, easy /
  harder; 🔄 twice a round). **🎙 Start talking** → 75 s. Five rounds.
- The family's screen shows the subtitles as he talks, a category in Easy ("🐾 It's an animal"), a big guess box, and everyone's
  wrong guesses struck through (🔥 = a word of the answer is in it). **👶 Pictures instead of typing** is per phone: six of the
  same kind; a wrong one waits 4 s. **The first right guess ends the round**: 100 + up to 50 (pictures 60 + 30); he gets 80 + up to
  50 − 25 per 🚨 (never under 10) — so everyone wants it guessed.
- Guesses are forgiving (`guess.ts`): case, accents, "a / the / is it", plurals, spaces, 1–2 typos — but another real English word
  is never a typo ("house" ≠ horse).

**The subtitles** (`shared/party/subtitles.ts`) are deterministic, instant and free: the app's segmenter splits his line; each word
takes a hand-written gloss (`CURATED`: 的 "of", 了 "already", 个 "piece", 冰箱 "ice-box", 电脑 "electric-brain"), else the shipped
dictionary's first sense (`shared/party/data/gloss.txt`, built by `npm run build:party-gloss` from `worker/char-dict`), else
the longest known words in it, down to single characters. **Never smooth it, never fix his mistakes: the literalness is the joke.**

**Nothing leaks**: the secret, its other names or a word on the card → `🚨 CHEATING`, −25 once per line, only when the line is final (a
word still being recognised is hidden but free). A one-character word counts only as a word of its own (马 in 马上 is "at once"). An
innocent word whose English gives the answer away → `▇▇▇`, free. English in the transcript is dropped: it is the family shouting.

**The microphone**: only his phone, only from Start talking to the reveal — the family is told so. The conversation helper's live
stream (Soniox, a temporary key; web `services/party/listen.ts`, Lab `PartyMic`), folded into lines by `shared/party/listen.ts`.
A line's number always follows the room's last one (`lastLineId`): a page reloaded in the middle of his turn, or a microphone that
comes back after he typed, goes on after what is there.
No audio is recorded. Blocked / no provider → he types his Chinese and it gets the same treatment. His phone is silent meanwhile.

**After the round**, on his phone only: what he said, and — when it arrives, never waited for — a normal translation and one better
way to say it (`POST /api/party/:id/better`, one `structuredCall` per round, pinyin by `appPinyin`), + Add as card.

## How it works

- **Rules**: `shared/party/engine.ts`, pure: `hostAct` / `guestAct` / `tick` / `presence` → the next state, `viewFor(state, who)` → what one
  phone may know. Time, presence, chance and the glosser come in from outside.
- **`PartyRoom`** (`worker/src/durable/party-room.ts`), one Durable Object per room (`PARTY_ROOM`, migration `v6-party-room`):
  hibernating sockets, seat keys, one alarm for the next deadline (or the end of the room), a view per phone after every change;
  the line being said goes out as a small `sub` message and isn't written. Not PlayRoom: that is one Chinese-speaking guest in a
  call activity.
- **Protocol** (`shared/party/protocol.ts`): client → `hello { key? | name? }`, `act { a }`, `react { i }`, `ping`; room → `view { server_time,
  view, key? }`, `sub { line }`, `react`, `refused { full | removed | ended }`, `pong`. Close codes 4000 (open elsewhere), 4002 (removed),
  4003 (no seat), 4100 (over).
- **Web**: guest `frontend/party.html` → `src/party/` (its own entry, like play.html: no app, no service worker, no analytics); host
  `pages/PartyGamesPage.tsx`, `pages/PartyRoomPage.tsx`, `components/party/`; both `hooks/usePartyRoom.ts` over `PlaySocket`. A family
  phone that is locked leaves the room at once and is back when it is unlocked (`sleepWhenHidden`).
- **Lab** (host only): `ui/party/`, `data/party/` (PartySocket, PartySpeech, PartyMic), `core/…/party/` — the views, points, countdown and
  line folding are parity-tested against the TypeScript, including every view of whole games the engine plays. The engine itself
  runs only in the room, so it has no Kotlin port.

## Security (a public page)

- The link's token: 256 bits, SHA-256 in D1 (`party_rooms`, migration 0201), in the URL **fragment**, then a POST body — never in a URL
  the worker sees, never logged. It opens a one-minute socket ticket for `party:<room>` only. A new link (`/link`) replaces it, and with it
  every ticket it gave and every page it opened that hasn't taken a seat yet.
- Each phone's **seat key** (256 bits, hashed in the room, in that phone's localStorage) is the only way back to its seat; it works
  after the link changed. The page gives it up only when the server says it is gone (404; `services/party/enter.ts`) — no Wi-Fi, 429
  or a 5xx keeps it and offers Try again. One socket takes one seat, however many hellos it sends. Seven seats; a phone gone 90 s gives its seat up when the room is full.
- **Raw messages are tested** (`party-room.test.ts`): a command before it is sent, the command on his phone before a hint, the secret,
  anything he said in Chinese, and other people's votes never go over a socket that shouldn't have them.
- Limits: 1,000 characters a frame, 15 frames a second a socket (guesses, names, reactions 3), 24 sockets, 300 guesses a round, every
  action shape-checked, names ≤ 16 and guesses ≤ 40 characters with control / direction characters removed. `POST /api/party/join` is
  rate-limited per IP (`PLAY_RATE_LIMITER`).
- **Cost**: a guest can trigger nothing paid. The voice (cost guard `tts`), the live key (as everywhere) and the better way (`ai`, once a
  round) are asked for by HIS phone. Nothing a guest types reaches a model or TTS.
- **Nothing is kept**: names, guesses, votes and his lines live in the room's storage only and are deleted when he ends the party, starts
  another, deletes the account, or 6 h after it was made. D1 has the room's id, host, token hash and times. Analytics: ids, enums, counts.

## API

Host: `GET /api/party` · `POST /api/party` → `{ room, token, app_url }` · `POST /api/party/:id/link | join | speech { round } | better { round } | end`.
Public: `POST /api/party/join { token } | { room, key }` → `{ ticket, ws_path, room, host_name }` · `GET /api/party/:id/ws?ticket=`.
Code: `worker/src/routes/party.ts`, `worker/src/services/party/`.

## Analytics

`party.start { game, level, guests, again }`, `party.share { method }`, `party.round { game, level, result, seconds, hints, cheats, guests }`,
`party.replay { round }`, `party.end { game, level, rounds, guests }`, `party.add_card { from, where }` (his device); `server.party_created`.

## Tests

`shared/party/*.test.ts` (every command; every secret, guess and gloss; whole games), `worker/src/durable/__tests__/party-room.test.ts`
(raw frames, votes, coming back, caps, the purge, the routes), `e2e/tests/party-games.spec.ts` (host + two phones, a round of each;
microphone seam `window.__partyTest` / `__partySay(text, final?)`), Lab `PartyParityTest`, `PartyScreenshots` (Roborazzi `lab-party-*`),
`PartyContractTest` (opt-in, the Lab host against a real worker: `LAB_E2E_API=…`).

## Not in this version

Chained commands ("first … then …"), a shared TV screen, saved scores between parties, the family describing (they speak no Chinese),
transcribing what others say, choosing your own secrets.
