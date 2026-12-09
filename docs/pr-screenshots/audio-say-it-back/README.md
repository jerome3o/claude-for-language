# Say it back — hands-free turns in audio lessons

Web (phone 412×915 @2x, real worker in E2E mode, Chromium's fake microphone, the transcription stand-in):

![Player with hands-free on](01-player-handsfree-on.png)
The player of a composed lesson with two `say` turns: 🎧 Hands-free on by default, the note under the controls.

![A turn, listening](02-turn-listening.png)
At a turn the lesson stops and listens: what to say, ○○ for the right takes needed, Skip.

![After a right take](03-turn-right-take.png)
A right take: ding, "你说的 … ✓", one dot filled, listening again.

![After a wrong take](04-turn-wrong-take.png)
A wrong take: soft buzz, "你说的 … ✕", the model sentence played again from the file.

![The summary](05-summary.png)
After the last turn: "1 / 2 right first time", ↺ Practise again.

![Transcript badges](06-transcript-badges.png)
The transcript marks each turn's line: 🎤 ×2 → 🎤 ✓ once done.

Lab app (Roborazzi):

![Lab listening](lab-say-01-listening.png)
The turn while listening (live words "你说的 我打算去"); runs in the background service, so it works with the screen off.

![Lab right](lab-say-02-right.png)
After a right take.

![Lab wrong](lab-say-03-wrong.png)
After a wrong take, the model playing again.

![Lab summary](lab-say-04-summary.png)
The summary at the end.

![Lab unfolded](lab-say-05-listening-unfolded.png)
Unfolded (≥ 640dp).

The lock-screen / `🎧 Hands-free — listening at your turns` notification is drawn by Android and can't be rendered in a JVM test.
