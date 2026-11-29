# Jev experiment: can a one-pass model give an instant ✓ / ≈ / ✗?

*November 2026. The experiment only: nothing in the app changed.*

## Question

The app's AI answer checks are Claude (Haiku through `structuredCall`). One is `POST /api/lessons/answer-check` for translate / listen_translate answers. The other is `POST /api/lessons/sentence-feedback` for sentence_making. Each takes about 1.5–3 s. Could a one-pass decision model show an **instant verdict**, with Claude's explanation following? The candidate is TypeSafe's **Jev**: you send text plus a typed Choice question, and it returns the choice, a confidence and a probability per option.

## Method

- **Data**: production D1, SELECT only. The source is `custom_lesson_attempts.data`, one exercise at a time, joined to its exercise in the stored `spec`. Every translate / listen_translate answer that carries Claude's stored check counts, including the earlier 🔁 tries. So does every sentence_making answer that carries Claude's stored feedback.
  - Exact matches are left out. The device checks those itself, with no Claude call.
  - Duplicates are left out too.
  - That leaves 242 examples, which is all there were: 170 translate and 72 sentence_making. There were no listen_translate answers with a check, and 95% of the answers were spoken.
- **Reference**: the verdict Claude stored at the time, mapped to three labels.
  - Answer checks: correct + acceptable → **right**, almost → **close**, wrong → **wrong**.
  - Sentence grades: right / needs_work / wrong map directly to right / close / wrong.
  - Reference split: 108 right · 100 close · 34 wrong.
- **Providers**: all asked the same examples, with the same context the production check gets. The production user turns and system prompts are bundled from the worker, so the experiment can't drift from the app.
  - **jev**: Jev 1.14 (`jev-latest`). One Choice question with options right / close / wrong and condensed definitions. The state is the production user turn.
  - **jev_prod**: Jev with the production system prompt as its instructions and the production labels as options (correct / acceptable / almost / wrong). The answer is mapped to three labels.
  - **haiku_word**: Haiku with the production prompt and user turn, forced to a one-word verdict tool (max_tokens 64, thinking off).
  - **claude_again**: the production check code itself, re-run now. Its agreement with the stored verdict is the **ceiling**, because it shows how often Claude agrees with itself. Its latency is what a learner waits today, minus the hop to the worker.
  - **gemini_word** (Gemini Flash, one-word enum) was planned but could not run: the `GEMINI_API_KEY` secret answered **HTTP 402** (see the note at the end).
- **Timing**: wall clock from the GitHub Actions runner, at most 4 calls in flight. The runner's location adds the same network distance to every provider.
- **Privacy**: the repo and its logs are public. Only aggregates were printed, and no learner text left the runner.
- **Code**: `scripts/experiments/jev/` (`lib.mjs` is unit-tested) and `.github/workflows/jev-experiment.yml`, which is `workflow_dispatch` only. Re-run it from the Actions tab.

## Results

