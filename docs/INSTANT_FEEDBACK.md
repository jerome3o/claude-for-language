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
- **"Clear" is not a ✓**: understandable 4 is only ~72% a later ✓ — it used to say "Clear · checking…" while Claude
  checked; since Nov 2026 a read with nothing wrong says NOTHING ("Quiet when clear" below).

## Quiet when clear (Nov 2026)

Jerome, on 强大 (他 said 它是一个内心强大的人; the box was green, then a "Clear ▸" chip, ✨ Say it better and Open in
Coach): "if I said the thing clearly, or even if it matches one of the example sentences perfectly, the say it better and
… open in coach buttons probably just shouldn't appear … It could just be green and successful. And absence of other
things means that I said the thing well."

- **Nothing wrong = nothing shown** (`isQuietInstant`, `InstantView.quiet`): route `clean`, or route `unsure` with meaning
  yes + understandable 4 + errors none (no flag). No chip, no ✨ Say it better, no Open in Coach, no 💬 Coach pill (gone);
  the Coach stays in the card's ⋯ → Sentence coach. While Claude checks the same answer: nothing either (Claude's card is
  the word), and after it no kept pill — Claude is not told about one (`reviewPillIds` → []).
- **Something small still says so**: unsure with a minor error, understandable 3 or meaning "partly" → **"Mostly clear"**
  (+ the better version, automatic since Dec 2026; "Mostly clear · checking…" while Claude checks). Every flag shows as before.
- **An example sentence said = no read at all** (`matchedExampleSentence`, `shared/instant-feedback/exampleMatch.ts`, Lab
  `InstantFeedback.matchedExample`, parity-tested): the take is the card's own sentence or a sentence of its set by the
  Coach's practise rule (`practiseSentence`: punctuation / spaces / numbers ignored, homophones by sound — 他 / 她 / 它 —,
  an optional 儿, one swallowed 是 / 的 / 了; NOT `contains` — more words around it get the read). No Jev call; the read
  card and the English → 汉字 card (the picked example first) show the green box alone.
- Analytics: `feedback.instant_shown { …, quiet }` (quiet = nothing was shown).

## The better version, automatically (Dec 2026)

