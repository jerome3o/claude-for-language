# Audio: listening speed, card speed 0.8, pick a voice + speed for one sentence

Phone viewport (412×915 @2x), web app, real worker in E2E mode (`e2e/tests/sentence-audio-pick.spec.ts`).

![Settings → Listening speed, default "As made"](web-01-settings-as-made.png)
Settings → Study → Listening speed: the default "As made" (older clips 60 %, newer 80 %).

![Listening speed at 75 % with Speed up slowly](web-02-settings-speed-up.png)
The slider at 75 % of natural speech, "Speed up slowly" on (next step 78 % in 14 days, up to 85 %).

![The sentence's long-press menu](web-03-menu.png)
Long-press an example sentence: 🔁 New audio above the hide reasons.

![The voice + speed picker](web-04-picker.png)
🔁 New audio → the picker in the same sheet: voice chips, the generation-speed slider (70 % · A little slow), ▶ Preview; ✓ Use this pinned in the footer (off until there is a take).

![A take ready](web-05-take.png)
A take made and played: ▶ Play it again / ↻ Try again, ✓ Use this enabled.

![After Use this](web-06-after-use.png)
✓ Use this: the sheet closes and the sentence plays its new clip.

## Lab app (Roborazzi, `ListeningSpeedScreenshots`, `SentenceNewAudioTest`)

![Lab: Listening speed, As made](lab-01-listening-as-made.png)
Settings → Study → Listening speed, default "As made".

![Lab: Listening speed with Speed up slowly](lab-02-listening-speed-up.png)
63 % after one step, "Speed up slowly" on, its max slider.

![Lab: the sentence menu](lab-03-menu.png)
The sentence's long-press menu with 🔁 New audio.

![Lab: the picker](lab-04-picker.png)
The voice + speed picker (footer: Back · ✓ Use this, off until there is a take).

![Lab: a take ready](lab-05-take.png)
A take ready: Play it again / Try again, ✓ Use this; the note says it plays at his listening speed.
