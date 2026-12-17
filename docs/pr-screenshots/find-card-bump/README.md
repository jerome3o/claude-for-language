# Find a card → ⚡ Study it today (+ ＋ Add: the whole phrase as one card)

Phone viewport (412×915). Web = Playwright @2x from `e2e/tests/find-card-bump.spec.ts`; Lab = Roborazzi from `FindCardTest`.

## Web

![Home](web-01-home-find-bar.png)
Home: the 🔍 Find a card bar at the bottom of the scroll.

![Results](web-02-find-results.png)
/find?q=走一步 — 走一步看一步 first (best match), then 往后走 (its sentence has 走一步).

![Sheet](web-03-card-actions-sheet.png)
Tap a result → the card actions sheet (not the editor): ⚡ Study it today rows with each card's state, ✏️ Edit · 🔍 Explore · ↑ Up next.

![Bumped](web-04-find-bumped.png)
Saved: the confirmation toast and "⚡ Today" on the row.

![Add — already have](web-05-add-already-have.png)
＋ Add, typed 走一步看一步: "You already have this card" above the word chips.

![Add — sheet](web-06-add-card-actions.png)
…which opens the same card actions sheet.

![Add — as one card](web-07-add-as-one-card.png)
A saying he doesn't have (三天打鱼两天晒网): "＋ Add it as one card".

![Add — explorer](web-08-add-whole-explorer.png)
…opens the whole phrase in the explorer, with + Add as card.

## Lab app

![Lab home](lab-01-home.png)
Home: 🔍 in the header and the Find a card bar at the bottom.

![Lab empty](lab-02-empty.png)
Find a card, nothing typed yet.

![Lab results](lab-03-results.png)
Results, best match first; ⚡ Today on a bumped word; ✏️ Edit on each row.

![Lab sheet](lab-04-sheet.png)
The card actions sheet: English → 中文 chosen.

![Lab sheet in today](lab-05-sheet-in-today.png)
The sheet for a word already in today (and #2 on Up next).

![Lab sheet dark](lab-06-sheet-dark.png)
The sheet in dark mode.

![Lab add have](lab-07-add-have.png)
＋ Add: "You already have this card".

![Lab add whole](lab-08-add-whole.png)
＋ Add: "＋ Add it as one card".
