# 🎙 Podcast episode — continuous play, whole-card reveal, 🎤 Say it (Lab app, Pixel Fold 412 dp)

Roborazzi renders of `ui/podcasts/EpisodeScreen.kt` (`PodcastsScreenshots`). The segments are made up — no real podcast text or audio.

![Listen first](podcasts-05-player-listen-first.png)
Every segment covered: ▶ in each card's corner plays the episode from there; a tap anywhere else on a card uncovers it. No "↻ Again" / "➕ Words"; the bar has ⏮ ⏪ 10 s ▶ ⏩ 10 s ⏭, 0.75× and the reveal mode.

![Revealed with 🎤](podcasts-09-revealed-mic.png)
Once a segment's Chinese shows, 🎤 sits beside ▶ (same round button). The bottom of the card has no buttons, so all of that space reveals the next line.

![Practised](podcasts-11-practised.png)
After 🎤 Say it on a long segment: the "You said" row with the missing characters marked, and "≈ N% of the characters right", inside the card under the English.

![Playing, followed](podcasts-12-playing-follows.png)
Playing straight through: the segment playing has the orange border and "● Now playing" (even while it is still covered), and the list keeps it in view.

![Back to now](podcasts-13-follow-chip.png)
Scrolled away by hand while it plays: following pauses and "↑ Back to now" brings the list back to the segment playing.
