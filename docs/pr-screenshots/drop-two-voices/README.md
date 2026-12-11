# News Anchor and Mature Woman removed by ear

Phone viewport (412×915, 2×). Seeded with the production voice pool (Dec 2026).

![Web: 🔁 New audio picker](01-web-picker.png)
Web, 🔁 New audio on a sentence: the voice chips no longer include News Anchor or Mature Woman (8 curated voices).

![Lab: 🔁 New audio picker](lab-02-picker.png)
Lab (Roborazzi `sentence-new-audio-02-picker`, fed the same 8 voices the API now sends).

![Admin: voice pool](02-admin-voice-pool.png)
`/admin/audio` → Voice pool: the curated list without the two voices; the production pool (8 voices) is still valid.

![Admin: MiniMax's list](03-admin-minimax-list.png)
"Check MiniMax's voice list": both still listed by MiniMax, marked "left out: removed by ear (Dec 2026): …" so nobody adds them back.

![Admin: MiniMax role voices](04-admin-minimax-role-voices.png)
MiniMax's female role voice is now Kind-hearted Auntie (News Anchor is no longer an option).
