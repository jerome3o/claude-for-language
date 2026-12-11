# Tone check: Fussy's lines set from the calibration data

Phone viewport (412×915 @2x). The card is 牛舍是牛睡觉的地方。 said correctly, a run of 4th tones into a neutral 的.
Azure's answers are mocked with realistic per-phoneme scores. Before (the uniform 85 line):
[`../tone-check-calibrate/02-near-miss.png`](../tone-check-calibrate/02-near-miss.png), where 是 at 83 failed.

![Pass](01-pass-soft-4th-tone.png)
**01 — The same take now passes Fussy.** 是 at 83 with its vowel / tone part at 70 failed the old 85 line. A 4th tone's
line is now 80 (the native 5th percentile), so the whole take is "Tones ✓".

![Numbers 80](02-numbers-4th-tone-needs-80.png)
**02 — Tap 是: "83 of 100 · Needs 80 · Sounded fine".** The bar's dashed line sits at the calibrated line.

![Near miss 87](03-near-miss-2nd-before-4th.png)
**03 — A 2nd tone before a 4th still has a high line.** The second 牛 (niú) at 85, before 睡 (shuì), with a weak final:
under its 87 line. The chip says "Tones: 牛 may be off — should be niú (2nd)".

![Numbers 87](04-numbers-needs-87.png)
**04 — Tap 牛: "85 of 100 · Needs 87".**
