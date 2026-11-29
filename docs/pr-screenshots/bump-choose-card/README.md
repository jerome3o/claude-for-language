# Hold ⚡ to choose the card — screenshots

Phone viewport (412×915 @2×). Web shots from `e2e/tests/bump-choose-card.spec.ts`; Lab shots from Roborazzi
(`android-lab/app/src/test/.../ui/bumps/BumpPickerScreenshots.kt`).

![Web: long press on the pass's ⚡ for 哪有哪有, English → 中文 ticked](01-web-pass-picker.png)
Web — homework pass, 哪有哪有: holding ⚡ opens the picker (the tap's listening card was ticked; English → 中文 chosen instead).

![Web: the toggle afterwards](02-web-english-today.png)
Web — the toggle now says "⚡ English → 中文 today ✓"; the hint stays accurate.

![Web: the picker on a word already in today](03-web-picker-bumped.png)
Web — holding ⚡ again: what is in today is ticked and marked "⚡ in today"; adding the listening card → "⚡ Study 2 cards today".

![Web: the session's first card](04-web-session-english-card.png)
Web — the session starts with the bumped English → 中文 card (⚡ Today badge).

![Lab: the picker from the pass](05-lab-pass-picker.png)
Lab — the same picker on the pass's ⚡ toggle.

![Lab: the picker on a bumped word](06-lab-picker-bumped.png)
Lab — a word already in today (listening card): change which cards.

![Lab: the toggle afterwards](07-lab-english-today.png)
Lab — "⚡ English → 中文 today ✓" with the hint under it.
