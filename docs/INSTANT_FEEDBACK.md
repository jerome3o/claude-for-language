# Instant feedback (Jev)

*Nov 2026. Built on the experiment in [docs/experiments/JEV.md](./experiments/JEV.md) (parts 1 and 2).*

Jerome: "find places where I do voice recordings and get some kind of grading back, build general tooling for the Jev
stuff and use it all over the place to give appropriate feedback." Jev — TypeSafe's one-pass decision model — answers a
batch of narrow questions about a sentence in ~70–110 ms for ~$0.0001. The experiment showed it is a good **router**
and a poor **grader**, and this tooling is built on exactly that:

- **Never a verdict.** A 3-way ✓ / ≈ / ✗ from Jev disagrees with Claude about 1 time in 3. The app never shows one.
- **Its "bad" ends are reliable flags.** understandable ≤ 2 (97% not right per Claude), errors = serious (97%),
  "a teacher would say it better" (82%), natural ≤ 2 (91%), meaning = no (100%) → shown at once as "Hard to follow",
  "Something's off", "Could be more natural", "Doesn't quite make sense".
- **`clean` (the `no_flag` gate)**: meaning = yes ∧ P(better way) < 0.2 ∧ no flag — ~18–20% of answers, ~90% of them a
  later ✓ from Claude. The only case where an instant ✓ may stand without Claude, and only where a wrong ✓ is cheap
  (practice).
- **"Clear" is not a ✓**: understandable 4 is only ~72% a later ✓ → "Clear · checking…" while Claude checks.

## The pieces

