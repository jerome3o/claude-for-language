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
