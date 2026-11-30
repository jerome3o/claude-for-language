# A spoken answer comes back spoken after leaving Study

Phone viewport 412×915 at 2×, from `e2e/tests/study-resume-spoken.spec.ts`. The word is 强大 (qiángdà, "powerful"),
and the take is heard as "它是一个内心强大的人。".

![Before: the typed diff](resume-spoken-00-before-typed-diff.png)

Before: the English → 汉字 card answered by speaking a sentence, after leaving and a reload. It showed
"✗ 8 extra characters · YOUR ANSWER", the typed-answer diff, and "🎤 Say it again" was gone.

![After: English → 汉字](resume-spoken-01-typing-card-after-reload.png)

After: the same card after ✕, the Decks page, Study again and a reload. It shows the "You said" row with
✓ Used in a sentence, the instant read and 🎤 Say it again, and no typed diff.

![After: read card](resume-spoken-02-read-card-after-reload.png)

After: the read card (强大 → meaning) with a take used in a sentence, after leaving and a reload. The "You said" box
and its instant read are back, and so are 🎤 Record again and the take itself (⋯ → Play my recording).
