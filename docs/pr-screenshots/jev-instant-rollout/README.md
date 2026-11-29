# Instant feedback rollout: Jev's read while Claude checks

Phone viewport (412×915 @2x), from `e2e/tests/instant-while-checking.spec.ts`. Claude's check is held in these shots so
the wait can be seen. Jev's answer comes from the worker's E2E stand-in.

**Before**: "Claude is checking…" alone for 1.5–3 s.

![Translate, flagged](instant-check-01-translate-flag.png)
A lesson's "Say it in Chinese": "≈ Could be more natural" shows at once under "Claude is checking…". It is chips only, never a verdict, and Claude's card replaces it.

![Translate, clear](instant-check-02-translate-clear.png)
A clean read shows "Clear · checking…" and never an early ✓.

![Sentence making](instant-check-03-sentence-making.png)
Make a sentence: "Hard to follow" / "Something's off" show at once while Claude grades.

![Lab](lab-instant-07-while-claude-checks.png)
Lab app: the same line under "Claude is checking…", flagged and clear.
