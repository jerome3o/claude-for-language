# 🔁 New audio in the sentence long-press menu

Phone viewport (412×915 at 2×), the study card's back, the card's own example sentence. Taken by
`e2e/tests/sentence-new-audio.spec.ts` (`SHOTS_DIR=…`).

![Long-press menu with 🔁 New audio](01-menu.png)
Long-press a sentence: the sentence, **🔁 New audio** with its hint, then "Stop showing this sentence" as before.

![Making new audio](02-making.png)
After the tap: "Making new audio…" with a spinner, the button off until the clip is made.

![After](03-after.png)
Made: the sheet closes and the new clip plays (the server's row points at a fresh key).

![Offline](04-offline.png)
Offline: the button is off and says "Needs a connection"; nothing is asked.

The Lab app's sheet is drawn by Roborazzi in `SentenceNewAudioTest` (`sentence-new-audio-01-sheet`,
`sentence-new-audio-02-making`; run by the Android Lab Build's app tests). They are not committed here: this container
could not run Gradle to record them (the build daemon was killed for lack of memory each time).
