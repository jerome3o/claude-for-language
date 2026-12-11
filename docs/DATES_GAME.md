# 📅 Dates by ear (听日期)

A timed listening game on More → Practice (and the tutor accounts' More → Tools). Jerome, Dec 2026: "You listen to
some audio which says a date, or a date in a sentence, and I have a date picker and I have to put the date in. Maybe
a 1-minute timer, and see how many I can do correctly in 1 minute, or 5 minutes, maybe you set the time."

Web `/practice/dates` and the Lab app (the same path, native). Immersive: the round has its own chrome, and the
web's floating feedback button is hidden there (`hidesFeedbackFab`) — Check / Next fill the bottom edge.

## The round

1. **Setup** — a duration (1 / 2 / 5 min) and a level, both remembered on the device, and the best for that pair.
   - **Level 1 · Month + day**: 三月五号 / 三月五日 / 十二月三十一号.
   - **Level 2 · + years and weekdays**: 二〇二六年三月五号 · 三月五号，星期四 · 二〇二六年三月五号，礼拜四 (星期 / 礼拜 / 周;
     Sunday 星期日 / 星期天 / 礼拜天 / 周日). The weekday is always the real weekday of that date.
   - **Level 3 · In sentences**: the date said outright (我的生日是七月十二号。· 九月二十三号我去北京。· 我们十月八号开会。·
     今天几号？今天…。· 我是一九九四年三月十一号出生的。 — the year is asked) or counted from a day (我们明天见吧。· 后天是我的生日。
     · 明天我要去上海。· 下个星期三我有考试。· 我下个礼拜五回国。· 下周三是几号？是十二月十号。· 我们二十号见吧。). Those carry their own
     "today", shown on screen as **"Today is Thursday, 4 December"**.
2. **"Getting the dates ready…"** until three clips are on the device (or one after 3 s), then **3-2-1**.
3. **The round** — a visible countdown that never pauses (the clip's time is part of the challenge). Each item plays
   its clip; ▶ Replay and 🐢 0.75× (the same clip at 0.75×, no new clip) are always there. The picker shows only the
   fields the item asks for: a decade row + a digit row for the year, 12 months, 31 days (days a month can't have are
   off), 7 weekdays — tappable grids, never the OS date dialog. **Check** → ✓ (the study card's right moment: green
   wash, mini confetti, the haptic) and it moves on by itself after ~1 s; or ✗ with the answer — hanzi, pinyin, the
   date — the wrong pick marked, the right cells green, **Next →**. ✕ ends the round early.
4. **The end** — ⏱ Time!, right / total, accuracy, 🏆 New best! (or the best), confetti when anything was right, and
   the misses with ▶, the right date and what he picked. Play again / Change.

The item showing when time runs out doesn't count.

## Unambiguous items

`shared/dates/generate.ts` builds every item from `(level, seed)` with a seeded mulberry32 — deterministic, the same
on both apps. No 29 February; a relative item's answer is computed from its `today`; 下个星期X = the X of the next
Monday-first week; "我们二十号见吧" only names a day at least 3 days later in this month (else it becomes 明天).
Numbers are read by `intToHanzi` / `digitRunToHanzi` (2026年 → 二〇二六年, digit by digit); every word's pinyin goes
through `applyYiBuToneChanges` and the line is joined by word (`wordsPinyinRaw` + `sentenceCasePinyin`, what
`wordsPinyinLine` does): "Shí'èr yuè sānshíyī hào", "Xià ge xīngqīsān wǒ yǒu kǎoshì."

## Audio — the practice TTS, prefetched

- No endpoint of its own (so no cost-guard group): every clip is `POST /api/practice/tts` with the item's hanzi, a
  voice from `DATES_VOICES` (Radio Host, Kind-hearted Auntie, Male Announcer, Presenter female — varied per item; Kind-hearted Auntie replaced News Anchor in Dec 2026, which `/api/practice/tts` still serves for an item already on a device) and
  `DATES_TTS_SPEED` (0.9). Cached on the device by text + voice + speed (web `getTTSWithCache` / the media cache;
  Lab `files/dates-clips/`) and on the server in R2 `tts-cache/`.
- **The feed** (web `DatesFeed` in `services/datesGame.ts`, Lab `DatesFeed` in `data/dates/DatesDevice.kt`) keeps
  ~12 items queued and fetches the next 10 clips ahead, three at a time. `take()` plays the first queued item whose
  clip is on the device — one still downloading is skipped, never waited for — and online falls back to a pool item
  when nothing fresh has landed. Three failed fetches with nothing ready = "Couldn't get the next date — Try again".
- **Offline pool**: every item whose clip lands goes into a per-level pool of seeds (`DATES_POOL_SIZE` = 60, newest
  kept; web localStorage `dates-game-pool-v1-<level>`, Lab prefs `lab-dates`). After an online round the pool is
  topped up to 60 in the background. Offline, a round plays only pool items whose clips are still cached (shuffled,
  repeats only after all were played); with none → **"Needs a connection for new dates."**

## Bests and settings

Per device (web localStorage `dates-game-settings-v1` / `dates-game-bests-v1`, Lab prefs `lab-dates`), not synced: a
best is kept per level + duration (`isNewBest`: more right, or as many right with fewer misses).

## Analytics

`dates.start` (`level`, `duration`, `offline`) and `dates.finish` (`level`, `duration`, `right`, `total`, `best`).

## Code map

| | Web | Lab |
|---|---|---|
| Generator, calendar, round rules | `shared/dates/` (tests `dates.test.ts`) | `core/…/dates/DatesGame.kt` (`DatesParityTest`, `parity/fixtures/dates.ts`) |
| Feed, clips, pool, prefs | `frontend/src/services/datesGame.ts` | `data/dates/DatesDevice.kt` |
| Screens | `pages/DatesGamePage.tsx`, `components/dates/DatePicker.tsx` | `ui/dates/DatesScreens.kt`, `DatesGameState.kt`, `DatesNav.kt` |
| Tests | e2e `dates-game.spec.ts` (`?seed=` = a known sequence) | `DatesGameTest`, Roborazzi `DatesScreenshots` |
