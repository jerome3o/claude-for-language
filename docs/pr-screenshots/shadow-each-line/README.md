# 🗣 Shadow — say each line after the speaker (+ the Watch reader)

Web at the phone viewport (412×915, 2×), from `e2e/tests/shadow.spec.ts` — the YouTube player is the dev-build
stand-in (a drawn colour clip, never a real video), the transcript is the E2E stand-in dialogue, the take's
transcription is mocked. Lab from Roborazzi (`ShadowScreenshots`), the player a drawn box.

## Web

![Watch: Shadow started — the line plays](web/01-watch-shadow-listen.png)
Watch → 🗣 Shadow: the panel replaces the line card under the video (never over it); the line plays first.

![Watch: the line ended — the microphone is open](web/02-watch-shadow-listening.png)
The line paused at its end and the mic opened by itself (⏹ to stop, or it stops when he goes quiet).

![Watch: You said + score](web/03-watch-shadow-result.png)
"You said" with the differences marked, "✓ 100% — well said", 🔁 Hear it again · 🎤 Try again · ➡ Next line, the summary.

![Watch: a take that missed some of it](web/04-watch-shadow-partial.png)
A partial take: the characters that differ marked, "≈ N% of the line right", 2 lines in the summary.

![Watch reader: embedding off](web/05-watch-reader.png)
A video whose owner turned embedding off: why, ▶ Watch on YouTube, 🎧 My audio and the real-voices tip; each line is read by the app voice ("🔊 App voice").

![Watch reader + Shadow](web/06-watch-reader-shadow.png)
Shadow on the reader, labelled "App voice — not the original speaker".

![My audio: Shadow on the source page](web/07-my-audio-shadow.png)
🎧 My audio → a recording's transcript → 🗣 Shadow with the real speaker's voice.

## Lab app

![Lab: your turn](lab/shadow-01-watch-your-turn.png)
Lab Watch → 🗣 Shadow, waiting for a tap on 🎤 (hands-free off).

![Lab: listening](lab/shadow-02-watch-listening.png)
Listening, the words as they are heard.

![Lab: result](lab/shadow-03-watch-result.png)
"You said" + the score line.

![Lab: reader + Shadow](lab/shadow-04-watch-reader-app-voice.png)
Embedding off: the reader with Shadow, labelled as the app voice.

![Lab: reader](lab/shadow-05-watch-reader.png)
The reader without Shadow: ▶ Watch on YouTube, 🎧 My audio, the tip; ▶ reads on with the app voice.