Run 2: [actions run 46201234068](https://github.com/jerome3o/claude-for-language/actions/runs/46201234068), 242 examples.

| Provider | exact 3-way agreement | right vs not | Cohen's κ | latency p50 | p90 | max | cost of the run |
|---|---|---|---|---|---|---|---|
| **jev** | 68.6% | 77.3% | 0.47 | **51 ms** | **68 ms** | 197 ms | $0.008 (189k input tokens) |
| **jev_prod** | 69.4% | 79.3% | 0.49 | **53 ms** | **66 ms** | 172 ms | $0.016 (386k input tokens) |
| haiku_word | 76.3% | 85.3% | 0.61 | 506 ms | 539 ms | 858 ms | ~$0.52 |
| claude_again (ceiling) | 78.5% | 85.1% | 0.65 | 1,794 ms | 2,626 ms | 4,756 ms | ~$0.87 |

haiku_word answered 232 of the 242. The other 10 hit 429s, because the Anthropic key was shared with claude_again in the same run.

Run 1 ([46199987067](https://github.com/jerome3o/claude-for-language/actions/runs/46199987067), 226 examples) gave almost the same numbers:

| Provider | exact 3-way | right vs not | κ | p50 |
|---|---|---|---|---|
| jev | 67.7% | 77.0% | 0.46 | 88 ms |
| jev_prod | 67.7% | 77.0% | 0.46 | 90 ms |
| claude_again | 75.7% | 84.1% | 0.60 | 1,867 ms |

The one-word Haiku baseline was broken in run 1: max_tokens 20 is too small for a forced tool call. It was fixed in #806.

**Jev cost**: $0.047 for both runs together (Jev 1.14 is $0.042 per million input tokens; output is free). That is about $0.00003 per check. For comparison, the one-word Haiku check costs about $0.002 and the full production check about $0.0035.

### Where Jev disagrees with Claude

The confusion matrix for `jev`, run 2 (rows are Claude's stored verdict, columns are Jev's):

| | right | close | wrong |
|---|---|---|---|
| **right** | 96 | 10 | 2 |
| **close** | **38** | 56 | 6 |
| **wrong** | 5 | 15 | 14 |

- **Jev is lenient.** Of the 100 answers Claude called *almost / needs work*, Jev called 38 *right* (29 for `jev_prod`). That is the boundary the learner cares about: a slip a teacher would correct.
  - As a result, Jev's "right" is only about 69–72% precise. The one-word Haiku check is 80% precise there, and Claude re-run against itself is 83%.
- **Jev seldom says wrong.** Recall on *wrong* is 38–41%; most of those answers become *close*. Haiku one-word reaches 73%.
- **Jev almost never contradicts a right answer.** Only 2 of 108 right answers were called wrong, and 10–12 were called close.
- Translate and sentence_making are similar. `jev_prod`, which gets the production prompt, does a little better on sentence_making: 72% vs 71% exact, and 79% vs 74% right-vs-not.

### Jev's confidence is informative

Calibration of `jev`, run 2:

| confidence | n | agreement with Claude |
|---|---|---|
| < 0.5 | 94 | 53% |
| 0.5–0.7 | 54 | 70% |
| 0.7–0.9 | 62 | 81% |
| ≥ 0.9 | 32 | 88% |

Suppose the instant ✓ were shown **only when Jev says right with high confidence**:

| policy | ✓ shown (of 242) | ✓ that Claude also called right |
|---|---|---|
| jev, confidence ≥ 0.7 | 78 (32%) | 84.6% |
| jev, confidence ≥ 0.8 | 60 (25%) | 86.7% |
| jev_prod, confidence ≥ 0.7 | 51 (21%) | 92.2% |
| jev_prod, confidence ≥ 0.8 | 39 (16%) | 89.7% |

## What it means for the app

- **Speed is real.** Jev answers in about 50–90 ms. That is roughly 10× faster than a one-word Haiku call (~0.5 s) and 35× faster than today's check (~1.8 s p50, ~2.6 s p90). The cost is negligible.
- **A plain 3-way instant verdict from Jev is not good enough.** It disagrees with Claude on about 1 answer in 3. Even counting only right vs not, it disagrees on about 1 in 5.
  - Its typical miss is a green ✓ that Claude then turns into "≈ Nearly". The learner would see the verdict flip, and the flip happens on exactly the slips the check exists to catch.
- **A guarded instant ✓ could work.** Show ✓ at once only when Jev says *right* with confidence ≥ 0.7–0.8; otherwise show "Claude is checking…".
  - That would cover a fifth to a third of answers, and about 85–92% of those ✓s would match Claude.
  - So roughly 1 in 8–12 instant ✓s would still be overturned. Whether that is acceptable is a product call. A ✓ that later softens to ≈ is gentler than the reverse.
  - Jev would never give the instant ≈ / ✗; those would wait for Claude.
- **The stronger fast option is Haiku with a one-word answer.** It reaches 76% exact and 85% right-vs-not, essentially the ceiling of Claude agreeing with itself, in about 0.5 s. That cuts the wait to about a quarter without changing the judge.
  - The full check (headline, correction, tips) would follow as today. Note that it can disagree with the one-word verdict as often as Claude disagrees with itself.
- **Jev might close the gap with a prompt built for it.** Options: give the *close* option concrete descriptions of the slips (a wrong particle, 不 vs 别, a missing measure word), or add a companion yes/no ("Is there anything a teacher would correct?"). Jev's input is so cheap that several questions per request cost nothing.
  - The workflow re-runs in about 5 minutes for under $0.05 of Jev credit, so a variant is easy to try.

## Caveats

- **The reference is Claude itself**, not a human. Claude re-running the same check agrees with its stored verdict only 76–79% of the time (3-way), so the labels are noisy. Part of that noise is real: the stored checks were made with earlier versions of the answer-check prompt (`ANSWER_CHECK_VERSION`), while the re-run used the current one.
  - Jev's numbers are best read against that ceiling: about 9–10 points below it on 3-way agreement, and 6–8 points below it on right vs not.
- **The sample is small** (242) and comes from very few learners, so a percentage point here is about 2–3 answers.
- **The mix is narrow.** 95% of the answers were spoken (speech-recognition transcripts), there were no listen_translate answers, and there were only 2 sentence_making answers graded *wrong*.
- **Latency was measured from a GitHub-hosted runner**, not from the Cloudflare worker or a phone. The worker hop and the phone's own network come on top for every provider.
- Jev's answers are not perfectly deterministic. The two runs differed slightly, as did the samples, since run 2 had 16 newer answers.

## Note: the Gemini key

The `gemini_word` baseline stopped on its first call with **HTTP 402 Payment Required** from the Gemini API, using the `GEMINI_API_KEY` Actions secret. `deploy.yml` pushes that same secret to the worker, so the app's Gemini features may be failing in production for the same reason. Those features are picture hunts, illustrations and the call transcription fallback. Worth checking the Google AI Studio billing / prepaid balance.

**Update (29 Nov 2026): fixed.** After the account was topped up, the Part 2 run ([46257422077](https://github.com/jerome3o/claude-for-language/actions/runs/46257422077)) got these statuses from the Gemini requests:

- **HTTP 200 × 251**: `gemini-3.6-flash` answered 251 of the 252 answers.
- **HTTP 400 × 2**: one was the first request, refused for asking for logprobs (it was retried without them); the other was one answer.

The `gemini_word` result: **66.9%** exact, **76.9%** right-vs-not, κ 0.45, p50 652 ms. That is about the level of the single Jev question, at 10× its latency.

# Part 2: a rubric of narrow questions

*PRs #808 and #809. Runs [46257422077](https://github.com/jerome3o/claude-for-language/actions/runs/46257422077) (every provider) and [46258650277](https://github.com/jerome3o/claude-for-language/actions/runs/46258650277) (Jev only). The experiment only: nothing in the app changed.*

## The idea

Jerome's idea was to stop asking Jev one 3-way question and ask several narrow ones at once. Is it understandable? Is it natural? Is there a better way to say it? Each gives a gradation instantly, and Claude is called for the improvement whenever any of them flags something. Jev is cheap and fast enough to ask a lot.

## Method

The data, reference labels and privacy rules are the same as in Part 1. There were 252 answers this time: 180 translate and 72 sentence_making, 95% of them spoken. Claude's verdicts split 111 right · 107 close · 34 wrong.

Every question gets the same context: the exercise, the "model answer is only one way to say it" rule and the spoken-transcript caveats (punctuation, fillers, homophones and little words are the recogniser's). The state is the production user turn. The questions are defined in `scripts/experiments/jev/rubric.mjs`:

| id | Jev type | question | answers |
|---|---|---|---|
| meaning | Choice | translate: does it say what the English asks? sentence_making: does it make sense and fit the task? | yes · partly · no |
| understandable | Score, 4 levels | Would a native speaker understand it? | 1 couldn't / something else · 2 only with effort, serious problems · 3 clear despite small slips · 4 fully clear |
| natural | Score, 4 levels | Would a native speaker say it this way? | 1 never · 2 clearly a learner's phrasing · 3 acceptable, a little stiff · 4 exactly what a native would say |
| errors | Score, 3 levels | Any grammar / word-choice error? | serious · minor (particle, measure word, 不/没, small word order) · none |
| better | Noul | Would a teacher suggest a better way to say it? | P(yes) |
| words | Noul, sentence_making only | Is every target word used, and used correctly? | P(yes) |

A Score's level is its score rounded to the nearest level.

**Rules and gates were declared in code before the first run, and nothing was tuned on the results.**

Rules (the verdict derived from the answers):
- **all**:
  - right = meaning yes ∧ errors none ∧ natural ≥ 3 (∧ words yes)
  - wrong = meaning no ∨ errors serious ∨ understandable ≤ 2 (∨ words no)
  - else close
- **strict**: `all`, and right also needs P(better) < 0.5.
- **core**: meaning and errors only (+ words).
- **prob**:
  - right when P(meaning yes) × P(errors none) × (1 − P(better)) ≥ 0.5
  - wrong when a "no" or "serious" is more likely than not, or understandable < 1.5
  - else close

"Skip Claude" gates (show a final ✓ without calling Claude):
- **clean**: `all` says right ∧ P(better) < 0.3 ∧ confidence ≥ 0.7 on meaning and errors.
- **very_clean**: P(meaning yes) ≥ 0.9 ∧ P(errors none) ≥ 0.9 ∧ natural 4 ∧ understandable 4 ∧ P(better) < 0.2.
- **no_flag**: meaning yes ∧ P(better) < 0.2.

The **exploratory** analyses (labelled as such) are a 5-fold cross-validated logistic combination of the answers and gates on its P(right). Each answer is scored by models that never saw it, so these numbers are held-out, not tuned-on-all.

Sources:
- **jev_rubric**: every question its own request, all sent at once. Latency is the wall clock of the whole set, i.e. the slowest request.
- **jev_rubric_one**: all the questions in one request. TypeSafe evaluates them in parallel and in isolation.
- **haiku_rubric**: the same definitions as Haiku's system prompt, one forced `rubric` tool call, thinking off, max_tokens 200. This is the "one call, all the metadata" baseline.
- **Baselines**: the single Jev question (`jev`) and Haiku one-word (`haiku_word`) from Part 1, run again on the same answers.

## Results

Run 46257422077, all 252 answers. Latency is the runner's wall clock. Jev's cost is input tokens at $0.042/M; Haiku's is $1 / $5 per M.

| Source · rule | exact 3-way | right vs not | κ | ✓ precision | ✗ recall | p50 | p90 | cost / answer |
|---|---|---|---|---|---|---|---|---|
| jev (single question) | 68.7% | 76.6% | 0.47 | 68.3% | 44.1% | 62 ms | 77 ms | $0.00003 |
| haiku_word | **72.2%** | **83.3%** | **0.55** | 76.3% | 70.6% | 560 ms | 595 ms | $0.0022 |
| gemini_word | 66.9% | 76.9% | 0.45 | 68.3% | 50.0% | 652 ms | 863 ms | – |
| jev_rubric · all | 67.1% | 79.8% | 0.47 | 77.8% | 61.8% | 75 ms | 98 ms | $0.00018 |
| jev_rubric · strict | 67.1% | 79.8% | 0.47 | 80.6% | 61.8% | 75 ms | 98 ms | $0.00018 |
| jev_rubric · core | 67.9% | 79.8% | 0.48 | 77.8% | 61.8% | 75 ms | 98 ms | $0.00018 |
| jev_rubric · prob | 60.7% | 74.2% | 0.38 | **85.9%** | 70.6% | 75 ms | 98 ms | $0.00018 |
| jev_rubric · CV logistic (exploratory) | 71.0% | 80.2% | 0.50 | 76.5% | 32.4% | 75 ms | 98 ms | $0.00018 |
| jev_rubric_one · all | 65.9% | 79.0% | 0.45 | 76.9% | 61.8% | 67 ms | 76 ms | $0.00011 |
| jev_rubric_one · strict | 65.9% | 79.0% | 0.45 | 79.6% | 61.8% | 67 ms | 76 ms | $0.00011 |
| haiku_rubric · all | 66.7% | 81.0% | 0.48 | 79.4% | 82.4% | 1,120 ms | 1,223 ms | $0.0024 |

Run 46258650277 (Jev only, same 252 answers) gave the same picture:

| Source · rule | exact | right vs not | κ | p50 | p90 |
|---|---|---|---|---|---|
| jev | 66.7% | 76.2% | 0.44 | 81 ms | 105 ms |
| jev_rubric · strict | 67.9% | **81.0%** | 0.49 | 101 ms | 133 ms |
| jev_rubric_one · strict | 67.5% | 80.6% | 0.48 | 86 ms | 111 ms |
| jev_rubric · CV logistic (exploratory) | 69.8% | 79.0% | 0.48 | 101 ms | 133 ms |
| jev_rubric · CV logistic, rubric + the single question (exploratory) | 69.0% | 78.2% | 0.47 | 101 ms | 133 ms |

The ceiling from Part 1 is Claude re-running its own check: 78.5% exact, 85.1% right vs not.

### What the rubric changes

- **The 3-way verdict does not improve.** Exact agreement stays at 66–68%, even with a cross-validated combination (70–71%).
- **Right vs not improves a little**, from 76–77% to 80–81%. That is close to Haiku one-word (83%) at a sixth of the latency and a twelfth to a twentieth of the cost.
- **The error moves from too lenient to a bit too strict.** Here is the confusion for `jev_rubric · all` in run 2, with Part 1's single question in brackets:

  | | right | close | wrong |
  |---|---|---|---|
  | **right** | 83 (97) | 25 (10) | 3 (4) |
  | **close** | 21 (43) | 63 (57) | 23 (7) |
  | **wrong** | 2 (3) | 10 (17) | 22 (14) |

  - Slips called right drop from 43 to 21.
  - "Wrong" is caught 62–65% of the time instead of 41–44%.
  - On the other side, 23 slips are now called wrong, and 25 right answers are called close.
- **One request per question vs one batched request**: the two modes gave the same discrete answer 95–98% of the time per question, and the same `all` verdict 94.8% of the time.
  - Batching is a bit faster (p50 67–86 ms vs 75–101 ms; p90 76–111 vs 98–133).
  - It is also cheaper, because the state is sent once ($0.00011 vs $0.00018 an answer).
- **Haiku answering the whole rubric in one call** is no better than Haiku answering one word: 81% vs 83% right vs not. It takes twice as long (1.1 s). Its "skip" gates are worse too: 79% precision at 42% coverage.

### Which questions carry the signal

Each question on its own (jev_rubric, run 1; run 2 within ±0.02). The AUC measures how well the question's value ranks Claude's "right" above the rest:

| question | AUC | the strong cells (n, % Claude-right) |
|---|---|---|
| **better** | **0.88** | no: 113, 76% right · yes: 139, 18% right |
| **understandable** | **0.88** | 4: 130, 74% · 3: 91, 15% · ≤ 2: 31, 3% |
| **errors** | **0.87** | none: 110, 77% · minor: 105, 24% · serious: 37, 3% |
| **natural** | **0.87** | 4: 51, 86% · 3: 117, 51% · 2: 78, 9% · 1: 6, 0% |
| meaning | 0.83 | no: 10, 0% · partly: 53, 11% · yes: 189, 56% (says yes too easily) |
| words (72 sentence_making) | 0.66–0.70 | says yes 92% of the time; no useful signal |

- Four questions carry almost all the signal, and they largely carry the same signal: better, understandable, errors and natural.
- Their "bad" ends are reliable **not-right** detectors:
  - errors = serious → 97% not right per Claude
  - understandable ≤ 2 → 97% not right
  - better = yes → 82% not right
- Their "good" ends are not reliable ✓ detectors. Only natural = 4 reaches 86%, and only on a fifth of the answers.

### Skipping Claude

A gate's **coverage** is the share of all answers that would get a final ✓ with no Claude call. Its **precision** is how many of those Claude also called right.

| gate (same 252 answers) | coverage | precision, run 1 | precision, run 2 |
|---|---|---|---|
| single Jev question, confidence ≥ 0.8 (Part 1's guarded ✓) | 23–24% | 82.8% | 86.9% |
| single Jev question, confidence ≥ 0.9 | 10–12% | 88.5% | 89.7% |
| rubric `clean` | 19–21% | 88.9% | 87.8% |
| rubric `no_flag` (meaning yes ∧ P(better) < 0.2) | 18% | **91.3%** | 89.1% |
| rubric `very_clean` | 8–9% | 90.0% | 90.9% |
| CV P(right) ≥ 0.7 (exploratory) | 27–28% | – | 84.3% |
| CV P(right) ≥ 0.8 (exploratory) | 12–15% | – | 89–90% |

- **The best gate skips Claude on about 1 answer in 5, and Claude agrees with about 89–91% of those ✓s.** That is `no_flag` (two questions) or `clean`.
  - Among the 46 answers `no_flag` passed in run 1, Claude called 3 close and 1 wrong.
- That is about as high as the reference allows. Part 1 found that Claude's own "right" is only 83% precise against itself.
  - The rubric gates are a little more precise than the single question's confidence ≥ 0.8 gate, at slightly lower coverage. They are not a step change.
- No gate reached more than about 25% coverage above 87% precision.

## What it means for the app

**Jerome's design works where it counts: deciding when to call Claude.** It doesn't work as an instant verdict. A recommendation:

1. **Send one batched Jev request when the answer is submitted.** It costs about $0.0001 and takes 70–110 ms. Use these questions:
   - understandable
   - errors
   - natural
   - better way
   - meaning
   - (drop "target words": it says yes to nearly everything)

   Batched, not concurrent: the answers are the same, and the batch is faster and cheaper.
2. **Instant ✓ and no Claude call** only when meaning = yes and P(better) < 0.2 (`no_flag`), or with the stricter `clean`.
   - That is about 18–21% of answers, and about 90% of those ✓s are ones Claude also gives.
   - Optionally still let the learner ask "How else could I say it?".
3. **Everything else calls Claude as today.** That is about 80% of answers.
   - When "better way" or "errors" flags something, Claude would call the answer close or wrong 82–97% of the time. So the flag is a good reason to call Claude for the improvement, which is what the call is for.
4. **What to show instantly while Claude writes**: one gradation, not a verdict, phrased so Claude can't contradict it.
   - Good candidates are the understandable scale ("Clear" / "Mostly clear" / "Hard to follow") or "errors" ("Looks clean" / "Small slip" / "Something's off"). Shown at their reliable ends only:
     - **"Hard to follow"** (understandable ≤ 2) or **"Something's off"** (errors = serious): about 97% of each are close or wrong per Claude. Together they cover at least 15% of answers (12% and 15% on their own).
     - **"Clear"** (understandable 4) agrees with a later ✓ only 72–74% of the time. Show it as "Clear ✓ · checking the details…", not as a verdict.
   - Don't show a 3-way ✓ / ≈ / ✗ from Jev. It is still wrong about 1 time in 3.
5. **If one fast verdict is wanted for every answer**, Haiku one-word is still the best: 83% right vs not, ~0.56 s.
   - The Jev rubric with `strict` is close behind (80–81%) at ~90 ms. Instead of being too lenient it is slightly too strict, so a ✓ is more trustworthy (78–82% vs 68%) and a wrong answer is caught more often.

## Caveats

- These are Part 1's caveats: the reference is Claude itself and noisy (ceiling ~85% right vs not), the sample is small (252 answers, one learner, 95% spoken, only 2 sentence_making answers graded wrong) and the latency was measured from a GitHub runner.
- The rubric's question wordings were written once and not iterated. Better level descriptions might move the numbers. That would be tuning, though, and it would need a held-out split or a new month of answers to be honest.
- Jev is close to deterministic but not exactly: the two runs differ by up to about 2 points.

**Spend for Part 2**:
- Jev: about $0.16 over both runs (≈ 3.7M input tokens).
- Anthropic: about $1.18 (haiku_word $0.57 + haiku_rubric $0.61, run 1 only).
- Gemini: about 320k input tokens.

# Part 3: sentence_making — the lesson's grade vs the Coach vs Jev

*November 2026. PR #815 (`mode: sentence`, `scripts/experiments/jev/sentence.mjs` + `sentence-run.mjs`). Run
[46280955209](https://github.com/jerome3o/claude-for-language/actions/runs/46280955209). The experiment only.*

## Why

Jerome, on "Make a sentence" exercises: "where I just speak for a lot, the logic that detects whether it's correct is
pretty jank. It often misfires: I cross-reference with the Coach and the Coach says it's fine, but this says it isn't.
Sometimes it accepts a completely garbled sentence."

## Method

Every stored sentence_making answer that carries Claude's grade (production D1, SELECT only): **72** (66 spoken, 3 typed,
3 spoken-then-edited; stored grades 33 right · 37 needs_work · 2 wrong). Every grader sees what production sees (a spoken
answer scrubbed of the recogniser's punctuation):

- **stored** — the grade at the time;
- **lesson** — the lesson check re-run now (`checkMadeSentence`, bundled from the worker: Haiku, the lesson prompt);
- **coach_ctx** — the Coach's "✏️ Check my sentence" (`coachSentence`'s prompt + tool, Sonnet) told the target words +
  task; **coach_plain** — the sentence alone, as Jerome cross-checks it. Its verdict = `isCorrect`;
- **jev** — the production instant rubric for sentence_making + one Choice question **per target word**
  (correct / misused / missing — the word named in the question; "missing" allows a homophone the recogniser picked).

## Results

| grader | says right |
|---|---|
| stored | 45.8% |
| lesson (re-run) | 52.8% |
| coach_ctx | 27.8% |
| coach_plain | 23.6% |

Agreement on right vs not (72 each):

| a | b | agree | a right, b not | a not, b right |
|---|---|---|---|---|
| stored | lesson | 76.4% | 6 | 11 |
| **lesson** | **coach_ctx** | **66.7%** | **21** | **3** |
| lesson | coach_plain | 59.7% | 25 | 4 |
| coach_ctx | coach_plain | 87.5% | 6 | 3 |

- **Jerome's "they disagree" is real**: the lesson and the Coach agree on only 2 answers in 3. The usual direction is the
  lesson giving ✓ to a sentence the Coach corrects (21 of 72); the reverse (the Coach fine, the lesson not) is rarer (3).
  The Coach is told the exercise or not — it hardly matters (87.5% agree).
- 8 of the Coach's "not correct" came with a "correction" identical to his sentence: the Coach's own verdict and
  correction disagreeing.
- **"Garbled accepted"**: Jev's sentence-is-broken flags (understandable ≤ 2, errors serious, meaning no) fired on only 2
  answers, and nobody called those right. The new **per-word question** flagged 7 (5 missing, 2 misused): the Coach called
  **all 7** not right; the lesson re-run called **3 of 7 right** (the stored grade 2). Lesson ✓ ∧ a strong flag: 3 answers,
  0 of them right per the Coach.
- The per-word question is far better than Part 2's single "every word right?" yes/no (which said yes to 92%): it said
  "correct" for 65, and its 7 flags are 100% not-right per the Coach on this (small) sample.
- **Latency** (runner): lesson p50 1.34 s / p90 2.2 s · Coach p50 7.1 s / p90 10.5 s (Sonnet, a correction + two
  alternatives with pinyin) · Jev p50 62 ms / p90 86 ms.
- **Spend**: Claude ~$1.85 · Jev $0.008.

## What it means

- The two graders disagree because they are **different checkers** (a small model with a lenient "nothing a teacher would
  correct" prompt vs a larger one asked to correct and critique). The fix is one checker for both, not tuning either.
- The Jev per-word flags are worth a veto: they never fired on a sentence the Coach accepted.
- The Coach's model is ~5× slower than the old lesson check: the instant line (Jev) has to carry the wait.

The change built on this: docs/STUDY_SESSION.md "Sentence making: an honest verdict" and docs/INSTANT_FEEDBACK.md
"Pills Claude sees".

## After: the one checker (run on the branch, Nov 2026)

The same workflow (`mode: sentence`) on the branch with the one checker (the Coach's model and rubric for the lesson,
told the pills): 87 recent answers, the $1.20 budget reached after 51 lesson and 48 Coach checks.

| | before | after |
|---|---|---|
| lesson vs coach_ctx agreement | 66.7% | **89.6%** |
| lesson ✓ under a strong Jev flag | 3 / 8 (37.5%) | **0 / 7** |
| lesson p50 / p90 | 1.34 s / 2.2 s | 4.53 s / 6.55 s |
| Claude cost per sentence | ~$0.003 | ~$0.011 |

- The two modes still differ on ~1 answer in 10 (same model and rubric, separate calls; the Coach's mode writes a
  longer critique), on a budget-capped sample — worth re-measuring on more answers.
- The slower check is why the pills carry the wait (Jev p50 63 ms) and why they stay afterwards.
- Total experiment spend (both runs) ≈ $3.0.
