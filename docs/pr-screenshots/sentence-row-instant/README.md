# Sentence rows: instant read first

Web, 412×915 @2x, from `e2e/tests/sentence-row-instant.spec.ts` (E2E stand-ins for Jev and Claude). A card's
English-first row, 🎤 "Say it in Chinese" (docs/STUDY_SESSION.md "Practise a sentence aloud" → "Instant read first").

![Instant green](01-instant-green.png)
Jerome's take 今天我请客 for "Today I'm treating everyone to a meal": the quiet instant read is final at once — "✓ Natural ·
Worded differently", 吃饭 greyed as not said. The server skipped Claude (`skip_if_quiet`).

![Explain more](02-instant-green-explain-more.png)
"Explain more ›" asks Claude on demand and shows its explanation in place; the row stays green.

![Yellow while Claude checks](03-instant-yellow-while-checking.png)
A read with something to improve: "≈ Could be better" + its pill at once, his take with quiet marks, while Claude checks.

![After Claude](04-after-claude.png)
Claude's verdict replaces the instant line (its word on the pill kept, struck where it disagreed).

![Red while Claude checks](05-instant-red-while-checking.png)
"✗ Hard to follow" + its other flags as pills at once, while Claude checks (the row above shows Claude's result).