Jerome (a sentence said in the homework pass, "the same principle applies to the other cards where I can record a
sentence"): "I don't like how big the 'say it more naturally' and the 'open coach' buttons are … From the little Jev 'could
be more natural' — if that gets flagged, we should automatically spin up Haiku to generate a more natural version of it …
maybe we just show the better version, just the hanzi, in a grey light thing underneath it. Maybe when I click on it, it
expands. Something lower profile."

The line on the read card (session + homework pass) and the English → 汉字 card — web `InstantFeedbackLine`, Lab
`InstantSentenceLine` / `InstantLineContent`, one component each:

```
(nothing)                         a quiet read — unchanged ("Quiet when clear")
[◌ Could be more natural]         flagged / Mostly clear: the better version is being made (a tiny spinner, no tap)
[✨ Could be more natural]        ready — the first chip's glyph changes
  我明天去银行。                    the better hanzi alone, one muted grey line (… when long)
— tap the pill or the line —
  A better way to say it
  我明天去银行。 Wǒ míngtiān qù yínháng. I'm going to the bank tomorrow.
  Time (明天) goes before the verb …   (the rewrite's one-line why)
  ▶  🎤 Say it                       (PractiseSentence / PractiseSentenceRow, compact)
  Open in Coach ›                    (a small text link)
— tap again: collapsed to the grey line —
[≈ Could be more natural]         nothing to change, or it failed / offline: the pill alone, no spinner left, no error;
                                  a tap opens the chip's own reason (`/api/instant-feedback/explain`) + "Open in Coach ›"
```

- **No big buttons**: ✨ Say it better and Open in Coach are gone from the line. The Coach stays reachable as the small
  "Open in Coach ›" link (and the card's ⋯ → Sentence coach).
- **When** (shared `instantView(...).better`, Lab `InstantFeedback.view().better`, parity-tested): a flag, or unsure with
  something small ("Mostly clear") — never on a quiet read, never while Claude checks the same answer
  (`InstantWhileChecking`: chips only), never offline, and only where the surface gives a fix request (the line under
  "You said", i.e. after he has said something — never on a question side). The first chip's glyph:
  `instantChipLead(tone, status, first)` — `spinner` while loading, ✨ when ready, else the tone's ≈ / ✓ / nothing.
- **The call**: `POST /api/lessons/sentence-fix { …, fast: true }` → `autoFixSentence` (services/sentence-making.ts):
  the sentence-making fix (`fixMadeSentence`) with `HAIKU_MODEL` only — `structuredCall`, forced tool, thinking off,
  2 attempts, NO larger fallback, 12 s timeout — told the flags as the problem (`instantFixProblem`). The same validated
  `SentenceFix` (his sentence minimally rewritten + one line why; same-sound swaps refused). A tap on the lesson's ✨ Show a
  fixed version keeps the larger model as its last attempt.
- **"Nothing to change"**: when the model, told twice, still hands his sentence back, the reply is `{ fix: null, same:
  true }` (cached too, beside the fix's row) and the line shows the pill alone — the flag is Jev's honest read, so it
  stays; we just have no better version to show. Any other failure (busy, declined, offline) → the pill alone.
- **Never twice**: the fix's cache in `lesson_answer_checks` (words + task + sentence, shared with the tapped fix) on the
  server; on the device the app's fix map + a "same" set + the request on its way are shared (web `autoBetterSentence`,
  Lab `SentenceFixCache.auto`), so a card that re-renders never asks again.
- **E2E stand-in first**: `sentenceMakingDeps` answers with `fakeSentenceMakingClient` whenever `E2E_TEST_MODE` is
  `true` (e.g. 银行我去了明天 → 我明天去银行。 + its why). Cost guard group **`ai`** (`/api/lessons/sentence-fix`, tested).
- **Analytics** (enums / counts only): `feedback.instant_better_auto { surface, outcome (the route), result: ready | same
  | failed | offline, cached, ms, where }`, `feedback.instant_better_open { surface, outcome, where }` (expanded);
  `feedback.instant_coach` (the link), `feedback.instant_practise` (🎤 Say it) as before; `feedback.instant_improve` (the
  old ✨ Say it better tap) is gone. Kotlin mirror `AnalyticsEvents.kt`.
- Tests: `shared/instant-feedback/instant.test.ts` (+ parity `chipLeads`), `InstantFeedbackLine.test.tsx`, worker
  `lesson-sentence-check.test.ts` / `sentence-making.test.ts` ("autoFixSentence"), Lab `InstantFeedbackParityTest`,
  `InstantFeedbackScreenshots` (Roborazzi `instant-03…06`, `11`), `ProductionSentenceScreenshots`; E2E
  `read-card-sentence.spec.ts`, `production-card-sentence.spec.ts`, `homework-pass-voice.spec.ts` ("the homework pass: a
  flagged sentence"). Screenshots `docs/pr-screenshots/instant-better-line/`.

### Before: one Say it better card (Nov 2026)

Jerome: a chip's reason box and the ✨ Say it better card under it "do the same thing" — so the chips became plain labels
and ✨ Say it better opened ONE card (the better version + the rewrite's one why line), the chip's reason only the fallback
why when the rewrite failed, Open in Coach the one secondary button. Dec 2026 made that card automatic and small (above);
the chip's reason is still the fallback, now on a tap of the pill.

## Word ✓, sentence ✓ / ≈ / ✗ (Nov 2026)

Jerome, on 方面 (English → 汉字 card; picked 他在学习方面很聪明, said 学习方面他很聪明; the box went fully green): "I got the
WORD right but didn't really say the sentence right … green around the word, but orange or red around the sentence."
`sentenceTone({ exampleMatch, result, reading })` (`shared/instant-feedback/instant.ts`, Lab `InstantFeedback.sentenceTone`,
parity-tested) gives the "You said" box / row the SENTENCE's colour; the word's ✓ is a small green pill inside it
("✓ 方面"). The card's own verdict (rating, Hard mode, the homework pass) is unchanged: the word was said.

| Tone | When | Box |
|---|---|---|
| `right` | an example said (`Matches the example`), or a read with nothing wrong (`isQuietInstant`) | ✓ green "Good sentence", nothing under it |
| `close` | understandable but not good Chinese: a minor error, understandable 3, meaning partly (a paraphrase that drops / changes part of the picked example), Could be more natural, Something's off (errors serious), Check the target word | ≈ yellow "Sentence could be better" + the chips + the better version (automatic, Dec 2026) |
| `wrong` | it makes no sense: Doesn't quite make sense (meaning no), Hard to follow (understandable ≤ 2), A target word is missing | ✗ red "Sentence unclear" + the chips + buttons |
| `checking` | the read is on its way | blue dots "Checking the sentence…" — never green first |
| `unknown` | no read (offline, a failure, no key) | grey "Used in a sentence", the word pill only |

A serious grammar error in a sentence that is still understandable is ≈, not ✗ (Jerome: "understandable but not good
Chinese → orange, made no sense → red"). A re-ordering alone is the instant read's call, never red by itself. **The 方面
case**: a representative read of 学习方面他很聪明 against the picked example (meaning yes, understandable 4, natural 3,
errors minor — 在 dropped —, P(better) 0.4) is ≈ "Sentence could be better"; the same read with no error would be ✓.
On the English → 汉字 card the example row marks the example's characters he didn't say (`diffHanzi`) and has **🎤 Say
it** — the Coach's practise row on the example (practice only; `coach.practise_say { surface: production_example }`).
Web `YouSaid` / `YouSaidRow` (`sentenceTone`), Lab `YouSaidBox` / `SpokenResultRow`; screenshots
`docs/pr-screenshots/quiet-when-clear/`.

## The pieces

| Piece | Where | What |
|---|---|---|
| Client | `worker/src/services/jev/client.ts` | `askJev(state, questions, deps)`: ONE batched request to `POST https://api.typesafe.ai/v1/systemone` (model `jev-latest`, bearer `TYPESAFE_AI_KEY`), 1.5 s hard timeout per attempt, one retry on 429 / 5xx / a network error within 2.5 s, **never throws** (null = the surface behaves as before). Nothing is logged but the status. |
| Rubric | `worker/src/services/jev/rubric.ts` | The experiment's five questions (+ the "transcription slip" question on a spoken answer, "Transcription slips" below) — meaning (choice yes / partly / no), understandable (score 1–4), natural (score 1–4), errors (score serious / minor / none), better way (noul) — with a context per surface. The old yes/no "target words used right" question was dropped (it said yes to nearly everything); for `sentence_making` it is back as ONE question per target word with three options — correct / misused / missing (`targetWordQuestion`, experiment part 3) — read into `signals.target` (the worst word). `readJevSignals`: scores rounded to the nearest level. |
| Route + view | `shared/instant-feedback/instant.ts` (Lab `core/…/InstantFeedback.kt`, parity-tested by `parity/fixtures/instant-feedback.ts`) | `instantRoute(signals)` → `clean` / `flagged` (+ flags, most important first) / `unsure`; `instantView(result, { claudeChecking, allowFinal })` → chips, whether to make the better version automatically (`better`) / the Coach link, whether the ✓ is final; `instantChipLead` (the first chip's spinner / ✨); `instantFixProblem` (what Claude's fix is told); `isSentenceAttempt`, the read card's task line. |
| Service | `worker/src/services/instant-feedback.ts` | Validates the request (`pickInstantInput`), builds the STATE (the same user turn Claude's check of that surface sees), caches the signals for everyone in `lesson_answer_checks` (`instant:` + surface + context + answer without punctuation; `exercise_type` `instant:<surface>`, verdict = route; `INSTANT_FEEDBACK_VERSION`). E2E_TEST_MODE → `fakeInstantSignals` FIRST. |
| Endpoint | `worker/src/routes/instant-feedback.ts` | `POST /api/instant-feedback { surface, answer, input?, words?, task?, prompt_en?, model_answer?, model_pinyin?, exercise_type?, focus?, hints? }` → 200 `{ result: { route, flags, signals } \| null, cached, ms, reason? }` (null: no key = `unavailable`, Jev failed / timed out = `failed`); 400 `problems`. Cost guard group **`ai`**. |
| Web | `frontend/src/api/instantFeedback.ts`, `components/instantFeedback/InstantFeedbackLine.tsx`, `api/lessonPractice.ts` | `getInstantFeedback` (never throws, 4 s client timeout, one request per distinct answer a session), `useInstantFeedback(request)`, `InstantFeedbackLine` (the small chips; a flag → the better version made automatically, `autoBetterSentence` → `/api/lessons/sentence-fix { fast: true }`: spinner → ✨ + the grey hanzi line → tap: why, ▶ / 🎤 Say it, "Open in Coach ›"). |
| Lab | `data/api/InstantFeedbackApi.kt`, `data/api/LessonsApi.kt` (`sentenceAutoFix`), `data/lessons/SentenceFixCache.kt` (`auto`), `ui/study/InstantFeedbackViews.kt` | `InstantFeedbackCache.get` (same contract), `InstantSentenceLine`, `InstantLineContent` (stateless, screenshots). |

Surfaces (the `surface` field): `read_sentence` (a word card's word used in a sentence of his own — the read card, and the
English → 汉字 card when no example was picked), `sentence_making`, `translate` (also the English → 汉字 card's picked
English example), `oral`, `coach_check` (a sentence of his own sent to the Coach — ✏️ Check and ⚡ Quick check; no task,
`prompt_en` = the English he meant when given; also asks the issue-type questions, below). Each surface's context is the
experiment's (translate) or written the same way.

### The E2E stand-in

`fakeInstantSignals` (hermetic — no Jev call in E2E, whatever key is set): the answer contains 乱 → hard to follow +
something off; starts with the target word (银行我去了) or contains 吗吗 → could be more natural; contains 吧 → unsure with a minor slip ("Mostly clear");
contains 其实 → unsure with nothing wrong and P(better) 0.4 (sentence_making's soft line); anything else → clean (on
sentence_making: every target word in the sentence → target correct, so the instant ✓; one missing → word missing).

### The Coach (`coach_check`): instant read on ✏️ Check + ⚡ Quick check (beta)

Full rules in docs/CHAT.md "Jev in the Coach". In short:

- **✏️ Check** (Full mode): the app fires the read from the CLIENT the moment he taps, in parallel with starting
  Claude's check; the pending check card shows it — flags + "Claude is checking…", or "✓ Looks natural · Claude is
  checking…", or nothing when unsure (`coachCheckingLine`, shared/coach/quick.ts). Claude's result replaces the card;
  the read is never stored as the analysis and never stands beside Claude's grade.
- **⚡ Quick check** (an experimental mode): Jev only. "✓ Natural" or "Not quite yet" (amber; red for meaning off /
  hard to follow) + the issue pills, 💡 Hint (Claude's three levels on demand: where → what kind → the fix → the answer)
  · ↻ Try again. Here a clean read IS the final word — practice, where a wrong ✓ is cheap (the `allowFinal` rule).

### Issue types (`coach_check` only)

Jerome wanted the "Not quite yet" to say WHAT KIND of problem it is, at once. The same ONE Jev request asks one yes / no
(noul) question per kind of mistake, the most useful first (`ISSUE_QUESTION_TEXT` / `issueQuestions` in
`services/jev/rubric.ts`; ids, labels, thresholds and the pill rule in `shared/instant-feedback/issues.ts`, Lab
`InstantIssues.kt`, parity-tested):

| id | pill | threshold | precision / recall there (synthetic check: run 1 · run 2 without "Word choice?") | asks |
|---|---|---|---|---|
| word_order | Word order? | 0.8 | 100 % / 63 % · 100 % / 63 % | a word / phrase in the wrong place (an adverb after the verb, time / place after the verb) |
| missing_word | Something missing? | 0.7 | 80 % / 80 % · 80 % / 80 % | a verb, 是, 的, an object or a preposition left out (an optional 了 / 的 / subject is NOT missing) |
| extra_word | Extra word? | 0.9 | 67 % / 80 % · 80 % / 80 % | 很 before 是, 是 before an adjective, a doubled word |
| aspect | 了 / 过 / 着? | 0.7 | 83 % / 100 % · 83 % / 100 % | an aspect particle missing, extra or misplaced |
| measure_word | Measure word? | 0.5 | 100 % / 60 % · 100 % / 60 % | a measure word missing or wrong |
| de | 的 / 得 / 地? | 0.7 | 83 % / 100 % · 83 % / 100 % | the wrong one of 的 / 得 / 地 |
| negation | 不 / 没? | 0.5 | 100 % / 83 % · 100 % / 67 % | 不 vs 没, or where the negation stands |
| question_form | Question form? | 0.7 | 100 % / 100 % · 100 % / 100 % | 吗 with a question word / A不A, a doubled 吗 |
| unnatural | Unnatural phrasing? | 0.7 | 100 % / 60 % · 100 % / 80 % | grammatical but not how a native speaker would say it |

**Dropped: "Word choice?"** (a word that doesn't fit — 刚 / 刚才, 再 / 在, a collocation Chinese doesn't use): on the
synthetic check it fired on most wrong sentences of EVERY kind — 14–23 % precision up to 0.8, 50 % / 20 % at 0.9 — so it
is not asked.

- **Meaning** is not a question of its own: the rubric's `meaning = no` (100 % "not right") → "Meaning off" when he gave
  the English he meant, else "Doesn't quite make sense"; always the first pill.
- **The rule** (`issuePills`): the meaning pill, then the questions over their threshold, most confident first (ties in
  the table's order), at most 3; when none fired on a read that isn't fine, the rubric's own flags (Hard to follow ·
  Something's off · Could be more natural). Only on a read that is NOT fine (`quickPassed` false).
- **Tentative on purpose**: only the rubric's five questions were calibrated against Claude on real answers (parts 1–3);
  these only on a small synthetic set, so every issue pill ends in "?" and each threshold is the most PRECISE one on that
  set — a missed pill costs nothing (💡 Hint finds it), a wrong one sends him hunting for a mistake he didn't make. The
  💡 hint call is told the pills he saw, and may ignore a wrong one.
- **Sanity check** (part 4, `scripts/experiments/jev/issues.mjs` + `issues-run.mjs`, workflow `jev-experiment.yml`
  mode `issues`, run 30 Nov 2026): 70 SYNTHETIC sentences written for it (5 per kind of mistake, a few with two, + 20
  good ones; no learner data), the production `coach_check` questions; Jev answered all 70 both times (p50 73 / 110 ms). **No question
  fired on any of the 20 good sentences at any threshold (0.5–0.9)** — the precision lost is one kind of mistake taken
  for another (word order and extra word fire on other broken sentences; "Word choice?" on nearly all of them). 5
  sentences a type is small: re-run the workflow (mode `issues`) after changing a question, and grow the set before
  trusting a recall figure.
- Cost: 9 more questions in the same request (≈ 3× the input tokens of the five ≈ $0.0003 a read), only on `coach_check`;
  cached with the read (`issues` in the stored JSON).
- E2E stand-in `fakeInstantIssues`: 乱 → word order + something missing; 吗吗 → question form; 先 after 了 at the end
  (我吃了饭先) → word order (and `fakeInstantSignals` makes that sentence "Could be more natural").

## Costs

- Jev: ~2,000–2,600 input tokens a request at $0.042 / M, output free ≈ **$0.0001 a read**. Recorded as `server.ai_call`
  (provider `typesafe`, model `jev-…`) by the app-wide fetch wrapper (`services/analytics/ai-usage.ts`), so it is in the
  AI dashboard (`ai_usage` MCP tool) and the daily AI cost cap like any model call. Plus `server.instant_feedback`
  (surface, outcome, flags, cached, ms, reason).
- The better version is ONE small-model call (Haiku only, ~1.2k input + ~150 output tokens ≈ **$0.002 a new sentence**;
  a second attempt only when the first was refused) made automatically on a flagged / Mostly clear read — cached for
  everyone, "nothing to change" too, so a sentence never costs twice. Roughly: a flagged read on maybe 1 in 3–4 of his
  sentences → well under a cent a session. (Before Dec 2026: the same fix only on a tap, with a larger-model fallback.)
- A cached read (the same sentence for the same word) costs nothing.

## Privacy

The learner's sentence (text only, never a recording) is sent to TypeSafe — named on the privacy page (`/privacy`,
`frontend/src/pages/PrivacyPage.tsx`) with the other processors. Analytics carry ids / enums / counts only:
`feedback.instant_shown { surface, outcome, flags, cached, ms, where }`, `feedback.instant_better_auto { surface, outcome,
result, cached, ms }`, `feedback.instant_better_open { surface, outcome }`, `feedback.instant_coach { surface, outcome,
quiet }`, `feedback.instant_practise { surface, result }`.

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
  - nothing wrong (clean, or unsure but fully clear) → nothing ("Quiet when clear"; the 💬 Coach pill went with it);
  - flagged → its small chips, and the better version made automatically (spinner → ✨ + the grey line → tap to expand);
  - unsure with a slip → "Mostly clear", the same;
  - the box itself takes the sentence's tone ("Word ✓, sentence ✓ / ≈ / ✗").
- **The better version** = the sentence-making fix path on the small model (`POST /api/lessons/sentence-fix { fast: true
  }`, words = [the word], told the flags as the problem): his sentence minimally rewritten + one line why, then ▶ + 🎤
  Say it to practise it (PractiseSentence / Lab `PractiseSentenceRow`; nothing stored). "The better version,
  automatically" above.
- **Open in Coach ›** (a small link in the expanded version) = the card's existing "Check in Coach" path (the sentence
  checked in a Claude thread, back to the card).
- Never blocks rating; practice only (no new review event); offline → nothing extra (the take still matches the word).
- No tip on the question side: the "Tip: say the word in a sentence for feedback" line of PR #812 was removed in
  Nov 2026 (Jerome: "It's going to get old really quick"); the card's "💡 Use in a sentence" prompt stays.
- Web `pages/StudyPage.tsx` (session + homework pass), Lab `ui/study/CardStage.kt` (`TranscriptionLine`).
  Tests: `shared/instant-feedback/instant.test.ts`, `worker/src/services/__tests__/instant-feedback.test.ts`,
  `InstantFeedbackLine.test.tsx`, E2E `e2e/tests/read-card-sentence.spec.ts`, Lab `InstantFeedbackParityTest`,
  `InstantFeedbackScreenshots`.

### Transcription slips (Nov 2026)

Jerome said 煸 biān ("to stir-fry until dry") in a sentence; the recogniser wrote **先你需要编饭** — 编 is biān too, the
same syllable and tone. The You-said box rightly said "✓ Used in a sentence" (that check is by sound), but the instant
read flagged "≈ Doesn't quite make sense" + "≈ Hard to follow", and "A better way to say it" said "Changed 编 (braid) to
煸 (stir-fry)" — feedback on a mistake he never made. Its pinyin also read "xiān nǐ xūyào煸fàn". Jerome: "prompt it to
not care that much about transcription errors if the tones were correct … make sure the feedback I get is relevant."

1. **The word is put back first** (`restoreTargetWord`, shared/cards/answer.ts; Lab `AnswerKey.restoreTargetWord`,
   parity-tested by `parity/fixtures/restore-word.ts`): when a spoken transcript doesn't hold the card's word (or an
   accepted alternative) as written, the FIRST stretch of Chinese characters whose toned syllables sound like it — the
   by-sound rule of `checkSpokenAnswer` (automatic pinyin + 一 / 不, tones compared, a neutral syllable of the word
   matching any tone, the note's own pinyin accepted) — becomes the word. Another tone is never restored (that may be
   his slip). The apps do it on the read card (web `StudyPage`, Lab `CardStage.TranscriptionLine`) and send the restored
   text; the worker does it again for every spoken surface (`restoreSpokenWords`, `services/transcript-slips.ts`: the
   target words, or a translate answer's one-word focus — idempotent, covers older apps): `pickInstantInput` /
   `instantFeedback`, the sentence check and the fix (`checkedSentenceInput`). Typed answers are never touched.
   "You said" shows the restored sentence, the word dotted-underlined (Lab: underlined) and "煸 — heard as 编" under the
   pinyin (`restoredHint`).
2. **Every grader is told it reads speech recognition.** Jev's `SPOKEN_RULE` (every spoken surface: read_sentence, oral,
   spoken translate / Sentence round, sentence_making when spoken) and the shared `SENTENCE_TRANSCRIPT_RULES` (Claude's
   sentence check, the Coach's spoken check, ✨ the fix, a pill's reason) now say: it is an automatic speech-recognition
   transcript; a character that sounds exactly like a more plausible one (same syllable AND tone) is a transcription
   error — judge the plausible reading, never mention, "correct" or penalise the swap, never list it as a change. The
   state / user turn carries the transcript's pinyin ("Its pinyin (with tones, from the app): Xiān nǐ xūyào biān fàn",
   `transcriptPinyinLine`) and the target word with its pinyin ("Target word: 煸 (biān)"); the task line already gives
   its meaning. The fix's system prompt adds: swapping a same-sounding character is NOT a fix.
3. **Jev's slip question** (spoken answers only, one more question in the same request, `slipQuestion` in
   `services/jev/rubric.ts`): "Given the context and the transcript with its pinyin, is it likely that the recogniser
   wrote a wrong character that sounds exactly the same as what the learner said?" P ≥ `SLIP_P` (0.6) softens the flags a
   same-sounding character alone raises — meaning no → partly, understandable ≤ 2 → 3, a serious error → minor
   (`withSlip`); how natural it is stays. Stored with the cached read (`slip`). Costs ~one more question's input tokens.
4. **Safety net** (`differsOnlyBySound`, shared/cards/answer.ts, tested): a SPOKEN sentence whose check's `corrected`
   differs from it only by same-sound characters is right — no issues, no "better way" (`soundOnlyIsRight`,
   services/sentence-making.ts); a fix that only swaps same-sound characters is refused and asked again with why
   (`SentenceFixRejected('sound')`), never shown.
5. **Pinyin never holds hanzi** (`pinyinWithoutHanzi`, shared/pinyin/noHanzi.ts; Lab `PinyinLine.withoutHanzi`,
   parity-tested): the fix's pinyin is the app's (`appPinyinFull` — a character pinyin-pro doesn't know takes
   CC-CEDICT's reading from `CHAR_DICT`, else is left out), never the model's when it holds a character; the worker's
   `appPinyin` / `speechPinyin` and the device lines (web `devicePinyinLine`, Lab `devicePinyinLine`) drop any character
   left in the line.
6. **Caches**: `INSTANT_FEEDBACK_VERSION` 3 (4 since Dec 2026: the translate context judges naturalness — "Sentence
   rows: instant read first" below), `SENTENCE_CHECK_VERSION` / `SENTENCE_FIX_VERSION` 4 (Lab `SentenceCheck`).

Tests: `shared/cards/restore-word.test.ts`, `worker/src/services/__tests__/transcript-slips.test.ts`,
`instant-feedback.test.ts`, `sentence-making.test.ts` ("transcription slips"), Lab `RestoreWordParityTest`, E2E
`read-card-sentence.spec.ts` (银航 → 银行). Screenshots `docs/pr-screenshots/transcription-tolerant-feedback/`.

### English → 汉字 cards: say a sentence (`read_sentence` / `translate`)

Jerome (Nov 2026): "On the English → 汉字 cards, show some of the example sentences in English and let me record THAT
instead … if it includes the word, it's okay. If it's unnatural, give me a pointer to why / what's better." Full rules in
docs/STUDY_SESSION.md "Say the answer" → "Or say a sentence" (`shared/study/productionSentence.ts`, Lab core
`ProductionSentence.kt`, parity-tested).

- The question offers ≤ 2 of the note's examples in English; a picked one is what the 🎤 records.
- A spoken answer holding the word in a sentence (`contains` + ≥ 2 more characters) is right: "✓ Used in a sentence".
- The instant read, practice only, with no Claude grade behind it (`allowFinal`): a picked example → `translate` (its
  English, its Chinese as the model answer, the word as the focus) + "The example: … ▶" to compare; his own sentence →
  `read_sentence` (the read card's request). Nothing when nothing is wrong / the small flag pill + the better version
  made automatically, as on the read card ("The better version, automatically" above).
- Web `components/study/ProductionSentences.tsx` (`InstantFeedbackLine reasonRequest`), Lab `ui/study/ProductionSentenceUi.kt`
  (`InstantSentenceLine request`). E2E `production-card-sentence.spec.ts`.

### Listening cards: 🎤 Say it — the word or a sentence (`read_sentence`, Dec 2026)

Jerome: "a button that allows me to record a sentence and then gives me like a natural-or-not, Jev-style rating without
actually finishing the card". On the listening card's ANSWER side (audio → 汉字, a word), before rating: a take holding
the word in a sentence gets "Or say a sentence"'s request with no example (`read_sentence`, the read card's request) and
the same instant line; the word said on its own gets the device's spoken check ("You said" + the pronunciation diff — no
Jev); a longer take without the word gets a quiet "Doesn't use 银行 yet", no read. Practice only — no review
event, no rating, re-record at will. The read is a ROUTER (clean / flagged / unsure → `study.sentence_practice.outcome`),
never a grade. Rules `shared/study/saySentence.ts` (Lab core `SaySentence.kt`); full description docs/STUDY_SESSION.md
"Say it in a sentence (the listening card)".

### Rollout: instant read while Claude checks (`translate`, `oral`, `sentence_making`)

Where Claude's check is the grade of record (it is scored: the lesson's right-first-time, the retry round, the
revision), Jev never replaces it. It fills the 1.5–3 s wait instead: `InstantWhileChecking` (web
`components/instantFeedback/InstantWhileChecking.tsx`, Lab `ui/study/InstantWhileChecking.kt`) shows the instant read
UNDER "Claude is checking…", and Claude's card replaces it when it lands:

- a flag at once — "≈ Could be more natural", "Hard to follow", "Something's off", "Doesn't quite make sense";
- otherwise "Mostly clear · checking…" — or nothing when the read found nothing wrong ("Quiet when clear");
- chips only. There is never a ✓, never a verdict and never a button (`instantView(…, { claudeChecking: true })`). A
  cached Claude check that lands first simply means the line is never seen.

Used on:
- a lesson's **translate / listen_translate** answer (`useLessonAnswerCheck` → surface `translate`, the request
  carrying the English, the model answer, the exercise type and the focus);
- **oral_expression / speak** (`SpeakingAnswer` → surface `oral`, with the task's useful words);
- **sentence_making**: the first check (`SentenceMakingExercise`) and every 🎤 Try again (`SentenceCheckPanel`
  retries), surface `sentence_making` (the target words and the task). Since Dec 2026 the first check shows an instant ✓
  on a fully clean read and an unsure read says its soft "might" — "Make a sentence: instant ✓ first" below.
- the **Sentence round**'s translate exercises (Hard mode; `SentencePractise` with `full`), surface `translate`.
  (A card's sentence rows used this until Dec 2026 — now "Sentence rows: instant read first" below.)

E2E `e2e/tests/instant-while-checking.spec.ts` (Claude's check held so the wait can be seen); Lab
`InstantFeedbackScreenshots` (`instant-07-while-claude-checks`, `whileCheckingIsChipsOnly`).

### Sentence rows: instant read first (Dec 2026)

Jerome, on a card's English-first row ("Today I'm treating everyone to a meal" → said 今天我请客): "we're not using Jev
on this check … it felt slow anyway … and looking for naturalness". The chips-while-checking line above stayed silent on
a quiet read, so all he saw was Claude's verdict ~2 s later. Now (full rules docs/STUDY_SESSION.md "Practise a sentence
aloud" → "Instant read first"; `sentenceRowStep` in shared/study/sentencePractise.ts, Lab `SentencePractise.rowStep`,
parity-tested):

- The take fires Jev (`translate`: the row's English, the sentence as the model answer, the card's word as the focus)
  and Claude's answer check AT ONCE — the check with `skip_if_quiet: true`: when the server's read of the same answer is
  quiet it replies `{ check: null, skipped: 'quiet', instant }` without calling Claude (`server.answer_check_skipped`).
- **Quiet read → final**: "✓ Natural" at once, the row right (the Good / Easy gate counts it), Claude's verdict ignored
  if it comes; "Explain more ›" asks Claude on demand. Practice, so a wrong ✓ is cheap (the `allowFinal` rule).
- **Otherwise** "≈ Could be better" (yellow) / "✗ Meaning off · Hard to follow" (red) + the rubric's flags as pills
  (`sentenceRowLine`; the issue-type questions are NOT asked on `translate` — tuned on sentences of his own with no model
  answer, "Something missing?" would fire on a shorter natural translation), until Claude's verdict replaces them.
- **The translate rubric judges naturalness** (v4): the context now asks whether the answer is what a native speaker
  would naturally say to mean the English, in that situation — not merely grammatical or word for word — and says that
  leaving unsaid what natural Chinese leaves unsaid is not a missing piece; the `natural` question reads "Would a native
  Chinese speaker say it this way to mean what the English says, in that situation?". Lesson translate answers get the
  same framing.
- Analytics `feedback.instant_shown { where: sentence_row }`. E2E `e2e/tests/sentence-row-instant.spec.ts`.

### Make a sentence: instant ✓ first (Dec 2026)

Jerome (Lab, a mini lesson in a homework pass; target words 对 + 有希望): the answer "took quite a while" to pop up —
"✓ Clear and natural use of 对…有希望", one line and Continue — "can we use Jev for these?". Rules:
`shared/instant-feedback/sentenceMaking.ts` (Lab core `SentenceInstant.kt`, parity-tested by
`parity/fixtures/sentence-instant.ts` → `SentenceInstantParityTest`); the late verdict in `shared/study/lessonRun.ts`
(docs/LESSONS.md "A verdict that lands late"). Web `SentenceMakingExercise` (`components/practice-exercises.tsx`) +
`StudyCustomLesson`; Lab `SentenceMakingView` (`ui/lessons/PracticeExercises.kt`) + `LessonPlayer`.

- **The instant ✓** (`sentenceInstantOk`): the read is `clean` (no flag, meaning yes, P(better) < 0.2) AND clean on
  every other question — understandable 4, natural 4 (86 % a later ✓ in Part 2; natural 3 only 51 %), errors none — AND
  Jev's per-word question says **correct for every target word** (the worst word; 1–6 words — Jev is asked about six).
  Then at once: **"✓ Looks natural"** (green), **Continue** enabled, and Claude's check running underneath, quietly
  ("Checking the details…" with a dot). An old cached read without the word question never gives it.
- **Claude lands first** → its card replaces the line, as before (`lesson.sentence_instant_verdict { when: on_screen }`).
- **He continues first** → the check goes to the player and its verdict is applied late (docs/LESSONS.md): agreed →
  recorded; needs work / wrong → the exercise joins the retry round exactly as a wrong answer would; the run already
  through → missed first time (the end waits up to 20 s for it). A late "wrong" is cheap: the retry round is where a
  wrong answer goes anyway. Why the target-word question is safe here although on its own it is only moderately
  reliable (Part 2's yes/no: AUC 0.66–0.70; Part 3's per-word flags: 7 / 7 not right): it is required ON TOP of a fully
  clean read, never instead of one, and Claude still grades.
- **Unchanged**: offline / handwritten (self-assessed — Jev needs a connection too), a flagged / unsure read (chips while
  Claude checks, then Claude's verdict), 🎤 Try again (`SentenceCheckPanel` is another component and practice only — it
  keeps its chips-while-checking line; the instant ✓ is for the first check). Spoken: the read carries the
  transcription-slip question as everywhere (a likely slip only softens flags — it never makes a read clean).
- **The self-check doesn't compete** (Jerome: "Is your sentence grammatical…?" + ✗ Not quite / ✓ Got it showed under
  "Claude is checking…"): online, while Claude checks, the self-check waits behind a quiet **"Don't wait — check it
  myself"** link (`SENTENCE_SKIP_WAIT`); the instant ✓ replaces it with Continue. Offline, handwritten or a failed check:
  the self-check as before.
- **Analytics** (enums only): `lesson.sentence_instant_shown { input, ms }`, `lesson.sentence_instant_verdict { claude:
  agreed | overturned | unchecked, when: on_screen | after_continue | after_finish, ms, input }` — the overturn rate is
  `overturned / (agreed + overturned)`; the attempt row keeps `answer.instant` for the tutor.

#### Why sentence_making reads were "unsure" — the soft line

Production (Dec 2026, his account): every sentence_making read came back `unsure`, `flags: 0`, `quiet: true` (~180 ms),
including one Claude then graded needs work, so the read was invisible (Jerome: he has "said a lot of wrong stuff" and
rarely sees a flag; flagged reads DO show — "Check the target word", "Could be more natural"). The routing is right — it
is the rubric's: a quiet unsure read is, by `isQuietInstant`, meaning yes ∧ understandable 4 ∧ errors none ∧ no flag ∧
NOT clean, i.e. **P(a teacher would suggest a better way) between 0.2 and 0.5** — above the clean gate, under the "Could
be more natural" flag (thresholds from Part 2, the same on every surface; the per-word question can only ADD a flag). The
sentence_making context is deliberately forgiving (any content that fits, transcript slips never count), and on HIS
sentences the Coach calls ~3 in 4 not right (Part 3) while Jev's hard flags fire on ~1 in 8. So:

- **The soft line** (`sentenceSoftLine`, sentence_making only, while Claude checks): a quiet read with P(better) ≥ 0.35
  (`SENTENCE_SOFT_BETTER_P`, the upper half of the band; `better` is the strongest single question, AUC 0.88) or natural
  3 (51 % a later ✓) says **"A teacher might phrase it differently · checking…"** — a neutral chip, a possibility in the
  question's own words, never ≈ / ✗, never kept, never told to Claude. The lower half next to the clean gate (0.2–0.35,
  natural 4) stays quiet: mostly a ✓ there, and a "might" would be noise.
- **Expected split** on his sentence_making answers (no new calibration — Part 3 measured flags on 72 of his answers, not
  the clean / unsure cut): flagged ~10–15 % (the per-word flags 7 / 72 + the broken-sentence flags 2 / 72); the instant
  ✓ rare (well under the ~18 % `no_flag` coverage of Part 2's translate answers — today none of his reads reached P(better)
  < 0.2); unsure the rest, the upper half of it now visible as the soft line. To measure it, `feedback.instant_shown`
  carries `better` (lt20 | 20_35 | 35_50 | ge50), `target` and `soft` — the split per band, then the agreement per band
  from `lesson.sentence_verdict`, before moving any threshold.

#### Spoken target words: by sound on the chips

Jerome said 住得 + 离; the recogniser wrote 我想住的里我爸爸妈妈很近… (住的 zhù de, 里 lǐ for 离 lí) and both word chips went
✗ red while Jev flagged "Check the target word". Now:

- **The chips** (`spokenWordUse`, shared/cards/answer.ts; Lab `AnswerKey.spokenWordUse`, parity-tested in
  `sentence-instant.ts`): in a SPOKEN sentence a stretch of characters whose syllables equal the word's — compared
  without tones (a tone heard through a sentence is the least reliable thing in it) — counts as the word: ✓ with
  "heard as 住的" under the chip. Typed sentences are never read by sound.
- **The graders** get the same tolerance: `SENTENCE_TRANSCRIPT_RULES` (Claude's check, the fix, the Coach's spoken check)
  — a target word written as same-syllable characters, even with another tone, where the word belongs is the
  recogniser's; Jev's per-word question counts such characters as the word. `SENTENCE_CHECK_VERSION` 5,
  `INSTANT_FEEDBACK_VERSION` 5 (cached reads / checks of the old wording are not reused). The automatic restore
  (`restoreTargetWord`) still only swaps a same-TONE match: a whole-sentence rewrite on a toneless match could replace a
  word he really said.

#### Why the check is slow, and what changed

- **Where the wait goes**: `POST /api/lessons/sentence-feedback` first waited for the server's own Jev read (~0.1–0.2 s,
  but up to ~4 s on its 1.5 s timeout + one retry), then ONE Sonnet call (`judgeSentence`: forced tool, thinking off,
  `max_tokens` 900, `attempts` 2 — the second on Haiku) writing grade + headline + issues + a 1–3 sentence critique + the
  correction with English + the pill review: ~200–350 output tokens. Production: `lesson.sentence_verdict` 4.8 s and
  5.2 s on his last two; Part 3 "After": p50 4.53 s / p90 6.55 s. The translate answer check (Haiku, a one-line answer)
  lands in ~2 s.
- **Not changed: the model.** The lesson's old small-model check agreed with the Coach on only 66.7 % of his sentences
  (Part 3); the one checker (the Coach's model) reached 89.6 %. Moving the grade of record back to the small model would
  bring back Jerome's "the Coach says it's fine but this says it isn't". Worth re-measuring the small model on the
  CURRENT rubric (`jev-experiment.yml` mode `sentence`) before any switch.
- **Changed**: the server's Jev read is capped at 1 s before Claude is asked (`SENTENCE_CHECK_JEV_BUDGET_MS`; past it
  Claude checks without the pills — the app still shows its own read): saves up to ~3 s in the tail. The system + tool
  are a prompt-cache prefix (`cacheSystem`, the same for every check). The lesson's output is leaner (critique ≤ 2
  sentences, an issue ≤ 12 words, no English on a right sentence's correction): roughly 20–30 % fewer output tokens,
  ~0.5–1 s. Expected: p50 ~3.5–4 s for Claude's card (was ~4.5–5 s), and for a fully clean read the wait is gone —
  Continue is there at ~0.2 s. `server.sentence_check { cached, ms, jev_ms, check_ms, jev }` measures it from now on.
- An identical sentence + words + task was already cached for everyone (`lesson_answer_checks`).

E2E `e2e/tests/sentence-making-instant.spec.ts` (Claude's check held: the instant ✓ + Continue, Claude's card landing,
the late overturn → the retry round, the end waiting → missed first time, the soft line + "Don't wait"); Lab
`SentenceInstantScreenshots`. Screenshots `docs/pr-screenshots/sentence-making-instant/`.

### Pills Claude sees (Nov 2026)

Jerome: the pills vanished once Claude's card landed, and Claude's grade sometimes said the opposite of a pill. Now the
pills stay, Claude reads them, and either can correct the other — by one documented rule. Rules in
`shared/instant-feedback/pills.ts` (Lab `core/…/InstantPills.kt`, parity-tested in `parity/fixtures/instant-feedback.ts`).

- **Claude is told the pills.** Every check on an instant surface — the lesson answer check (translate /
  listen_translate), the speaking check (oral / speak), the sentence_making check (the one checker, docs/STUDY_SESSION.md
  "Sentence making: an honest verdict"), the ✨ fix and the Coach thread seeded from a lesson — gets the read in its user
  turn (`pillsPromptBlock`): "An instant check flagged: <labels> — <what each means>. Say for each whether you agree." The
  tool gains `pills: { review: [{ id, agree, note }] }` (`PILLS_TOOL_PROPERTY`, `normalizePillReview`). The answer
  check's cache key carries the pills it was told (`pillCacheTag`), and the review is stored with the check.
  The apps ask for it with `instant: true` on `/api/lessons/answer-check` (the sentence check always runs it); the reply
  carries `instant` (the read Claude saw) + `pills` (its review), so the app shows the same read Claude judged.
- **The rule (`reconcileWithPills`).** The grade of record is Claude's, with ONE veto:
  - a ✓ under a **strong** flag (Doesn't quite make sense · A target word is missing · Hard to follow · Something's
    off — the experiment's ≥ 97 % "not right" ends) Claude **agreed** with — or never reviewed — becomes ≈ (needs_work /
    almost; suggested Missed it), the headline Claude's note on that flag (else "<label> — worth a second look");
  - a strong flag Claude **disagreed** with: Claude's ✓ stands; the pill is struck "Checked again: fine"
    (`checked_again`, recorded);
  - **soft** flags (Could be more natural · Check the target word) never change the grade — Claude's disagreement just
    strikes the pill ("Claude: <note>"), its agreement marks it.
  A not-right grade is never raised by a pill. Server: `sentenceCheckRecord` / `reconcileAnswerCheck`; analytics
  `server.pill_review { surface, agreed, disagreed, vetoed, checked_again, unreviewed, cached }`.
- **The kept row** (`pillRow(result, { review, checkedAgain })` → states plain / agreed / cleared / checked_again /
  flagged): under Claude's card, compact, a pill per flag (or "Clear" with Claude's word), each tappable. Web
  `InstantPillRow` in `components/instantFeedback/InstantWhileChecking.tsx` (`done` + `claude` props); Lab
  `InstantPillRow` in `ui/study/InstantWhileChecking.kt`. On every surface that shows the instant read (translate /
  listen_translate, oral / speak, sentence_making first check and Try again, the sentence rows' English-first 🎤).
- **Tap a pill → why** (1–2 lines about HIS answer): `POST /api/instant-feedback/explain { …the instant request, pill,
  review? }` → `{ reason, cached, ms }` (`services/pill-reason.ts`: the small model through `structuredCall`, thinking off,
  the larger as the last attempt, told Claude's word on the pill; cached for everyone per (surface, context, answer, pill,
  agreement), version 1; E2E_TEST_MODE → `fakePillReason` FIRST). Cost guard group **`ai`**. 400 `problems`, 503
  retryable (the apps retry once), 502. Offline → "Needs a connection"; a server failure → "Claude couldn't explain
  this one". Shown inline under the row; a second tap closes it.
- **Costs**: the review rides on the existing check (~60 more output tokens); a pill reason ≈ $0.0005 on the small model,
  only on a tap, cached.
- **Analytics** (Kotlin mirror `AnalyticsEvents.kt`): `feedback.pill_tap { surface, pill, state, where }`,
  `feedback.pill_reason { surface, pill, result: shown | offline | failed, cached, ms, where }`, `server.pill_review`,
  `server.pill_reason { surface, pill, cached, ms, claude }`.
- E2E `e2e/tests/lesson-sentence-verdict.spec.ts` (garbled vetoed, a pill reason, Claude striking a pill); Lab
  `SentenceGradingScreenshots`. Screenshots `docs/pr-screenshots/sentence-grading/`.

## 💬 Conversation helper: "is he searching for a word?" (Dec 2026) — UNVALIDATED

Not a graded answer and not a surface of the five-question rubric: ONE choice question (`searchingQuestion` in
`worker/src/services/jev/rubric.ts`, context `SEARCHING_CONTEXT`) about the learner's last ≤ 6 transcript lines during a
live conversation — "In their last lines, is the learner searching for a word they don't know in Chinese?" yes / partly /
no — asked through `askJev` only (`POST /api/conversation-help/searching`, cost guard `ai`, E2E `fakeSearching`).

- **A router, never a verdict**: only a strong yes (P(yes) ≥ 0.6) leads to the one small word-search call; partly waits
  for a second partly / yes within 30 s; no does nothing. Nothing is ever shown from Jev alone — the word comes from the
  dictionary or the model (`shared/conversation/searching.ts` `routeSearching`, docs/CONVERSATION_HELPER.md "Finding the
  word").
- **Unvalidated**: unlike the rubric above, this question has had NO experiment against labelled transcripts. Its
  yes-rate, how often a yes leads to a word, and how often he keeps that word are unknown. Cheap limits keep a bad
  question harmless: ≥ 20 s between routed searches, ≤ 8 an hour, ≤ 360 checks an hour, a higher confidence bar for the
  word search it routes into (0.7 vs 0.5).
- **Measured**: `conversation.word_search { trigger: ask | jev, jev: yes | partly | no | failed | none, routed, found,
  source, outcome, ms }` per check, `conversation.word_action { …, reason }` (did he add / delete a `searching` word) and
  `conversation.end { …, searching }` (Jev-routed words still on the list). Enums and counts only — never a line.
- Cost: ≈ $0.0001 a check, ≈ $0.02–0.04 an hour of conversation.

## Audit: every graded answer in the app (Nov 2026)

"Device" = a deterministic rule on the phone (instant, offline). "Claude" = a model call (latency p50 from the experiment
/ the code's budgets). The last column says what Jev does there and why.

| Surface | Web / Lab | How it's graded today | Latency | Jev? |
|---|---|---|---|---|
| Read card (中文 → meaning), the 🎤 take — word only | StudyPage `YouSaid` / CardStage `YouSaidBox` | Device: `compareTranscription` (by sound, punctuation ignored, one swallowed 是/的/了 forgiven, tones off = ≈) | instant | No — deterministic and right. |
| Read card, **the word used in a sentence** | same | Device: contains the word → match (was "≈ Contains the answer") | instant | **Yes (PR 1)**: `read_sentence` instant read, ✓ Natural may stand (practice, a wrong ✓ is cheap), flags → the better version made automatically (Dec 2026). |
| Read card, take the device can't accept (✗) | same | Claude read-aloud check (`/api/lessons/answer-check`, `read_aloud`) | ~1.8 s | No — the question is "did he READ these characters" (a same-meaning word = ≈); the rubric judges a sentence of his own, not a reading. |
| Typing cards: "Say the answer" (🎤), Say it again, 🎤 Say it practice | `useSpokenAnswer` / StudyViewModel | Device: `checkSpokenAnswer` (homophones by sound, contains, tones off) | instant | No for the word itself — deterministic, exact. |
| English → 汉字 card, **the word said in a sentence** (an English example picked, or his own) | same | Device: contains the word → right ("✓ Used in a sentence") | instant | **Yes**: `translate` (a picked example) / `read_sentence` (his own) instant read, ✓ Natural may stand, flags → the better version made automatically (the grey line, tap for its why). |
| Listening card (audio → 汉字) answer side, **🎤 Say it — the word or a sentence** (practice, Dec 2026) | `SaySentence` / `SaySentenceUi` | Device: `saySentenceTake` (word / sentence / no word, by hanzi or sound; the word alone → `checkSpokenAnswer`'s verdict + diff) — never a rating | instant | **Yes, for a sentence**: `read_sentence` instant read as a router (clean / flagged / unsure); flags → the better version made automatically (the grey line, tap for its why), as on the read card; an example said = clean, no read. No for the word alone (deterministic). |
| Typing card sentence answer the device doesn't accept (Hard mode's question) | `useSentenceQuestionCheck` / Lab | Claude answer check (translate) | ~1.8 s | Not yet — it would fit (`translate`, chips while checking), but Hard mode's question card is a gate with its own "Checking…" layout; left for a follow-up rather than squeezing chips into it. |
| Homework pass word | StudyPage `pass` / StudyRoute pass | Same as the study card (device, read-take check) | as above | Inherits the read card's sentence read (PR 1). |
| Sentence round (between question and answer) | `SentenceRound`, `SentenceListenExercise` / Lab | Device first; translate / listen answers the device doesn't accept → Claude answer check | ~1.8 s | Not yet — the round's exercises have a compact one-line result; candidate for the chips-while-checking line. |
| Sentence rows 🎤 (read / translate a card sentence) | `SentencePractise` / `SentencePractiseUi` | Read: device. Translate: device, else Jev + Claude at once | instant / ~0.1–0.5 s (quiet) / ~1.8 s | **Yes — instant read first (Dec 2026)**: a quiet read is final (✓ Natural, counts for the gate, Claude skipped server-side / ignored); otherwise the instant line until Claude's verdict replaces it ("Sentence rows: instant read first"). |
| Lesson **translate / listen_translate** | `useLessonAnswerCheck` / `AnswerCheckView` | Device exact match; else Claude answer check — scored | ~1.8 s (p90 2.6 s) | **Yes (PR 2)**: chips while Claude checks; Claude stays the grade. |
| Lesson **oral_expression / speak** | `SpeakingAnswer` / Lab | Claude speaking check at Done (parts covered, cleaner version, tips); offline → on upload | 2–4 s | **Yes (PR 2)**: chips while Claude checks (`oral`). |
| Lesson **sentence_making** (first check + 🎤 Try again) | `SentenceMakingExercise`, `SentenceCheckPanel` / `PracticeExercises`, `SentenceCheckViews` | Claude grade right / needs_work / wrong — scored (first check) | ~4.5–5 s (Sonnet; ~3.5–4 s after Dec 2026) | **Yes — instant ✓ first (Dec 2026)**: a read clean on every question with every target word correct shows "✓ Looks natural" + Continue at once; Claude still grades, late (an overturn → the retry round / missed first time). Otherwise chips while Claude checks, an unsure read's soft "might". Try again (practice): chips while checking. "Make a sentence: instant ✓ first". |
| ✨ Show a fixed version · 🎤 Say the corrected version · Say the example | `SayItAgain` / `SayItAgainRow` | Device: `practiseSentence` against the fix | instant | No — deterministic against a known sentence. |
| Lesson scramble, choice, match, judge, gap_choice, dictation, write_typed / handwriting | lesson-exercises / practice-exercises | Device (order, option, `diffHanzi`, stroke matcher); scramble alternatives → Claude | instant | No — closed answers; nothing for a rubric to add. |
| Coach 🎤 Practise saying it, word recap Say it, clips speak scenes | `PractiseSentence` / `PractiseSentenceRow` | Device `practiseSentence` | instant | No — a known target sentence. |
| Coach ✏️ Check my sentence | Claude thread | Claude (correction + critique) | 2–5 s | **Yes (Nov 2026)**: `coach_check` instant read in the pending card while Claude checks (flags / "✓ Looks natural · Claude is checking…"), replaced by Claude's card. Jerome asked for it. |
| Coach ⚡ Quick check (beta) | `/coach/quick` | Jev only (+ Claude's 💡 hints / Explain on demand) | ~0.1–0.5 s | **Yes**: the experimental mode — the read IS the result (practice), with issue pills. |
| Chat auto-check (✎ on my bubble) | `services/chat/auto-check.ts` | Claude in the background after a send | async | No — nobody waits for it. |
| Ask Claude: the question's auto-check | `ask-claude.ts` | Claude, in the background | async | No — nobody waits. |
| Reader 🎤 Read it aloud | `ReadAloud` / `ReadAloudViews` | Device per sentence | instant | No — a reading, deterministic. |
| Video call 🎯 structures to use | `/api/calls/:id/goals/check` | Claude (`STRUCTURE_CHECK_MODEL`): is the STRUCTURE really used | ~1–2 s | Not now — the rubric answers "natural / errors / better", not "is 把 used as a 把-sentence"; a structure question for Jev would need its own experiment against the stored checks. |
| Video call **in-call games: what the student said in a round** (Dec 2026) | `useGameEnglishCheck` + `ActivityTile` `gm-verdict` / `GameEnglishCheck` + `RoundVerdict` | Nothing at the time; Claude after the call (`game_feedback` job: natural? a more natural way, a hint; English → Chinese) on the lesson page | ~0.1–0.5 s (the chip) / minutes (the details) | **Yes — router only**: `coach_check` read of his live-transcript speech at each round's end; `clean` (and no English) → ✓ "Good — move on" (a wrong ✓ is cheap in a game); flagged / unsure / no read → ● "Feedback after the call" and the round goes to Claude. Never a grade, never a star (docs/VIDEO_CALLS.md "Game feedback"). |
| 🤝 **In-person games: what the host's one phone heard in a round** (Dec 2026) | `useGameEnglishCheck` (`inPersonGameId`) + `ActivityTile` `gm-verdict` / `GameEnglishCheck` (`inPersonGameId`) + `RoundVerdict` | Nothing at the time; Claude after the game (`game_feedback` job, `inPerson`: the prompt says one phone heard both people, the room and noise — judge only what the learner most likely said) in the game's 🕘 History | ~0.1–0.5 s (the chip) / minutes (the details) | **Yes — router only**, as in a call: `coach_check` read at each round's end (`POST /api/in-person/:id/game-feedback`, cost guard `ai`, the host only); `clean` and no English → ✓, else ● "tips after the game, in its 🕘 History". The transcript may hold the other player and the room, so the ✓ is even more a "probably fine" — never a grade, never a star (docs/IN_PERSON_GAMES.md "🇨🇳 Chinese only & 🎲 game feedback in person"). |
| Picture hunt, phone practice, quests | — | Device matching / engine rules | instant | No. |

**Costs per use**: an instant read ≈ $0.0001 (≈ 2,000–2,600 Jev input tokens), cached for everyone by surface + context +
answer; it adds nothing to the Claude checks it accompanies (they run as before). The automatic better version ≈ $0.001–0.002 (Haiku,
≈ 800 tokens in + ≈ 150 out; ≈ $0.0015), only on a flagged / Mostly clear read and cached for everyone — a sentence never costs twice
("The better version, automatically").
