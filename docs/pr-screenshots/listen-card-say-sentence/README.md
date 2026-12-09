# 🎤 Say it — the word or a sentence (listening card, answer side)

Web, phone viewport 412×915 @2x (`e2e/tests/listen-card-say-sentence.spec.ts` with `SHOTS_DIR`).

![Answer side](01-answer-side.png)
The listening card after picking the characters: the small 🎤 pill sits right under Play, with "Practice — the card isn't rated."

![The word, said off](02-word-off.png)
Said the word on its own (音航 for 银行): "You said" with the pronunciation diff against the card — no rating, the card is still open.

![A clean sentence](03-sentence-clean.png)
A sentence with the word (我每天都去银行。): ✓ 银行 + ✓ Good sentence, quiet when clear.

![A flagged sentence](04-sentence-flagged.png)
A sentence that could be more natural (银行我去了明天。): the ✨ pill and the better version made automatically as one grey line (a router, never a grade).

![No word](05-no-word.png)
A longer take without the word: a quiet "Doesn't use 银行 yet", no read.

## Lab app (Roborazzi)

![Lab answer side](lab-01-answer-side.png)
The Lab listening card's answer side with the pill under Play.

![Lab word](lab-02-word.png)
The word said with tones off.

![Lab clean](lab-03-sentence-clean.png)
A clean sentence.

![Lab flagged](lab-04-sentence-flagged.png)
A flagged sentence: the instant pill (the better line follows when the rewrite lands).

![Lab no word](lab-05-no-word.png)
A take without the word.

![Lab offline](lab-07-offline.png)
Offline: "Needs a connection".
