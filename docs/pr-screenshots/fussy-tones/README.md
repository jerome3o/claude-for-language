# Fussy tones — spoken answers checked by their tones

Web at the phone viewport (412×915, 2×). Lab app via Roborazzi. The card is 只有 (zhǐyǒu, "only"). The take is heard as 只有, so the transcript matches.

![Tone wrong](01-tone-wrong.png)
01 — Azure flags 只's tone. The answer turns ✗ (not green) and the row is ≈ "Tones: 只 should be zhǐ (3rd)". Below it, 只 is yellow with "zhǐ · tone" (tap it to hear the card), 有 is ✓. The rating buttons are unchanged.

![Tones right](02-tones-right.png)
02 — every tone is right (the worker's E2E stand-in). The row shows ✓ Match and "Tones ✓".

![Tones not checked](03-tones-not-checked.png)
03 — the check couldn't run (network error, offline, more than 4 s, or over budget). The row shows ✓ Match and the small note "Tones not checked". The transcript decides.

![Settings](04-settings-tone-check.png)
04 — Settings → Study → Tone check: Fussy (default) / Normal / Off.

## Lab app

The Lab states are the Roborazzi test `ToneCheckScreenshots` (`study-tone-check-01-tone-wrong`, `-02-tone-wrong-dark`,
`-03-right`, `-04-not-checked`, `-05-setting`). It renders and its tag assertions pass in the Android Lab Build. Its
PNGs are not attached here: the shared build container ran out of memory each time it tried to record them (the
Gradle daemon was killed). Record them with `cd android-lab && ./gradlew :app:recordRoborazziDebug --tests '*ToneCheckScreenshots*'`.
