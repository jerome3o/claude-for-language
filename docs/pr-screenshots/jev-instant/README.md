# Instant feedback (Jev) — read cards: use the word in a sentence

Phone viewport (412×915 @2x). Web shots come from `e2e/tests/read-card-sentence.spec.ts` with the worker's E2E
stand-in for Jev (`fakeInstantSignals`) and for the sentence fix. Lab shots are Roborazzi (`InstantFeedbackScreenshots`).

**Before**: a word said inside a sentence was the yellow "≈ Contains the answer" box with a round ✎ — see
[`../you-said-design/web-after-02-contains.png`](../you-said-design/web-after-02-contains.png).

## Web

![Tip on the question](web-read-sentence-01-tip.png)
The question side of a word read card, the first few times: "Tip: say the word in a sentence for feedback".

![Word only](web-read-sentence-02-word-only.png)
Just the word: ✓ Match, as before — no instant read.

![Sentence, clean](web-read-sentence-03-clean.png)
A natural sentence: "✓ Used in a sentence" (green, counts as a match) + Jev's "✓ Natural", no buttons, a quiet "More ▸" to the Coach.

![Sentence, flagged](web-read-sentence-04-flagged.png)
A flagged sentence (银行我去了明天): "≈ Could be more natural" + ✨ Say it better + Open in Coach.

![Say it better](web-read-sentence-05-say-it-better.png)
✨ Say it better: his sentence minimally rewritten with one line why, ▶ + 🎤 Say it to practise it.

## Lab app

![Lab clean](lab/instant-01-sentence-clean.png)
Lab: clean sentence.

![Lab clean dark](lab/instant-02-sentence-clean-dark.png)
Lab: clean sentence, dark.

![Lab flagged](lab/instant-03-sentence-flagged.png)
Lab: flagged sentence.

![Lab say it better](lab/instant-04-say-it-better.png)
Lab: the rewrite with its why and ▶ + 🎤 Say it.

![Lab say it better dark](lab/instant-05-say-it-better-dark.png)
Lab: the rewrite, dark.

![Lab tip](lab/instant-06-tip.png)
Lab: the question-side tip.