| Piece | Where | What |
|---|---|---|
| Client | `worker/src/services/jev/client.ts` | `askJev(state, questions, deps)`: ONE batched request to `POST https://api.typesafe.ai/v1/systemone` (model `jev-latest`, bearer `TYPESAFE_AI_KEY`), 1.5 s hard timeout per attempt, one retry on 429 / 5xx / a network error within 2.5 s, **never throws** (null = the surface behaves as before). Nothing is logged but the status. |
| Rubric | `worker/src/services/jev/rubric.ts` | The experiment's five questions — meaning (choice yes / partly / no), understandable (score 1–4), natural (score 1–4), errors (score serious / minor / none), better way (noul) — with a context per surface. The "target words used right" question is dropped (it said yes to nearly everything). `readJevSignals`: scores rounded to the nearest level. |
| Route + view | `shared/instant-feedback/instant.ts` (Lab `core/…/InstantFeedback.kt`, parity-tested by `parity/fixtures/instant-feedback.ts`) | `instantRoute(signals)` → `clean` / `flagged` (+ flags, most important first) / `unsure`; `instantView(result, { claudeChecking, allowFinal })` → chips, whether to offer ✨ Say it better / the Coach, whether the ✓ is final; `instantFixProblem` (what Claude's fix is told); `isSentenceAttempt`, the tip rule, the read card's task line. |
| Service | `worker/src/services/instant-feedback.ts` | Validates the request (`pickInstantInput`), builds the STATE (the same user turn Claude's check of that surface sees), caches the signals for everyone in `lesson_answer_checks` (`instant:` + surface + context + answer without punctuation; `exercise_type` `instant:<surface>`, verdict = route; `INSTANT_FEEDBACK_VERSION`). E2E_TEST_MODE → `fakeInstantSignals` FIRST. |
| Endpoint | `worker/src/routes/instant-feedback.ts` | `POST /api/instant-feedback { surface, answer, input?, words?, task?, prompt_en?, model_answer?, model_pinyin?, exercise_type?, focus?, hints? }` → 200 `{ result: { route, flags, signals } \| null, cached, ms, reason? }` (null: no key = `unavailable`, Jev failed / timed out = `failed`); 400 `problems`. Cost guard group **`ai`**. |
| Web | `frontend/src/api/instantFeedback.ts`, `components/instantFeedback/InstantFeedbackLine.tsx` | `getInstantFeedback` (never throws, 4 s client timeout, one request per distinct answer a session), `useInstantFeedback(request)`, `InstantFeedbackLine` (chips, ✨ Say it better → `/api/lessons/sentence-fix` → the rewrite + why + ▶ / 🎤 Say it, Open in Coach). |
| Lab | `data/api/InstantFeedbackApi.kt`, `ui/study/InstantFeedbackViews.kt` | `InstantFeedbackCache.get` (same contract), `InstantSentenceLine`, `InstantLineContent` (stateless, screenshots), `SentenceTipPref`. |

Surfaces (the `surface` field): `read_sentence` (a read card's word used in a sentence), `sentence_making`, `translate`,
`oral`. Each surface's context is the experiment's (translate) or written the same way.

### The E2E stand-in

`fakeInstantSignals` (hermetic — no Jev call in E2E, whatever key is set): the answer contains 乱 → hard to follow +
something off; starts with the target word (银行我去了) or contains 吗吗 → could be more natural; contains 吧 → unsure;
anything else → clean.

## Costs

- Jev: ~2,000–2,600 input tokens a request at $0.042 / M, output free ≈ **$0.0001 a read**. Recorded as `server.ai_call`
  (provider `typesafe`, model `jev-…`) by the app-wide fetch wrapper (`services/analytics/ai-usage.ts`), so it is in the
  AI dashboard (`ai_usage` MCP tool) and the daily AI cost cap like any model call. Plus `server.instant_feedback`
  (surface, outcome, flags, cached, ms, reason).
- ✨ Say it better is a Claude call (the sentence-making fix: Haiku, Sonnet fallback, ~$0.002) — only on a tap, cached
  for everyone.
- A cached read (the same sentence for the same word) costs nothing.

## Privacy

The learner's sentence (text only, never a recording) is sent to TypeSafe — named on the privacy page (`/privacy`,
`frontend/src/pages/PrivacyPage.tsx`) with the other processors. Analytics carry ids / enums / counts only:
`feedback.instant_shown { surface, outcome, flags, cached, ms, where }`, `feedback.instant_improve { surface, outcome,
result }`, `feedback.instant_coach { surface, outcome, quiet }`, `feedback.instant_practise { surface, result }`,
`feedback.instant_tip { n }`.

## Where it is used

### Read cards: use the word in a sentence (`read_sentence`)

Jerome: "on READING cards (中文 → meaning) … I want to be able to use it in a SENTENCE instead of just saying the word,
and get immediate feedback — could I have said it better? is there a more idiomatic way?"

- **Detect**: a read card (hanzi → meaning) of a WORD (`noteKind` word), a take that isn't a plain match but contains
  the word (`containsExpected` — by hanzi or by sound, homophone-aware) with ≥ 2 more Chinese characters
  (`isSentenceAttempt`). Then the box says **"✓ Used in a sentence"** (green; the reading counts as a match — as
  "contains" always did for Good / Hard mode / the homework pass) instead of the yellow "≈ Contains the answer".
- **Instant read** of the sentence (target word + its meaning as context, task "Use 银行 (bank) in a sentence of your
  own."), shown under "You said":
  - clean → "✓ Natural", no buttons, a quiet "More ▸" to the Coach;
  - flagged → its chips + **✨ Say it better** + **Open in Coach**;
  - unsure → "Clear" / "Mostly clear" + both buttons.
- **✨ Say it better** = the sentence-making fix path (`POST /api/lessons/sentence-fix`, words = [the word], told the
  flags as the problem): his sentence minimally rewritten + one line why (the fix tool's new optional `why`), then ▶ +
  🎤 Say it to practise it (PractiseSentence / Lab `PractiseSentenceRow`; nothing stored).
- **Open in Coach** = the card's existing "Check in Coach" path (the sentence checked in a Claude thread, back to the card).
- Never blocks rating; practice only (no new review event); offline → nothing extra (the take still matches the word).
- The first 5 word read cards (per device) show **"Tip: say the word in a sentence for feedback"** under the hanzi —
  never again once he has used a word in a sentence.
- Web `pages/StudyPage.tsx` (session + homework pass), Lab `ui/study/CardStage.kt` (`TranscriptionLine`, `CardFront`).
  Tests: `shared/instant-feedback/instant.test.ts`, `worker/src/services/__tests__/instant-feedback.test.ts`,
  `InstantFeedbackLine.test.tsx`, E2E `e2e/tests/read-card-sentence.spec.ts`, Lab `InstantFeedbackParityTest`,
  `InstantFeedbackScreenshots`.
