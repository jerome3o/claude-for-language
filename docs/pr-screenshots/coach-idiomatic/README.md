# Coach Translate: the natural way, "Which do you mean?", practise against any shown version

Phone viewport (412×915 @2×). Web shots are from `e2e/tests/coach-translate.spec.ts` (`SHOOT=1`, the worker's E2E stand-in model); Lab shots are Roborazzi (`CoachClarifyTest`).

## Web

![Natural translation](web-01-translation.png)
Jerome's province question: the recommended line is the natural one (外地), the note says in one line where it departs from the English, the literal version is an alternative "closer to the English, but less natural".

![Which do you mean?](web-02-clarify.png)
An ambiguous sentence ("Can you help me?"): Claude asks first — a chip per reading + "Just translate it", or answer in the composer.

![After picking](web-03-after-pick.png)
"Someone I don't know" tapped: the chips go, the translation for that reading (请问，您…) follows in the same thread.

![Practise another version](web-04-practise-other-version.png)
🎤 under the recommended line, saying the literal alternative: judged against that version (✓ Match) with "You said another version shown here".

## Lab app

![Lab clarify](lab-13-clarify.png)
The question with its chips.

![Lab answered](lab-14-clarify-answered.png)
Answered: the question stays, the chips go, the translation for that reading.

![Lab natural translation](lab-15-natural-translation.png)
The natural translation with the literal one as an alternative.

![Lab practise other version](lab-16-practise-other-version.png)
The practise row judging a take against the other version it matched.
