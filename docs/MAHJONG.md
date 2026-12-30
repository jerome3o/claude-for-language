# 🀄 Mahjong (麻将)

Jerome: "Can you please make Mahjong into the app as well? I'd like to be able to play it with my tutor — both the
2-person variant and the 4-person variant where we just play 2 hands each. Do a bit of research and see what all the
different regional rules are, so we can select variants of the rules. She's from Northeast China, so maybe start with
those rules."

Jerome's tutor (Dec 2026), passed on: put the special ways of winning and how the money is worked out into the app. Her
table is the default one now — "The money rules", "The guide", "Work out the money".

- **Engine** (this doc's first half): `shared/mahjong/` — pure, deterministic, seeded; every regional rule is a toggle
  of one variant model; Kotlin port in `android-lab/core/…/mahjong/`, parity-tested by replaying whole games.
- **Playing it**: the 🀄 in-call activity (a lesson with the tutor — "In a call") and solo practice against bots
  (`/mahjong`, offline — "Solo practice"), web and Lab.

## Contents

1. [Regional rules — the research](#regional-rules--the-research)
2. [The variant model](#the-variant-model)
3. [Presets](#presets)
4. [The money rules (the default table)](#the-money-rules-the-default-table)
5. [Scoring tables (and what is simplified)](#scoring-tables-and-what-is-simplified)
6. [The engine](#the-engine)
7. [Hidden information](#hidden-information)
8. [The bot](#the-bot)
9. [Lab parity & tests](#lab-parity--tests)
10. [In a call](#in-a-call)
11. [Solo practice](#solo-practice)
12. [The screens](#the-screens)
13. [The guide](#the-guide)
14. [Work out the money](#work-out-the-money)
15. [The table](#the-table)
16. [Things to say](#things-to-say)
17. [Sources](#sources)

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
| | `scoring` | `money` (块 — "The money rules"), `northeast` (doubles), `sichuan` (番), `cantonese` (faan), `guobiao` (points) |
| | `payment` | `all_pay` (everyone; the discarder ×2) · `discarder` · `discarder_double` · `guobiao` (+8) |
| | `kong_pay` | 刮风下雨 |
| How a hand goes | `after_win` | `end`, or `bloody` (血战到底) |
| | `multi_win` | 一炮多响; otherwise the nearest winner takes it (截胡) |
| | `dealer` | `keeps` (连庄 on a win or draw) · `rotate` · `winner` (the first winner deals) |
| | `claim_ms` | how long the others have to claim a discard (0 = wait for an answer — solo only; a call turns 0 into 15 s) |

Seats (2 or 4) are separate from the rules. **The client's settings are never trusted**: `normalizeRules(input,
seats)` rebuilds them from the preset plus each known key of the right type (numbers clamped), then makes them
consistent (宝 → 报听; 缺一门 needs three suits; 十三幺 needs every orphan in play; a set too small for four hands
brings the other suits / honours back; `money` scoring always ends the hand with a win). `rulesProblem` refuses
anything still unplayable.

**The default travels under an old id.** `MahjongRules.preset` holds only ids every installed app knows: a Lab build from
before the money table looks the preset's name up with `getValue` and would crash on a new one the room sent it. So the
money table is `preset: 'northeast'` + `variant: 'money'`; `presetKey(rules)` gives the lobby id (`northeast_money`) and
`presetName(rules)` its name (an id this app doesn't know is just 麻将). An older app shows it as Northeast with changed
rules, plays it (the room scores), and lists the doubles as 番; if it changes the lobby, the config it sends has no
`variant` and is the strict Northeast. Rules saved before `variant` existed — a call going on, a solo game — are the
strict ones and carry on. A device's saved lobby choice that is the untouched old default moves to the new default once
(`savedLobbyRules`; web: no `variant` key, Lab: `lobbyV` 0); a choice or a changed rule stays.

**Where sources disagree we chose** (and say so in the sheet's help): 东北 — 夹胡 / 自摸 / 庄家 +1 番, 飘胡 / 七对 +2,
a 6 番 cap, everyone pays a discard win with the discarder double ("点炮 1番" [N4]); Harbin — only the discarder pays,
one 宝 (not one per ready player), 摸宝 +1 番 over 自摸, 宝中宝 +1 more; 换宝 when three of the 宝 are showing (the
last copy can't be drawn by anyone else); Sichuan — kong money 2 / 1 / 2, a 4 番 cap, 查叫 at the best 番 of a ready
hand, no 花猪 penalty beyond 查叫 (a 花猪 is never ready) and no refund of kong money; Cantonese — full-spicy 2ⁿ, a 10
cap, the discarder pays double.

## Presets

| Preset | Tiles | Highlights | Seats |
|---|---|---|---|
| **东北麻将 Northeast, for money** (default; `northeast_money`) | 144 | the tutor's own house rules: any four sets + a pair, 七小对儿, 十三幺; no minimum; (1 底 + flowers) × 2 per double, in 块; only the discarder pays, a self-draw is paid by all; no cap; dealer keeps on a win / draw | 2 or 4 |
| **东北老规矩 Northeast, strict house rules** (`northeast`) | 136 (no flowers) | 吃 碰 杠; 开门 + 三色全 + 幺九 + 刻子 (中发白 pair counts); 夹胡 / 自摸 / 飘胡 / 庄家 double; 6 番 cap; everyone pays, discarder ×2; dealer keeps on a win / draw | 2 or 4 |
| **哈尔滨 Harbin** | 112 (suits + 红中) | as Northeast but two suits; 报听; 宝牌 / 摸宝; only the discarder pays | 2 or 4 |
| **四川 Sichuan** | 108 | no 吃; 缺一门; 血战到底; 一炮多响; 七对 / 龙七对 / 根 / 金钩钓; 刮风下雨; 自摸加底; 查叫; 4 番 cap; the first winner deals | 2 or 4 |
| **广东 Cantonese** | 144 | 3 faan to win, 10 cap; flowers; 十三幺; discarder pays double | 2 or 4 |
| **国标 Guobiao** | 144 | 8 points to win (flowers after); simplified pattern list; base 8; the deal always passes | 2 or 4 |
| **二人麻将 Two-player** | 64 (万 + honours) | 国标 points, 8 to win, 七对; the deal alternates | 2 (4 seats bring the other suits back) |

## The money rules (the default table)

**Source: the tutor's own house rules** — she is from the Northeast and this is how she and Jerome play. They replaced the
strict web-research preset as the default because under that one 清一色 and 混一色 can never win (三色全) and seven pairs
isn't a hand. The strict one is still in the lobby as 东北老规矩.

- Every tile: 万 条 筒, winds, dragons, flowers (144). 吃 碰 杠 all allowed. Any four sets + a pair win. One winner ends the
  hand; an empty wall is 流局 and nobody pays.
- **What each payer pays = (1 底 + flowers) × 2 for each double.** Flowers first, then double.
- **Flowers**: each flower tile 1; an open kong (from a discard, or added to a pung) 1, a hidden kong 2; a kong of
  东 南 西 北 one more (2 / 3) — the dragons are ordinary kongs. Only the winner's count.
- **Doubles**, stacking: 庄家 (the dealer wins), 七小对儿, 清一色, 混一色, 对对胡 (碰碰胡).
- **Who pays**: 点炮, only the discarder; 自摸, everyone else. 自摸 is not a double. No cap.
- **Names with no money of their own** (番 0, "no extra money" on the win screen): 自摸, 点炮, 杠上开花, 海底捞月 (the last tile
  *drawn*), 抢杠胡, 天胡, 单吊, 夹胡 (these two only when the hand waited on exactly one tile). 天胡 = the dealer wins before
  anyone has thrown or melded a tile (`WinInput.onDeal`); no other preset names or scores it.
- With two hands each in a call, a self-draw is also "paid" by the winner's own other hand; the totals still come out
  even, and the win screen adds what it comes to between the two people (两手牌合计).

**Our assumptions** (her slides don't say; to check with her):
1. **十三幺 doubles (× 2)** like her other special hands — "牌越难，给的钱越多". Her slides list it as a winning hand with no
   price.
2. **A losing dealer pays the same as anyone**: the dealer doubles only when the dealer wins.
3. The dealer keeps the deal after winning or a draw (as in the strict preset).
4. All honours (字一色) has no name of its own: it scores as the 对对胡 / 七小对儿 it also is.

In code: `moneyItems` / `moneyOf` in `scoring.ts` (an item's `fan` = doubles, `add` = 块 before the doubling; the score's
`money { base, flowers, doubles, each }`; `fan` = the doubles, so "fewest points" and the cap count doubles), `settleWin`
(a share is `money.each`), and `money.ts`: `moneyWorking` (the steps both screens draw), `moneySentence`
(一加二是三，翻倍是六), `moneySum` ("(1 + 2) × 2 = 6", in the call's log line), `numberZh` / `kuai`.

**Her sixteen numbers** (six examples, ten questions) are each a test on the real scorer and settlement — what each payer
pays, the total, and every seat's gain or loss: `money.test.ts` "the tutor's sixteen", and
`MahjongParityTest.moneyPractice` in Kotlin.

## Scoring tables (and what is simplified)

`scoreWin` (`shared/mahjong/scoring.ts`) tries **every way the hand splits** (`decompositions`) and **every set the
winning tile could have finished** (pair → 单钓, middle → 夹 / 嵌张, 3 of 1-2 / 7 of 8-9 → 边张, …), checks the
requirements, scores it and keeps the best. Each item carries its Chinese name, pinyin and English for the win screen
(`FAN_ITEMS`).

- **东北 for money**: "The money rules" above.
- **东北 strict / 哈尔滨** (each 番 doubles; points = 2^番): 平胡 0, 自摸 1, 夹胡 1, 飘胡 2, 七对 2, 十三幺 4, 清一色 2, 门清 1 (only if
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
| `rng.ts` | seeded: FNV-1a → xorshift32 → Fisher–Yates, the wall of hand *n* = `shuffle(tiles, "<seed>:<n>")` (solo + parity only — a 32-bit state can be brute-forced from one hand); `secureShuffle` = Fisher–Yates from `crypto.getRandomValues` (every game between people) |
| `rules.ts` | the variant model, presets, `normalizeRules`, `RULE_FIELDS` |
| `hand.ts` | decompositions, waits, shanten |
| `scoring.ts` | requirements, the five tables, `legalWaits`, `settleWin` |
| `money.ts` | the money worked out in steps and said in Chinese — "The money rules" |
| `guide.ts` | the guide's data and the money questions (`shared/data/mahjong/guide.json`) — "The guide", "Work out the money" |
| `game.ts` | the state machine |
| `view.ts` | `viewFor` (hidden information) and `digestMahjong` (parity) |
| `bot.ts` | `botAction`, `runBots` |
| `table.ts` | the physical table from a view alone: `mahjongDice`, `mahjongWall` (stacks per side, the break, the live end and the back), `riverSlots` (rows of 6), `tableEvents` (what happened between two views) — "The table" |
| `geometry.ts` | `tableGeometry`: where every tile lies on the drawn 1000 × 1000 table (both apps draw exactly these) |
| `phrases.ts` | the phrase strip (`suggestedPhrases`), the announcements (`announcement`), every text read aloud (`mahjongSpokenTexts`) — "Things to say" |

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
  closes an expired window: unanswered = pass; an answer at or after the deadline is refused). With `pause_ms > 0`
  (a call) **every** discard — and every added kong when `rob_kong` is on — opens a window, claimable or not, that
  never closes before `until = now + pause_ms` (the deadline is never before it); `tickMahjong` closes it at `until`
  once everything is said, and `mahjongWakeAt(game, now)` says when the room's clock must look next. The window settles as soon as no seat still to answer could beat what
  has been said: **胡 > 碰 / 杠 > 吃**; between winners the nearest in turn order (截胡) unless `multi_win`. A seat that
  declared 听 may only win. An added kong opens a **rob** window (win only) when `rob_kong` is on.
- **The end of a hand**: a win (or, 血战到底, the last but one) or an empty wall (a draw; Sichuan 查叫). `next_hand`
  (anyone) deals the next with the dealer rule; the round wind turns every `seats` passes of the deal. Seat winds:
  the dealer is 东; with two seats the other is 西 (opposite).

**Deterministic** (solo, parity): no clock or randomness inside — the seed and `now` come in. The same seed and the
same actions give the same game on the server, on the web and in the Lab app. A game with `secure_wall` (every game
in a call) deals each hand from the CSPRNG instead; everything after the deal is still deterministic.

## Hidden information

`viewFor(game, mySeats)` is the only thing a client ever receives (`MahjongView`): for my seats the concealed tiles,
the drawn tile, my claim options and my turn options; for everyone else only what is on the table — how many tiles
they hold, their melds (a **hidden kong's tiles stay hidden**), river, flowers, 听, won, score — plus the wall's
**count**. Never the wall, the seed, another hand, another seat's claim options or answers, a dropped suit before
everyone has chosen, or the **宝** unless one of my seats has declared 听 (`bao_set` only says one exists). A claim
window shows the tile, who threw it, `deadline`, `until` and **my** seats' options / answers — never whether anyone else
can claim or has answered. At the end of a hand every hand is revealed.

**No running flower count** at the money table: a hidden kong of winds counts 3 and any other 2, so a count on screen would
say which it is. Nothing shows or sends one while the hand is on; it first appears in the winner's score, when every
hand is shown — which is why `money` scoring always ends the hand with a win (never 血战到底).

**In a call** three more things keep a hand from being worked out (an independent security review found each):

- **The wall is unguessable.** The seeded shuffle has 2³² states: one player's 13 tiles single out the seed in minutes
  of brute force, and with it the whole wall and the other hand. So a call's game has `secure_wall`: every hand is dealt
  by `secureShuffle` (`crypto.getRandomValues`, rejection-sampled — no modulo bias). The seeded shuffle is for solo
  practice and the parity tests only.
- **A pause never tells.** If a window opened only when someone could claim, the discarder would learn that the other
  holds a pair, a chow pair or a winning wait. So in a call (`pause_ms` = `MAHJONG_CALL_PAUSE_MS`, 1.5 s) every discard
  pauses the same for everyone, claimable or not; only seats with an option see buttons; the window closes at the later
  of the pause's end and everyone with an option answering. The room sends a socket a view only when what it can see
  changed (not when only the version moved — another seat answering), so the discarder gets the very same messages
  either way. **What is left**: a window that stays open past the pause means someone is thinking about a claim —
  as at a real table, where a hesitation also shows. "Wait for an answer" (`claim_ms` 0) is therefore not offered in
  a call — an unbounded wait would say the same thing for longer; the room turns 0 into 15 s.
- **One person never plays on with hands they saw.** A game dealt by one person alone (holding both roles, seeing every
  hand) is dropped when the other joins ("Jerome joined — deal again", back to the lobby); and `start` first gives a role
  to everyone in the call who has none, so with two people present no one deals while holding both. Tests: `game.test.ts` "hidden information" (every preset, a game played through, four ways of holding
seats).

## The bot

`botAction(game, seat)` (`bot.ts`) sees only what a player sees. Discard: the tile leaving the fewest tiles from
ready (shanten — standard, seven pairs, orphans), then the most useful draws left (ukeire over tiles it can't see),
keeping what the variant needs (the last 1 / 9; a suit 三色全 needs); a lone honour / terminal first; the dropped suit
always first. Claims: always 胡; 杠 / 碰 / 吃 when it brings the hand closer (or opens a hand that must open, 开门, at
equal shanten). Declares 听 whenever it may. Kongs when shanten doesn't suffer. `runBots(game, isBot, now)` plays
bot seats until a human must act. It is "reasonable", not strong.
At the money table it can aim for 七小对儿 and 十三幺 (they are in the shanten), and once at most two tiles are of another suit
it keeps to one (清一色 / 混一色): the strays go first and it claims no other suit. Over a few hundred bot hands that came out
about even with the plain bot; starting from further away (three or four strays) lost money at two seats, so it doesn't.

## Lab parity & tests

- **Kotlin port**: `android-lab/core/src/main/kotlin/…/mahjong/` — `MahjongTiles` (+ rng), `MahjongRules`
  (`MahjongRulesKit.normalize`), `MahjongHand`, `MahjongScoring`, `MahjongTypes`, `MahjongGameEngine`
  (`MahjongEngine.apply / tick / seatsToAct / turnOptions`), `MahjongView` (`MahjongViews.viewFor / digest`),
  `MahjongBot`. The view classes decode the server's `mahjong` JSON as is.
- **Parity** (`android-lab/parity/fixtures/mahjong.ts` → `MahjongParityTest`): the money's working, sentences and numbers, 400
  practice questions (hand, choices, answer), tile names / glyphs, walls, 300
  random rule inputs normalized, 300 hands (decompositions, shanten, waits), 900 scored hands + payments, and **56
  whole games** (every preset × 2 / 4 seats × 4, two hands each) replayed step by step — bot moves (the Kotlin bot
  must choose the same), ~15 % random human-ish actions (many refused — the refusals must match), timed-out claim
  windows — comparing a digest of the whole state after every step, `viewFor` at points along the way and the full
  game at each hand's end.
- **TS tests**: `shared/mahjong/money.test.ts` (the money table: her sixteen numbers, stacking, kongs, the names, 天胡, 抢杠胡, hidden
  kongs, the preset on old apps, numbers and sentences, 1500 practice questions, every pinyin line), `shared/mahjong/hand.test.ts` (tiles, names, wall, rules, shapes, waits, shanten),
  `scoring.test.ts` (each variant's known winning and non-winning hands — every Northeast requirement, Harbin 报听 /
  摸宝 / 宝中宝, Sichuan 缺一门 / 根 / 龙七对, Cantonese / Guobiao minimums and big hands, payments),
  `game.test.ts` (claim priority, 截胡 vs 一炮多响, refusals, timeouts, kongs + replacement, robbing, 刮风下雨, flowers,
  draws + dealer rotation, 缺一门 phase, 血战 continuing, 报听 + 宝 visibility, hidden information, bots playing every
  preset to the end with tiles conserved and zero-sum scores).

## In a call

⋯ → 🎲 Activities → **🀄 Mahjong** (a row of its own; either person starts it). It is an in-call activity
(docs/VIDEO_CALLS.md) whose session carries **only the public side**; the game lives in the room.

- **The activity session** (`spec.kind: 'mahjong'`, built by `buildMahjongSpec`, never in the catalogue):
  `data.mahjong` = `MahjongPublic { status: lobby | playing, seats, rules, game_id, hands, scores, log }`
  (`shared/mahjong/call.ts`). Generic activity actions are refused (`mayAct` → false for this kind); ✕ closes it. The
  lesson's record (`activitySummary` lines) is `log` — one line per finished hand ("Hand 2 (东北麻将, 4 seats) · Jerome’s 西
  won on 王老师’s 南 discard with 五条 — 自摸 zìmō, 夹胡 jiā hú · 2 番 · +12"), never anyone's tiles.
- **The room is authoritative** (`worker/src/durable/call-room.ts`, "🀄 mahjong"): the game (`MahjongGame`, incl. the wall
  and the secret seed — two random UUIDs) is in its private storage under `mahjong`; **each socket gets only
  `viewFor(game, seatsForRoles(itsRoles))`** as `{ type: 'mahjong', session_id, view }` — after every change, and after a
  (re)join (with the welcome). Guests get nothing (games never run with a guest).
- **Seats ↔ people**: 2 seats → role a (the student), role b (the tutor); 4 seats → a, b, a, b — **two hands each**,
  alternating, so the turn always passes between the two people and each of your hands sits opposite the other. A solo
  (test) call holds both roles → every seat.
- **Client → room** `{ type: 'mahjong', session_id, op }` (`parseMahjongOp`; anything malformed is dropped):
  `config { seats?, rules? }` (lobby only, either person; the rules go through `normalizeRules` — never trusted),
  `start` (deals from the CSPRNG, `secure_wall`, with the call's pause; gives a role to anyone in the call without one
  first), `act { seat, action, game_id, hand, v }` (the seat must be one of the sender's; the move must be made on the
  current view — same game and hand, `v` not older than the moment the current **situation** began
  (`mahjongSituation`: phase, turn, the discard being claimed, the wall's count; kept as `mahjongMark`) — so a double
  tap or a 过 meant for the last discard is refused; then `applyMahjong` must accept it), `tick` (a nudge: the client's
  countdown or pause ran out), `next_hand { game_id, hand }`, `lobby` (the game ends; its lines stay). A refused op
  changes nothing and sends the sender their current view. Ops share the activity flood limit (10 a second).
- **The room's clock** closes claim windows: before every op (so a late answer finds the window closed) and on the
  room's **alarm**, which wakes for a window's `until` / `deadline` (`mahjongWakeAt`, merged into the presence plan's
  alarm) — a window never waits for a client's tick.
- **The end**: a hand that ends updates the public side (scores, a log line) for both. **Leave** ends a game gracefully
  (back to the lobby, "Jerome left — the game ended" in the log, the record kept); a dropped socket just resumes on rejoin;
  closing / replacing the activity or a guest coming in drops the hidden state.
- **Hidden-information test**: `worker/src/durable/__tests__/call-room-mahjong.test.ts` — every message a person received
  (raw JSON) never contains the seed, a run of the wall, the `wall` / `seed` keys; in every view the other seats' hands and
  drawn tiles are null, hidden kongs empty, claim / turn options only for their own seats, no 宝 before their 听 — through
  whole hands of 东北 / 哈尔滨 / 四川 with 2 and 4 seats; plus refusals (the other person's seat, out of turn, malformed,
  an old session, an early tick, changing rules mid-game, another game / hand / a future or missing version), the
  claim-window parity (the discarder gets the same messages whether or not the other could claim, closed by the
  alarm with no client tick), a late and a stale answer refused, two rooms with the same seed dealing different walls,
  a solo-dealt game dropped when the other joins, `start` splitting roles first, rejoin / leave / close — and
  `expectSameTable`: the drawn table (wall, dice, events) each person builds from what they received is identical, and
  the dice are the public game id's.

## Solo practice

`/mahjong` (More → Games & practice) — the same engine run on the device, **fully offline** (nothing is fetched):
the lobby (2 seats = you + 1 bot, 4 = you + 3 bots; any preset and toggles), then the table. You are seat 0; 小明 小红 小刚
play the rest with a short pause per move (`runBots`-style, one at a time). Claim windows wait for you (solo forces
`claim_ms: 0`). The game is kept on the device (web localStorage `mahjong-solo-v1`; Lab JsonCache `mahjong/solo`), so
leaving and coming back resumes it. Web `?seed=` deals a fixed game and `?fast=1` makes the bots instant (E2E,
screenshots).

## The screens

Web `frontend/src/components/mahjong/` (`MahjongTile` SVG, `MahjongTable`, `MahjongLobby` + `RulesSheet`,
`MahjongActivity`; lazy-loaded inside the activity tile's own `TileErrorBoundary`), `pages/MahjongPage.tsx`; Lab
`ui/mahjong/` (`MahjongTileView` Canvas, `MahjongTable`, `MahjongLobby` + `RulesSheet`, `MahjongActivityBody`, `MahjongNav`).

- **Tile art is our own** (no Unicode mahjong glyphs, no other game's artwork): ivory face with a depth edge over a
  blue back (so backs stand out on the green felt); 万 = the
  number in Chinese over a red 万; 筒 = rings laid out by count (blue / green / red, 一筒 a big red ring); 条 = bamboo sticks
  with a joint (一条 a single stalk with a leaf and a red bud — not a bird); 东南西北 dark ink, 中 red, 发 green, 白 an empty
  blue frame; flowers = the character + a small five-petal blossom; backs blue with an inner line.
- **Folded phone (412 px)**: the table is a square felt table (see "The table") with my hand as the **rack** along its
  bottom edge: 44 px tiles that wrap to two rows (14 tiles: 8 + 6), every tile a ≥ 44 px button; the drawn tile sits
  apart at the end (it rises into the rack when drawn). Tap once to lift, again (or 打 dǎ) to throw; 听 tīng checkbox when
  that throw makes the hand ready (报听 tables). Each seat's name, 庄, count, 听, 缺 and score sit in a corner of the table;
  in 4 seats your other hand is face up across the table, and **tabs** switch between "Your 东 hand / Your 西 hand" — the
  table turns so the active hand is at the bottom, and switches to the hand that must act ("⇄ Your 西 hand now", ● on
  the tab). The tutor on a desktop sees the same table larger (up to 720 px).
- **Chinese-learning touches**: buttons 吃 chī / 碰 pèng / 杠 gàng / 胡 hú / 过 guò / 听 tīng / 打 dǎ / 下一局 xià yì jú; the
  centre line says what happened ("王老师 打 五条 wǔ tiáo", "Jerome 碰 pèng!"); the claim prompt names the tile in Chinese,
  pinyin and English; **hold any tile** (~0.45 s) for its name (一万 · yí wàn · One of Characters, also 一饼 / 幺鸡);
  the **win screen** names the hand (its biggest item) and lists every scoring item in Chinese + pinyin + English with
  its 番, the total (and the cap), and each seat's payment; a draw is 流局 liújú.
- **Dark mode**: the table is felt green in both themes (darker in dark mode); the rules sheet follows the app theme.
- **The money table's win screen** works the money out instead of listing 番: 底 1 → + 花儿 / 杠 → × 2 per double with its name
  and the running amount → what each payer pays and the total in Chinese, pinyin and English → the sum as a sentence with
  ▶ → the names with no extra money.
- **Analytics** (no text): `mahjong.guide_open { tab, from, in_call }`, `mahjong.money_answer { set, ask, right, in_call }`,
  `mahjong.start { mode, preset, in_call }`, `mahjong.hand_end { result: win | lose | draw,
  fan, seats, in_call }`, `mahjong.tile_name { in_call }`, `mahjong.phrase_play { phrase (its fixed id), in_call }`,
  `mahjong.announce_toggle { on, in_call }` (+ `call.activity_start` with `activity_kind: mahjong`).
- **Tests**: web E2E `e2e/tests/mahjong.spec.ts` (the money table offline: the guide over a game, a win worked out, 算一算; solo on a phone, offline: rules sheet, a whole hand to the win screen,
  the next hand, tile size, hold for the name; in a call: two browsers set up the lobby together, the room deals, two-hand
  tabs, her screen shows only backs for his seats, his discard reaches her, close); Lab Roborazzi `lab-mahjong-01…23`
  (`MahjongScreenshots`: lobby, rules sheet, 2 seats, 4 seats, claim prompt, win screen, solo, the in-call tile, dark,
  mid-game with melds and a bubble, the win lay-down, the phrase strip, unfolded — plus tap twice to throw, hold for the
  name, the in-call op), `MahjongCallTest`; the table's model `shared/mahjong/table.test.ts` (+ `MahjongTableParityTest`).

### Why no 胡 button

A full hand (four sets + a pair) may still not win under a table's rules. Jerome (Dec 2026) had one at a 东北老规矩 table
with no 筒 (三色全 needs all three suits), and nothing said why the 胡 button wasn't there. Now, under the hand:

- **"To win here: ✓ 开门 a claimed set · ○ 三色全 all three suits (no 筒) …"**: what the table's rules ask for besides
  four sets and a pair, ticked off as the hand goes. Only at tables that ask for something (not at the default one).
- **"A full hand, but 东北老规矩 also needs 三色全 sān sè quán: all three suits (no 筒)."** where the button would be, when
  the tile just drawn or thrown makes a full hand the game refuses (also: too few 番 / 分, 听 not said, a dropped suit held).

`shared/mahjong/needs.ts` (`winNeeds`, `whyNoWin`, `seatNeeds`; Lab `MahjongNeeds.kt`, parity-tested with the scoring
hands). It is worked out on the player's own device from their own tiles; the view and the call room are unchanged. The
engine (`scoreWin`) alone decides who may win: this only explains a no.

## The guide

📖 胡牌 — in the lobby and in the table's top bar, solo and in a call, for the person who opened it only. It is a sheet over
the game: nothing about the game changes, and when the game needs you the sheet says so (轮到你了) with the way back pinned
at the bottom.

- **牌型 Hands**: 七小对儿, 清一色, 对对胡, 混一色, 单吊, 夹胡, 十三幺 — an example of each in our own tiles with the winning tile
  ringed, whether it doubles, the tutor's one-line Chinese explanation, pinyin, ▶. **胡法 Ways to win**: the six special ways,
  then who pays. **算钱 Money**: the formula, her money rules, the rules of the table. **算一算**: the practice below.
- **English is behind a tap** ("EN") on every line, as on her slides.
- Words, hands and questions are one file both apps read: `shared/data/mahjong/guide.json` (the Lab as a core resource).
  The tests score every example hand with the real engine and check every pinyin line with `applyYiBuToneChanges` (一 as a
  number in a sum stays yī: 一加一是二).
- ▶ is the practice TTS (`sayMahjong`, "Things to say"); opening the guide online keeps its clips (under 100) on the device.
- Web `MahjongGuide.tsx`, `MoneySteps.tsx`, `MoneyPractice.tsx`; Lab `MahjongGuideSheet.kt`, `MahjongMoneySteps.kt`.

## Work out the money

算一算 — read or hear a situation, look at the hand, tap who pays / how much, then see the working (the win screen's own
steps) and the answer in Chinese. First the tutor's six examples, then her ten questions, then made ones for ever.

- **Every answer comes from the real scorer.** A question is a `MoneySituation` (who wins, who deals, who threw it, the
  hand, flowers, kongs); `playSituation` builds a hand that fits and runs `scoreWin` + `settleWin`. `madeQuestion(seed, n)`
  picks a situation and says it in her words (`situationText`); the same seed gives the same questions in both apps. 十三幺
  is left out of the made ones (its price is our assumption).
- The six amounts to tap are the right one and the usual slips: doubled before adding the flowers, forgot a double, one
  player's share instead of the total. Right and wrong are never colour alone (✓ filled, ✗ crossed out).
- Offline. The place reached is kept on the device (web localStorage `mahjong-money-v1`, Lab prefs `lab-mahjong`).
- **In a call each person practises on their own screen** (from the guide); it is not shared — the tutor asks out loud, he
  taps. A shared version would be a second activity inside the game's activity; not built.

## The table

Jerome (Dec 2026): "Make the board way cooler and illustrative, so it represents a real board. Not a physics simulation,
but it looks like a real table, and it keeps track of which tiles are in which locations."

- **One model, both apps**: `shared/mahjong/table.ts` + `geometry.ts` (Lab `MahjongTableKit`, `MahjongGeometry`,
  parity-tested by `parity/fixtures/mahjong-table.ts` → `MahjongTableParityTest`: 14 whole games, every step's wall,
  events, phrases and announcements, and the full geometry every 9th step). Web `MahjongFelt.tsx` draws it as ONE SVG
  (a `<use>` per tile of symbols defined once); Lab `MahjongFelt.kt` paints it on one Canvas (`MahjongTileArt.kt`, the
  same art the rack tiles use, characters measured once).
- **The table, from the edge in** (seen from above, me at the bottom; 2 seats: the other across): a wooden rim and green
  felt; each player's hand **standing on its side** (backs; my other hand in 4 seats face up), the **melds at their right**
  (the claimed tile lies sideways on the side it came from: 上家 first, 对家 in the middle, 下家 last; a hidden kong's
  ends face down), **flowers** in a little row nearer the wall; the **wall two high** round all four sides (also with
  2 seats, as at a real table); the **river** in rows of 6 facing the middle, oldest first, the newest glowing, a claimed
  discard gone into the claimer's meld; the **dice** and the seat-wind discs (the turn's in gold, the dealer's ringed red)
  in the middle; the 宝 (Harbin) set aside by the back of the wall, face up only to a ready seat of mine. Tap any face-up
  tile on the table for its name.
- **The wall is physical** and **positional data comes only from public information**: the dice are `hash32(id:hand:dice)`
  of the game's PUBLIC id (in a call a random UUID independent of the wall, which comes from the CSPRNG; in solo the id is
  a separate random UUID from the seed). The wall's set size comes from the rules (`tileCount`), the stacks per side
  as even as it goes (136 → 17 a side, 144 → 18, 108 → 14 / 13, 112 → 14, 64 → 8). Count counter-clockwise from the dealer
  (the dealer is 1) to the side the dice total names, then that many stacks in from that wall's right end: the live wall
  starts there and is drawn clockwise; replacements (a flower's, a kong's) and the 宝 come off the other end. How much is
  gone from each end is worked out from the view: the back lost one tile per flower, per kong and for the 宝, the front
  the rest of `total − wall_count`. So the wall shrinks tile by tile exactly as the engine's count says (tested at every
  step of every preset). **Nothing new is sent**: the view is unchanged; the table is a pure function of it, so two people
  build the very same wall, dice and events (`table.test.ts`, and `expectSameTable` in the call-room test), and a model
  built from a view with every hidden field blanked is the same. (A 宝 swapped for a new one, 换宝, takes a tile off the
  back that the view only shows as a smaller count — the table puts it at the live end; cosmetic.)
- **What just happened** (`tableEvents(prev, next)`): from the public parts of two views, in order — discards (with 听),
  claims (a new meld, or a pung turned kong), flowers, a draw (from the back after a kong / flower), 听, wins, a drawn
  game; a new game or hand is a `deal`. A draw never names a tile.
- **Smooth, not physics**: each event flies a tile from where it was (the previous view's geometry) to where it is now —
  wall → hand on a draw (mine rises into the rack), hand → river on a discard, river → meld on 吃 / 碰 / 杠, hand → flower
  row; the dice roll at the deal; at the end every hand **lies down face up** (staggered) and the score sheet comes up
  1.6 s later (看牌 kàn pái peeks at the table again, 看分 kàn fēn back to the score). `prefers-reduced-motion` (web) /
  "remove animations" (Lab) turns every animation off.

## Things to say

- **The phrase strip** under the rack (`suggestedPhrases(view, mySeat, selectedTile)`): what a player would say right
  now, each with 汉字, pinyin, English and ▶ — **said out loud to the tutor; nothing is sent** (calls have no "say it"
  channel). Situations: the deal (掷骰子, 我坐庄 / 你坐庄), my turn (轮到我了, 我摸牌, 让我想想, 打五条 for the tile I've
  lifted, 自摸！ when I can, 杠！, 我听牌了 when that throw makes me ready), their turn (轮到你了, 该你了, 快点儿！, 好牌！),
  a claim window of mine (only what I may do: 胡了！ 杠！ 碰！ 吃！, then 过), after my own discard (你要吗？), 缺一门 (我缺万 …),
  the end (我赢了！ / 恭喜！ 你运气真好 差一点儿, 几番？ (at the money table 谁给钱？ 多少钱？), 流局了, 再来一局). Only my own view decides — never a word about
  another hand's options. Pinyin follows the card standard (tone marks, 一 / 不 changes: 再来一局 zài lái yì jú, 打一万
  dǎ yí wàn), checked against `applyYiBuToneChanges` in `table.test.ts`.
- **Announcements**: every discard and claim is said in a **speech bubble from that seat** ("五条！ wǔ tiáo!", "碰！",
  "听！五条", "暗杠！", "补花", "自摸！", "胡了！") and on the centre line ("王老师: 五条！ wǔ tiáo!"). Bots in solo "say" their
  moves the same way. Derived from the views each person already gets (no message, no timing tell).
- **🔊 Read moves aloud** (top bar): off by default in a call, on in solo; remembered per device and mode (web
  localStorage `mahjong-announce-v1-call|solo`, Lab prefs `lab-mahjong`). It reads other seats' moves (and any win), not
  my own. Audio is the **practice TTS** (`POST /api/practice/tts`: through `callProviderTTS`, the limiter and the `tts`
  cost-guard group, made once and kept in R2 by text) and cached on the device (web `getTTSWithCache`, Lab
  `MahjongVoice` files). While 🔊 is on and online, the table keeps every text it may say on the device
  (`mahjongSpokenTexts`: the phrases, the calls, every tile's name, 打 + name, 听！+ name — ~130 short clips per rule set,
  stopping at the first refusal), so announcements work offline in solo. Offline with nothing kept: no sound, the text is
  on screen ("No sound offline — just say it!").

## Sources

- **The money rules, the guide and the questions**: the tutor's own house rules (Dec 2026).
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
