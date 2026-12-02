# Make a sentence: instant ✓ first

Phone size (412×915 @2x web; the Lab's Roborazzi phone). Made-up sentences; Claude's check held in the E2E spec so the
wait can be seen (`e2e/tests/sentence-making-instant.spec.ts`).

## Web

![Instant ✓](web-01-instant-ok.png)
A read clean on every question with 对 and 有希望 both correct: "✓ Looks natural", Continue enabled, Claude checking underneath ("Checking the details…").

![Claude lands](web-02-claude-lands.png)
Claude's card lands and replaces the instant line (as before).

![Retry round](web-03-retry-round.png)
Continued on the instant ✓, Claude's late "needs work" put the exercise in the retry round.

![End waiting](web-04-end-waiting.png)
The run already through: the end waits for the verdict before recording the completion ("Claude is still checking a sentence…").

![Soft line](web-05-soft-line.png)
An unsure read with nothing wrong (P(better) 0.4) says its soft "A teacher might phrase it differently · checking…"; the self-check waits behind "Don't wait — check it myself".

## Lab

![Lab instant ✓](lab-sentence-instant-01-looks-natural.png)
The same instant ✓ + Continue in the Lab app.

![Lab Claude lands](lab-sentence-instant-02-claude-lands.png)
Claude's card in its place.

![Lab soft line](lab-sentence-instant-03-soft-line.png)
The soft line while Claude checks.

![Lab heard as](lab-sentence-instant-04-heard-as.png)
A spoken 住得 + 离 transcribed as 住的里: both word chips ✓ with "heard as 住的" / "heard as 里" (was ✗ red).
