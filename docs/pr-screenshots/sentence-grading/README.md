# Sentence grading: one checker, the pills Claude sees, Open in Coach

Phone size (412×915 @2x). The web shots come from `e2e/tests/lesson-sentence-verdict.spec.ts` (`SENTENCE_VERDICT_SHOTS=<dir>`).
The Lab shots are Roborazzi `SentenceGradingScreenshots`. Docs: docs/STUDY_SESSION.md "Sentence making: an honest verdict"
and docs/INSTANT_FEEDBACK.md "Pills Claude sees".

## Web

![Garbled sentence flagged](web-01-garbled-flagged.png)
A garbled sentence the old grader passed: Claude agrees with Jev's "Hard to follow", so the grade is ≈ and never ✓. The pills stay under the grade and 💬 Open in Coach shows.

![A pill's reason](web-02-pill-reason.png)
Tapping a pill opens a 1–2 line reason about THIS sentence.

![Open in Coach](web-03-open-in-coach.png)
Open in Coach: the thread starts with the lesson's own check, with no second Claude call. It shows the same headline, the exercise and the same pills with Claude's word on each. His garbled sentence is never shown as a correction.

![Claude corrects a pill](web-04-claude-corrects-a-pill.png)
Jev said "Could be more natural" and Claude disagrees. The pill is struck through with Claude's note, and its reason is open.

![Long spoken sentence right](web-05-long-spoken-right.png)
A long spoken sentence with no punctuation is graded right, and its "Clear" pill is kept.

## Lab app

![Lab: garbled flagged](lab-01-garbled-flagged.png)
The garbled sentence is ≈, with the kept pills and 💬 Open in Coach.

![Lab: long spoken right](lab-02-long-spoken-right.png)
The long spoken sentence is right.

![Lab: Claude corrects a pill](lab-03-claude-corrects-a-pill.png)
Claude strikes "Could be more natural", and the pill's reason is open.

![Lab: no comma is right](lab-04-no-comma-right.png)
Jerome's 除非…否则 sentence, said without a pause: the old "missing comma" verdict now shows as right.

![Lab: the Coach carries the check](lab-05-coach-carries-the-check.png)
The Coach analysis seeded from the lesson: the grade, the exercise and the pills with Claude's word on each.
