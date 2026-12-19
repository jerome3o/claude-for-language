# 🀄 Mahjong (麻将)

Jerome: "Can you please make Mahjong into the app as well? I'd like to be able to play it with my tutor — both the
2-person variant and the 4-person variant where we just play 2 hands each. Do a bit of research and see what all the
different regional rules are, so we can select variants of the rules. She's from Northeast China, so maybe start with
those rules."

- **Engine** (this doc's first half): `shared/mahjong/` — pure, deterministic, seeded; every regional rule is a toggle
  of one variant model; Kotlin port in `android-lab/core/…/mahjong/`, parity-tested by replaying whole games.
- **Playing it** — the 🀄 in-call activity (a lesson with the tutor) and solo practice against bots — lands in the
  next PR on top of this engine.

## Contents

1. [Regional rules — the research](#regional-rules--the-research)
2. [The variant model](#the-variant-model)
3. [Presets](#presets)
4. [Scoring tables (and what is simplified)](#scoring-tables-and-what-is-simplified)
5. [The engine](#the-engine)
6. [Hidden information](#hidden-information)
7. [The bot](#the-bot)
8. [Lab parity & tests](#lab-parity--tests)
9. [Sources](#sources)

## Regional rules — the research

Mahjong has no single national rule book for home play; every city has house rules. Below, each claim carries the
source it comes from (numbered, see [Sources](#sources)). Where sources disagree, the app picks the most common
option and says so.

### Common to all Chinese variants

A hand is 13 tiles; you win with a 14th that makes **four sets (吃 a run / 碰 a pung / 杠 a kong) and a pair (将)**.
After a discard, a win (胡) beats a pung / kong (碰 / 杠), which beats a chow (吃); only the next player may chow
[W1][S8]. The tile set is 万 / 筒 (饼 in the Northeast) / 条, four of each 1–9, plus honours (东南西北 中发白) and in some
variants eight flowers [W1].

### Northeast — 东北麻将 (Liaoning / Jilin / Heilongjiang)

The defining feature is a set of **minimum requirements** on a winning hand — "no rubbish wins":

| Rule | What it says | Source |
|---|---|---|
| 三色全 | The hand must use all three suits (筒 条 万 — "三门均不能缺"). | [N1][N2] |
| 开门 | At least one claimed set (碰 or 杠, and 吃 where allowed) — a fully concealed hand (门清) can't win. "Some areas don't require it, but the mainstream rule does." | [N1][N3] |
| 幺九 | The hand must contain a 1 or a 9; in some places an honour counts. | [N1][N3] |
| 刻子 | At least one pung (or kong); a wind / dragon kong counts; a 中发白 pair may stand in for it. | [N1] |
| 清一色 / 十三幺 | Some versions forbid them entirely (they break 三色全 / 开门). | [N3] |
| 夹胡 | Winning on the middle tile of a run (1万 3万 waiting on 2万) scores extra: "+2倍" in one version, "+1番" in another. | [N4][N5] |
| 飘胡 | All pungs + a pair: ×4 in one version, +3番 in another. | [N4][N5] |
| 七对 | Allowed in some cities (齐齐哈尔 ×8; 长春 like 立/飘), not in others. | [N4][N6] |
| 庄家 | The dealer doubles — both when winning and when paying. | [N4][N6] |
| 点炮 | The discarder pays more ("点炮: 1番"), or in 齐齐哈尔 pays for everyone (包三家) if not ready. | [N4][N6] |
| Points | Usually multiplicative: base × 2ⁿ (n = 番); 长春 adds instead (p × (1 + n)). | [N4] |

**Harbin (哈尔滨麻将)** is the Heilongjiang flavour [N7][N3]:
- 112 tiles: the three suits + 4 红中 (no winds, no 发 / 白, no flowers); 红中 doesn't count as a suit [N7][N3];
- must be open (one 吃 / 碰 / 明杠) [N7]; at least **two** suits (not three) [N7][N3]; a 1 / 9 (红中 may stand in)
  [N7]; a pung (a pair of 红中 may stand in) [N7];
- **报听** — you must declare ready before you can win [N3];
- **宝牌 / 摸宝**: when someone declares ready, a tile from the end of the wall becomes the 宝, seen only by ready
  players. A ready player who self-draws the 宝 wins with it as a wild tile. More ready players flip more 宝 (up to
  four in that source). 摸宝 scores more than a plain self-draw; 卡当 (a closed wait) doubles; 宝中宝 (the 宝 is the
  very tile you wait on) scores most [N7][N3];
- payments: a discard win is paid by the discarder; a self-draw by everyone; 出冲 (discarding when not ready) pays
  for all [N7].

### Sichuan — 四川麻将 / 血战到底 ("bloody battle to the end")

| Rule | What it says | Source |
|---|---|---|
| Tiles | 108: the three suits only — no honours, no flowers. | [C1][C2] |
| No 吃 | Only 碰 and 杠. (One online guide claims 吃 is allowed; it is the odd one out.) | [C1][C3] |
| 缺一门 | Each player drops one suit at the start, must play it out, and can't win holding any of it. | [C1][C4] |
| 血战到底 | A win doesn't end the hand: the others play on until three have won or the wall is empty. | [C1][C4] |
| 一炮多响 | One discard can be won by several players. | [C3] |
| 根 / 龙七对 / 金钩钓 | Each four-of-a-kind in the hand (incl. kongs) +1 番; 龙七对 = 七对 with a 根; 金钩钓 (four sets claimed, single wait on the pair) +1 番. | [C4][C5] |
| 刮风下雨 | Kongs are paid at once: from a discard the discarder pays 2; an added kong 1 from each player still in; a concealed kong 2 from each. | [C4][C6] |
| 自摸加底 | A self-draw collects one extra base from each player still in. | [C5] |
| 查叫 / 查花猪 | At an exhaustive draw, players not ready pay ready players their best possible hand; a player still holding the dropped suit (花猪) pays a big fixed penalty. Amounts vary (16 / ×8 / ×9). | [C4][C7] |
| 封顶 | Usually capped — 3 or 4 番. | [C4] |
| Earlier winners | A player who has already won is not affected by later settlements. | [C4] |

### Cantonese / Hong Kong — 广东麻将 / 港式

| Rule | What it says | Source |
|---|---|---|
| 番 to win | Most games need **3 faan**; other minimums exist. | [H1] |
| Cap | 13 faan is the absolute limit; a lower cap (often 10) is common. | [H1] |
| 鸡胡 | A 0-faan hand ("chicken hand"); under a 3-faan minimum it can't win. | [H1][H2] |
| Values | all chows 1, all pungs 3, half flush 3, full flush 7, dragon pung 1 each, seat / round wind 1 each, self-draw +1, fully concealed +1, robbing a kong +1, last tile +1, win on a kong 2, small dragons 5, great dragons 8, small winds 6, seven pairs 4 (some variants); limits: all honours / all terminals / four concealed pungs / nine gates 10, great winds / thirteen orphans 13. | [H1] |
| Flowers | Own flower 1 faan; bonus sets 1–2. | [H1] |
| Payments | Points double per faan (2ⁿ "full spicy"; "half spicy" slows from 4 faan). Discarder pays all (the full amount) or half; a self-draw is paid by everyone. | [H1] |

### Shanghai — 上海麻将 / 敲麻

- Players are expected to make a real hand — 清一色 / 混一色 / 碰碰胡 — "no rubbish wins" (没有垃圾胡) [S1].
- **敲麻**: you must 敲 (declare ready) before you can win [S2][S3].
- 七对 is banned in most versions [S2].
- Flowers (花) are counted from kongs and wind pungs as well as the eight flower tiles; the score is
  番 × (底 + 花) [S2][S4].
- 百搭 (wild-card) Shanghai mahjong is a separate game [S5].

The app has no Shanghai preset (flower counting from kongs and 百搭 aren't modelled); its two defining rules — 报听
(`declare_ready`) and a minimum score (`min_fan`) — are toggles.

### Chinese Official — 国标麻将 (MCR, 2006 rules)

| Rule | What it says | Source |
|---|---|---|
| 8 points | A win needs 8 points, **not counting flowers**. | [G1][G2] |
| 81 patterns | 81 scoring elements from 1 to 88 points; the non-repeat principle stops a pattern counting together with what it implies. | [G2][G3] |
| Flowers | 1 point each, after the minimum. | [G2] |
| Payments | Discard win: the discarder pays points + 8, every other player 8. Self-draw: everyone pays points + 8. | [G1][G2] |
| Dealer | The deal passes every hand (16 hands a game in competitions). | [G3] |

### Taiwanese — 台湾16张麻将

- **16-tile hands**, winning with a 17th: five sets + a pair; the dealer starts with 17 [T1].
- Flowers are revealed and replaced; seat-matching flowers score tai [T1][T2].
- Scoring is linear: a base plus tai × a factor, no limits; values vary a lot between rule sets [T1][T2][T3].

The app doesn't model 16-tile hands (every variant here is 13 tiles + 1), so there is no Taiwanese preset.

### Two-player — 二人麻将

- Played with **万 and the honours only** — 条 and 筒 are removed (a 64-tile set) [P1].
- It comes from 国标 scoring [P2]; the deal alternates with a fixed round wind per round [P2]; a hand is drawn when
  each player has discarded 20 tiles without a win [P2].
- (A Japanese two-player game with the same name is a different, two-phase game [P3].)

## The variant model

`MahjongRules` (`shared/mahjong/rules.ts`) — every regional difference above as a toggle or parameter. The lobby's
⚙️ settings sheet lists each one in plain words (`RULE_FIELDS`: the Chinese name, pinyin, English label, one sentence
of help) in five groups.

| Group | Key | Meaning |
|---|---|---|
| Tiles | `suits` (3 / 1) | 万 筒 条, or 万 only |
| | `winds` | 东南西北 |
| | `dragons` (3 / 1 / 0) | 中发白, 红中 only (Harbin), none |
| | `flowers` | eight flowers, set aside and replaced |
| Claiming | `chow` | 吃 from the previous player |
| | `kong` | 杠 (hidden, added, from a discard) |
| | `rob_kong` | 抢杠胡 — win on a tile added to a pung |
| What a win needs | `seven_pairs` / `thirteen_orphans` | 七对 / 十三幺 are winning shapes |
| | `open_required` | 开门 |
| | `need_terminal` | 幺九 (an honour counts) |
| | `min_suits` (3 / 2 / 0) | 三色全 / two suits / none (capped at the suits in play) |
| | `need_pung` | 刻子 |
| | `dragon_pair_counts` | a 中发白 pair stands in for the pung |
| | `missing_suit` | 缺一门 (also: throw it first; never win holding it) |
| | `declare_ready` | 报听 / 敲 — the hand then locks (only the drawn tile may go) |
| | `bao` | 宝牌 / 摸宝 (implies `declare_ready`) |
| Scoring | `min_fan` / `max_fan` | the minimum to win / the cap (封顶; 0 = none) |
| | `scoring` | `northeast` (doubles), `sichuan` (番), `cantonese` (faan), `guobiao` (points) |
| | `payment` | `all_pay` (everyone; the discarder ×2) · `discarder` · `discarder_double` · `guobiao` (+8) |
| | `kong_pay` | 刮风下雨 |
| How a hand goes | `after_win` | `end`, or `bloody` (血战到底) |
| | `multi_win` | 一炮多响; otherwise the nearest winner takes it (截胡) |
| | `dealer` | `keeps` (连庄 on a win or draw) · `rotate` · `winner` (the first winner deals) |
| | `claim_ms` | how long the others have to claim a discard (0 = wait) |

Seats (2 or 4) are separate from the rules. **The client's settings are never trusted**: `normalizeRules(input,
seats)` rebuilds them from the preset plus each known key of the right type (numbers clamped), then makes them
consistent (宝 → 报听; 缺一门 needs three suits; 十三幺 needs every orphan in play; a set too small for four hands
brings the other suits / honours back). `rulesProblem` refuses anything still unplayable.

**Where sources disagree we chose** (and say so in the sheet's help): 东北 — 夹胡 / 自摸 / 庄家 +1 番, 飘胡 / 七对 +2,
a 6 番 cap, everyone pays a discard win with the discarder double ("点炮 1番" [N4]); Harbin — only the discarder pays,
one 宝 (not one per ready player), 摸宝 +1 番 over 自摸, 宝中宝 +1 more; 换宝 when three of the 宝 are showing (the
last copy can't be drawn by anyone else); Sichuan — kong money 2 / 1 / 2, a 4 番 cap, 查叫 at the best 番 of a ready
hand, no 花猪 penalty beyond 查叫 (a 花猪 is never ready) and no refund of kong money; Cantonese — full-spicy 2ⁿ, a 10
cap, the discarder pays double.

## Presets

| Preset | Tiles | Highlights | Seats |
|---|---|---|---|
| **东北麻将 Northeast** (default) | 136 (no flowers) | 吃 碰 杠; 开门 + 三色全 + 幺九 + 刻子 (中发白 pair counts); 夹胡 / 自摸 / 飘胡 / 庄家 double; 6 番 cap; everyone pays, discarder ×2; dealer keeps on a win / draw | 2 or 4 |
| **哈尔滨 Harbin** | 112 (suits + 红中) | as Northeast but two suits; 报听; 宝牌 / 摸宝; only the discarder pays | 2 or 4 |
| **四川 Sichuan** | 108 | no 吃; 缺一门; 血战到底; 一炮多响; 七对 / 龙七对 / 根 / 金钩钓; 刮风下雨; 自摸加底; 查叫; 4 番 cap; the first winner deals | 2 or 4 |
| **广东 Cantonese** | 144 | 3 faan to win, 10 cap; flowers; 十三幺; discarder pays double | 2 or 4 |
| **国标 Guobiao** | 144 | 8 points to win (flowers after); simplified pattern list; base 8; the deal always passes | 2 or 4 |
| **二人麻将 Two-player** | 64 (万 + honours) | 国标 points, 8 to win, 七对; the deal alternates | 2 (4 seats bring the other suits back) |

## Scoring tables (and what is simplified)

`scoreWin` (`shared/mahjong/scoring.ts`) tries **every way the hand splits** (`decompositions`) and **every set the
winning tile could have finished** (pair → 单钓, middle → 夹 / 嵌张, 3 of 1-2 / 7 of 8-9 → 边张, …), checks the
requirements, scores it and keeps the best. Each item carries its Chinese name, pinyin and English for the win screen
(`FAN_ITEMS`).

- **东北** (each 番 doubles; points = 2^番): 平胡 0, 自摸 1, 夹胡 1, 飘胡 2, 七对 2, 十三幺 4, 清一色 2, 门清 1 (only if
  开门 is off), 杠上开花 1, 抢杠胡 1, 海底捞月 1, 摸宝 1, 宝中宝 1, 庄家 1 (a dealer payer also pays one 番 more).
- **四川** (2^番 + 自摸加底): 平胡 0, 对对胡 1, 清一色 2, 七对 2, 龙七对 3, 带幺九 2, 金钩钓 1, 根 1 each, 杠上花 1,
  杠上炮 1, 抢杠胡 1, 海底捞月 1.
- **广东** (2^faan): the [H1] values above; 无花 1 when flowers are in play and none came; 混幺九 1 [H1].
- **国标** (linear points): ~60 of the 81 patterns — every 88 / 64 / 48 / 32 / 24 / 16 / 12 / 8 / 6 / 4 / 2 / 1 pattern
  that is decidable from the hand shape (big / little winds & dragons, nine gates, kongs, all terminals / honours,
  four / three / two concealed pungs, seven pairs, flushes, pure / mixed straights, triple / shifted chows & pungs,
  all types, melded hand, fully concealed, tile hog, double pung, all simples, the 1-point runs, terminal pungs, kongs,
  voided suit, no honours, edge / closed / single wait, self-drawn, flowers) with their MCR values [G3].
  **Simplified**: not modelled — knitted hands (全不靠, 组合龙), 七星不靠, 一色双龙会 / 三色双龙会, 绿一色, 连七对,
  四步高, 全大 / 全中 / 全小 / 大于五 / 小于五 / 全双刻 / 推不倒 / 全带五, 和绝张, 天和 / 地和; the **non-repeat principle is a
  fixed exclusion list** (e.g. 清一色 drops 无字 and 缺一门; 七对 drops 门前清 and 单钓); the "account once" rule for
  runs is approximated by counting each run pattern at most once; a wait pattern (边 / 嵌 / 单钓) counts only when the
  hand waited on exactly one kind.

`settleWin` turns a score into payments (zero-sum, `payment` mode above); `kong_pay` and Sichuan's 查叫 move points
during / at the end of a hand (`hand_deltas`); every seat keeps a running `score` over the hands of a game.

## The engine

`shared/mahjong/` (pure TypeScript, no I/O):

| File | What |
|---|---|
| `tiles.ts` | codes `m1`–`m9` 万, `p1`–`p9` 筒, `s1`–`s9` 条, `z1`–`z7` 东南西北中发白, `f1`–`f8` flowers; kind index 0–33; names (一万 yí wàn — 一's tone change as the card standard writes it; 一筒 alt 一饼, 一条 alt 幺鸡) |
| `rng.ts` | FNV-1a → xorshift32 → Fisher–Yates; the wall of hand *n* = `shuffle(tiles, "<seed>:<n>")` |
| `rules.ts` | the variant model, presets, `normalizeRules`, `RULE_FIELDS` |
| `hand.ts` | decompositions, waits, shanten |
| `scoring.ts` | requirements, the four tables, `legalWaits`, `settleWin` |
| `game.ts` | the state machine |
| `view.ts` | `viewFor` (hidden information) and `digestMahjong` (parity) |
| `bot.ts` | `botAction`, `runBots` |

**State** (`MahjongGame`, plain JSON): the live wall (draws from the front; kong / flower replacements and the 宝 from
the back), per seat the concealed hand, the drawn tile, melds, river (+ which discards were claimed), flowers, 听, the
dropped suit, won, running score; the turn, the phase (`void` → `play` ⇄ `claim` → `over`), the claim window, the
wins of this hand, `hand_deltas`, the result.

**One entry point**: `applyMahjong(game, seat, action, now)` returns the next state (version `v` bumped) or **null when
refused** — wrong seat, wrong phase, a tile not in hand, an option not offered, a second answer. Actions: `void`
(缺一门), `discard` (+ `ready` to declare 听), `kong` (hidden / added on my turn; on a discard in a window), `win`
(self-draw on my turn; a discard in a window), `pung`, `chow` (the two tiles from my hand), `pass`, `next_hand`.
`parseMahjongAction` checks a client's JSON shape first.

- **A turn**: the turn seat holds 3n+2 tiles; it discards, declares a kong (replacement from the back), or wins on its
  drawn tile (after a 吃 / 碰 there is no drawn tile, so no self-draw — you would have won on the discard).
- **Claims**: after a discard every other seat that could do something gets `options` (`win`, `pung`, `kong`, the
  possible `chows`) — the window's `deadline` is `now + claim_ms` (**timeouts are data**; `tickMahjong(game, now)`
  closes an expired window: unanswered = pass). The window settles as soon as no seat still to answer could beat what
  has been said: **胡 > 碰 / 杠 > 吃**; between winners the nearest in turn order (截胡) unless `multi_win`. A seat that
  declared 听 may only win. An added kong opens a **rob** window (win only) when `rob_kong` is on.
- **The end of a hand**: a win (or, 血战到底, the last but one) or an empty wall (a draw; Sichuan 查叫). `next_hand`
  (anyone) deals the next with the dealer rule; the round wind turns every `seats` passes of the deal. Seat winds:
  the dealer is 东; with two seats the other is 西 (opposite).

**Deterministic**: no clock or randomness inside — the seed and `now` come in. The same seed and the same actions
give the same game on the server, on the web and in the Lab app.

## Hidden information

`viewFor(game, mySeats)` is the only thing a client ever receives (`MahjongView`): for my seats the concealed tiles,
the drawn tile, my claim options and my turn options; for everyone else only what is on the table — how many tiles
they hold, their melds (a **hidden kong's tiles stay hidden**), river, flowers, 听, won, score — plus the wall's
**count**. Never the wall, the seed, another hand, another seat's claim options or answers, a dropped suit before
everyone has chosen, or the **宝** unless one of my seats has declared 听 (`bao_set` only says one exists). A claim
window says only `waiting_others: true` while someone else is still to answer. At the end of a hand every hand is
revealed. Tests: `game.test.ts` "hidden information" (every preset, a game played through, four ways of holding
seats).

## The bot

`botAction(game, seat)` (`bot.ts`) sees only what a player sees. Discard: the tile leaving the fewest tiles from
ready (shanten — standard, seven pairs, orphans), then the most useful draws left (ukeire over tiles it can't see),
keeping what the variant needs (the last 1 / 9; a suit 三色全 needs); a lone honour / terminal first; the dropped suit
always first. Claims: always 胡; 杠 / 碰 / 吃 when it brings the hand closer (or opens a hand that must open, 开门, at
equal shanten). Declares 听 whenever it may. Kongs when shanten doesn't suffer. `runBots(game, isBot, now)` plays
bot seats until a human must act. It is "reasonable", not strong.

## Lab parity & tests

- **Kotlin port**: `android-lab/core/src/main/kotlin/…/mahjong/` — `MahjongTiles` (+ rng), `MahjongRules`
  (`MahjongRulesKit.normalize`), `MahjongHand`, `MahjongScoring`, `MahjongTypes`, `MahjongGameEngine`
  (`MahjongEngine.apply / tick / seatsToAct / turnOptions`), `MahjongView` (`MahjongViews.viewFor / digest`),
  `MahjongBot`. The view classes decode the server's `mahjong` JSON as is.
- **Parity** (`android-lab/parity/fixtures/mahjong.ts` → `MahjongParityTest`): tile names / glyphs, walls, 300
  random rule inputs normalized, 300 hands (decompositions, shanten, waits), 900 scored hands + payments, and **36
  whole games** (every preset × 2 / 4 seats × 3, two hands each) replayed step by step — bot moves (the Kotlin bot
  must choose the same), ~15 % random human-ish actions (many refused — the refusals must match), timed-out claim
  windows — comparing a digest of the whole state after every step, `viewFor` at points along the way and the full
  game at each hand's end.
- **TS tests**: `shared/mahjong/hand.test.ts` (tiles, names, wall, rules, shapes, waits, shanten),
  `scoring.test.ts` (each variant's known winning and non-winning hands — every Northeast requirement, Harbin 报听 /
  摸宝 / 宝中宝, Sichuan 缺一门 / 根 / 龙七对, Cantonese / Guobiao minimums and big hands, payments),
  `game.test.ts` (claim priority, 截胡 vs 一炮多响, refusals, timeouts, kongs + replacement, robbing, 刮风下雨, flowers,
  draws + dealer rotation, 缺一门 phase, 血战 continuing, 报听 + 宝 visibility, hidden information, bots playing every
  preset to the end with tiles conserved and zero-sum scores).

## Sources

- **[W1]** Wikipedia, "Mahjong" — https://en.wikipedia.org/wiki/Mahjong
- **[S8]** Wikipedia, "Scoring in Mahjong" — https://www.wikipedia.org/wiki/Scoring_in_Mahjong
- **[N1]** Baidu Zhidao, "东北麻将的规则" — https://zhidao.baidu.com/question/323960795.html (三色全 / 开门 / 幺九 / 刻子, as summarised in search)
- **[N2]** 18183, "东北麻将怎么玩 东北麻将休闲指南" — https://m.18183.com/xxpd/yxzx/8789998.html
- **[N3]** 91y, "东北麻将游戏的胡法" — https://mj.91y.com/mjxz14.html (红中 only, 门清不能胡, 幺九, 两门, 清一色 / 十三幺 not allowed, 报听, 宝)
- **[N4]** Zhihu, "长春麻将的记分方法" — https://zhuanlan.zhihu.com/p/615172356 (夹胡, 飘胡, 七对, 庄家, 点炮, multiplicative vs additive points)
- **[N5]** 91y, "长春麻将规则（二）" — https://mj.91y.com/mjgz830.html
- **[N6]** 008.net, 齐齐哈尔麻将 rules — http://www.008.net/gamedetail.do?gameId=123
- **[N7]** Xiaomi Game Center, Harbin mahjong guide — https://game.xiaomi.com/viewpoint/1102527599_1530265751882_13 (112 tiles, 开口, two suits, 幺九 / 刻子 with 红中, 宝 rules and 番, payments)
- **[C1]** Mahjong MIL, "Brief Introduction to Bloody Mahjong" — https://mahjong-mil.org/wp-content/uploads/2024/08/Brief_Introduction_to_Bloody_Mahjong-1.pdf
- **[C2]** Baidu Baike, 四川麻将 — https://baike.baidu.com/item/%E5%9B%9B%E5%B7%9D%E9%BA%BB%E5%B0%86/1287910
- **[C3]** MahJongo, Sichuan rules — https://mahjongo.com/sichuan
- **[C4]** Sina, "四川麻将血战到底规则与技巧" — http://k.sina.com.cn/article_6483917830_18278bc06001008hbr.html
- **[C5]** 联众 (Ourgame), 血战到底麻将（成都）— https://www.ourgame.com/game/game-intro-new/h2g/sichuanmj_002.html
- **[C6]** 游戏茶苑, "四川麻将血战到底规则" — http://www.gametea.com/ask/201701/4753.html
- **[C7]** Zhihu, "四川麻将技术论·第一章 规则与打法" — https://zhuanlan.zhihu.com/p/22612168
- **[H1]** Wikipedia, "Hong Kong mahjong scoring rules" — https://en.wikipedia.org/wiki/Hong_Kong_mahjong_scoring_rules
- **[H2]** Sloperama Mahjong FAQ 17 — https://sloperama.com/mjfaq/mjfaq17.html
- **[S1]** 上海麻将馆 introduction (清混碰, 没有垃圾胡) — https://www.sohu.com/a/115443209_409256
- **[S2]** Wikipedia (zh), 上海麻將 — https://zh.wikipedia.org/zh/上海麻將
- **[S3]** Baidu Jingyan, 上海敲麻游戏规则与玩法 — https://jingyan.baidu.com/article/851fbc379d3c103e1f15ab09.html
- **[S4]** Baidu Baike, 上海麻将 — https://baike.baidu.com/item/%E4%B8%8A%E6%B5%B7%E9%BA%BB%E5%B0%86/1688864
- **[S5]** App Store, 上海麻将 (百搭 / 敲麻 / 清混碰 listed as separate games) — https://apps.apple.com/cn/app/id1501625781
- **[G1]** Sloperama Mahjong FAQ 22, "Chinese Official Scoring Explained" — https://sloperama.com/mjfaq/mjfaq22.html
- **[G2]** MahJongo, Chinese Official rules — https://mahjongo.com/chinese
- **[G3]** MCR Rulebook 2006 — https://mahjong.dk/hubfs/Mahjong%20documents/MCR/MCR_Rulebook_2006.pdf
- **[T1]** MahJongo, Taiwanese rules — https://mahjongo.com/taiwan
- **[T2]** Mahjong Time, Taiwanese scoring — https://www.mahjongtime.com/mahjong-taiwanese-scoring.aspx?lang=eng
- **[T3]** Wikipedia user draft, "Taiwan Mahjong" — https://www.wikipedia.com/wiki/User:Beeb.beep2/Taiwan_Mahjong
- **[P1]** Xiaomi Game Center, 欢乐麻将之二人麻将玩法小知识 — https://game.xiaomi.com/viewpoint/1359077112_1635128829572_9
- **[P2]** Xiaomi Game Center, 欢乐真人麻将最具乐趣玩法-二人麻将 — https://game.xiaomi.com/viewpoint/1347096638_1617077346072_13
- **[P3]** Moegirlpedia, 二人麻将 — https://zh.moegirl.org.cn/%E4%BA%8C%E4%BA%BA%E9%BA%BB%E5%B0%86

Most of these are community / game-site pages, not rule books: regional mahjong is a living tradition and every table
agrees its house rules first. That is why every rule is a toggle.
