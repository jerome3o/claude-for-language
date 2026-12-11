# Tone check: recalibrated, honest, with a score bar per character

Phone viewport (412×915 @2x). The card is Jerome's own example, 牛舍是牛睡觉的地方。, said correctly — a run of 4th
tones into a neutral 的, the case that the first Fussy rule failed ("Tones: 是 睡 觉 +1 more"). Azure answers are
mocked with realistic per-phoneme scores. Before: [`../fussy-tones/01-tone-wrong.png`](../fussy-tones/01-tone-wrong.png).

![Pass](01-pass-native-like-run.png)
**01 — The same native-like run now passes Fussy.** Each tile fills like a bar to its Azure score (80–94 here), with a
thin dashed line at the mode's pass mark (85 for a toned syllable; the Normal 80 for the neutral 的 and 方).

![Near miss](02-near-miss.png)
**02 — A near miss.** 是 at 83 (just under the 85 line) with its vowel / tone part at 70: amber, "tone?", and the chip
says it honestly: "Tones: 是 may be off — should be shì (4th)".

![Clear miss](03-clear-miss.png)
**03 — A clear miss.** 睡 at 64 with its final at 40: flagged (it would be under Normal's line too).

![Tap for numbers](04-tap-for-numbers.png)
**04 — Tap a character for its numbers.** The score against the line, the weaker part in plain words (the consonant
92 vs the vowel / tone part 40 · weakest), the pinyin with its tone, and ▶ Hear it (the card's clip).

![Numbers on a neutral syllable](05-numbers-neutral.png)
**05 — A neutral syllable's numbers.** 的 (de) at 80 needs the Normal 80 only: a neutral tone is never a tone problem.
