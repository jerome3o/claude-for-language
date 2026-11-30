# Coach ⚡ Quick toggle — off the chips row, beside ✏️ Check

The `Full | ⚡ Quick beta` segmented control used to sit at the end of the Chats box's suggestions row and clipped the
chips. It is now ONE on / off switch, **⚡ Quick BETA ◯—**, under the box at the end of the hint row — shown only while
✏️ Check / ⚡ Quick check is offered. The suggestions row holds only chips and scrolls cleanly.

## Web (412×915 @2x unless noted; taken by `e2e/tests/coach-instant-read.spec.ts` with `SHOOT=1 SHOOT_DIR=coach-mode-toggle`)

![Full](web-04a-toggle-full.png)

Chinese typed, Full mode: ✏️ Check beside Ask, the toggle off at the end of the hint row; the chips row has only chips.

![Quick](web-04b-toggle-quick.png)

After switching on: ✏️ Check became ⚡ Quick check and the note "⚡ Quick check on — instant feedback, Claude on demand"
shows in the hint's place for 3 s. (The 💬 feedback button no longer sits over the box's corner on the Chats tab.)

![Unfolded](web-04c-toggle-quick-unfolded.png)

The unfolded Pixel Fold width: the same row, the hint on one line, nothing clipped.

![Quick check screen](web-05-quick-not-yet.png)

The Quick check screen: the same toggle, on, in its header (off → back to the Chats box in Full mode).

## Lab app (Roborazzi, `ChatsCoachToggleTest`)

![Idle](lab-coach-toggle-01-idle-chips-only.png)

Idle box: the suggestion chips only — no toggle until there is something to check.

![Full](lab-coach-toggle-02-typing-full.png)

Chinese typed, Full: ✏️ Check beside Ask, the toggle off under the box.

![Quick](lab-coach-toggle-03-typing-quick.png)

Quick: ⚡ Quick check, the toggle on.

![Switched](lab-coach-toggle-04-switched-note.png)

Right after the switch: the mode note in the hint's place.

![Spoken review](lab-coach-toggle-05-spoken-review-quick.png)

A spoken take under review: the buttons under the review, the toggle at the end of the hint row.

![Dark](lab-coach-toggle-06-typing-quick-dark.png)

Dark theme.

![Unfolded](lab-coach-toggle-07-unfolded-quick.png)

Unfolded.

![Quick check screen](lab-coach-toggle-08-quick-check-screen.png)

The Quick check screen's header with the toggle on.
