# 🎧 Real voices first — screenshots

Synthetic sources and made-up lines only (generated silence, a made-up tutor and podcast). Web shots at 412×915 @2x
from `e2e/tests/real-voices.spec.ts`; Lab shots from `RealVoicesListenScreenshotTest` (Roborazzi).

## Web

![Listening question, real rows on top](web-01-listening-question.png)
A listening card: two real podcast rows on top (audio only), the TTS sentence under them.

![A card made in a lesson](web-02-lesson-question.png)
A card made in a recorded lesson: the tutor's lines first ("🎧 Real · lesson · 3 Oct"), then a podcast. His own lesson lines never appear here.

![The answer side](web-03-lesson-answer.png)
The answer side: the lines the question played come first and are open, with their text, English and source.

![Homework pass, listening card](web-04-pass-listening-question.png)
The homework pass's listening card gets the same treatment: the lesson first, audio only.

![Homework pass, reading card answer](web-05-pass-reading-answer.png)
A reading card's answer side in the pass: "🎧 Heard in your audio (2)", opened here by a tap (it opens by itself only on a line of the card's own lesson).

## Lab app

![Lab listening question](lab-01-question.png)
A listening card: the lesson's line and a podcast line on top, then two TTS sentences. His own line is left out.

![Lab answer](lab-02-answer.png)
The answer side: the lesson's line first and open, with its English. His own line is further down, behind "Your own voice (1)".

![Lab pass listening question](lab-03-pass-question.png)
The homework pass's listening card.

![Lab pass reading answer](lab-04-pass-reading-answer.png)
A reading card's answer side in the pass: the section under the sentences.
