# Jev in the Coach — instant read on ✏️ Check + ⚡ Quick check (beta)

Web, 412×915 @2x, E2E stand-ins (fake Jev, fake Claude). Taken by `e2e/tests/coach-instant-read.spec.ts` with `SHOOT=1`.

## ✏️ Check (Full mode): the instant read while Claude checks

![Flagged](web-01-check-flagged-instant.png)

Right after ✏️ Check on 我吃了饭先: Jev flags "≈ Could be more natural" at once, with "Claude is checking…", inside the pending card.

![Clean](web-02-check-clean-instant.png)

A clean sentence (我先吃了饭): "✓ Looks natural · Claude is checking…".

![After Claude](web-03-after-claude.png)

Claude's check lands and replaces the card — the instant line is gone (here the E2E Claude says "Looks good!", disagreeing with Jev: Claude is the grade of record).

## ⚡ Quick check (beta)

![Mode switch](web-04-mode-switch.png)

The mode switch on the Chats box (Full | ⚡ Quick beta): in Quick mode ✏️ Check becomes "⚡ Quick check".

![Not quite yet](web-05-quick-not-yet.png)

Try 1: "≈ Not quite yet" + the issue pill "Word order?", then 💡 Hint · ↻ Try again and the Explain · Go further links.

![Explain](web-06-quick-explain.png)

💡 Hint revealed level 1 (Where); Explain opened Claude's 1–3 lines (never the answer).

![Hint on a retry](web-07-quick-hint.png)

Try 2 is still off: the earlier hint stays (· try 1) and 💡 Another hint reveals level 2 (What kind).

![Natural](web-08-quick-natural.png)

Try 3 reads clean: "🎉 ✓ Natural — on try 3", with Next sentence · Explain anyway.
