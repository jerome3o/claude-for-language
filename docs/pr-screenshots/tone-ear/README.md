# 🎧 Tone ear — screenshots

Seed vocabulary only (买 / 卖, 汤 / 糖, 有 / 又, 时间 / 实践, 问 / 吻, 你好, 谢谢). Web shots are from
`e2e/tests/tone-ear.spec.ts` (`TONE_SHOTS=…`) at 412 × 915 @2×; Lab: see below.

## Web (`/practice/tones`, More → Practice → 🎧 Tone ear)

![Start](01-start.png)
Start: 5 tone-mate groups found in his words, listed; Mix / Which word? / Which tones? / In a sentence; Show pinyin.

![Which word?](02-which-word.png)
Which word? — a clip plays (▶ Replay · 🐢 0.75×); two tone mates, hanzi + English.

![Which tones?](03-which-tones.png)
Which tones? — pinyin only, the real tones and three plausible swaps.

![In a sentence](04-sentence.png)
In a sentence — a sentence where either word fits plays; which word was in it?

![In a sentence, answered](04b-sentence-answered.png)
✓ at once: the word, the sentence with its word-joined pinyin and English (the E2E stand-in sentence).

![A miss, side by side](05-miss-side-by-side.png)
✗ — the right word, its pinyin and English, both words side by side to replay; it comes back later (2 / 21).

![End](07-end.png)
The end: score, streak, 🏆 new best, his tone ear (per tone), the pair missed with ▶ both, confetti, Again.

## Lab app (`/practice/tones`, More → Practice)

The Lab screens are covered by Roborazzi `ToneEarScreenshots` (`tone-ear-01-start` … `tone-ear-08-unfolded`, the same
states as above + unfolded) and `ToneEarGameTest`, both green in CI's "App unit tests" job. Their PNGs are not in this
folder: recording them needs `:app:compileDebugKotlin` locally, which the shared build container's memory limit killed
on every attempt. Record with `cd android-lab && ./gradlew :app:recordRoborazziDebug --tests '*ToneEarScreenshots*'`.
