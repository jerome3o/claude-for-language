# 📺 Watch: the black picture, failures that say why, listen first without auto-reveal

The video area is always a drawn stand-in (Lab `VideoStandIn`, web stand-in player). These images contain no frame of a real YouTube video.

## Lab app (Roborazzi, Pixel Fold folded)

![Listen first: played lines stay covered](lab-09-listen-first-played-lines-covered.png)
Listen first at 0:13. Lines 0:01–0:09 have played and are still covered. The highlight moved on to 0:13. Each row's ▶ time plays from that line.

![Listen first: rows tapped open](lab-10-listen-first-row-tapped-open.png)
The video is paused after a scroll by hand. Two rows have been tapped open: 0:05 shows the Chinese, pinyin and English, and 0:01 shows only the Chinese.

![Embedding off](lab-11-player-embedding-off.png)
YouTube error 150 (the owner turned off embedding). The player is replaced by the message and **Open on YouTube ↗**. The transcript still works.

![The video didn't load](lab-12-player-did-not-load.png)
No `onReady` from the player within 10 s. The screen says so and offers **Try again** and **Open on YouTube ↗**.

## Web

![Web: listen first, played lines covered](web-01-listen-first-played-lines-covered.png)
Listen first after three lines have played. The rows stay covered (`· · · tap to see`), and the ▶ time plays from each line.

![Web: rows tapped open](web-02-listen-first-rows-tapped-open.png)
Two rows tapped open: 0:02 shows the Chinese only, and 0:06 shows the Chinese, pinyin and English.

![Web: embedding off](web-03-embedding-off.png)
Error 150 shown in the player's place.

![Web: the video didn't load](web-04-did-not-load.png)
The 10-second ready timeout, with Try again.
