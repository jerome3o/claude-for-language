# A tap on the card's hanzi: one-word card → the character, sentence card → the word

Web at 412×915 @2x (Playwright, `e2e/tests/explorer-tap-word.spec.ts`), Lab from Roborazzi (`ExplorerTapWordTest`).

![Web: the one-word card 极端](web-01-one-word-card.png)
Web: the answer side of the one-word card 极端 (jíduān, "extreme"). Each character is its own tap target.

![Web: 极 tapped → the character view with "Open 极端"](web-02-char-with-word-link.png)
Web: tapping 极 opens the character 极 (before this change it opened the word 极端). "Open 极端 — the card's word ›" pushes the word view, and ← comes back.

![Web: a sentence card, 签 → 签证](web-03-sentence-card-word.png)
Web: on a sentence card, tapping 签 still opens the word it sits in (签证).

![Lab: 银 tapped on the 银行 card → the character with "Open 银行"](lab-01-char-with-word-link.png)
Lab: on the one-word card 银行, tapping 银 opens the character 银, with "Open 银行 — the card's word ›".

![Lab: a sentence card, 签 → 签证](lab-02-sentence-card-word.png)
Lab: on a sentence card, tapping 签 opens 签证.
