# Audio lessons

Agent-written listening lessons, rendered to ONE audio file per lesson, for the train and for falling
asleep. A prototype (Oct 2026). Web: More → 🎧 Audio lessons (`/audio-lessons`, player at
`/audio-lessons/:id`). MCP: `create_audio_lesson`, `get_audio_lesson`, `list_audio_lessons`,
`get_audio_lesson_feed`, and for lessons an agent builds from blocks `compose_audio_lesson` (+ `list_my_lessons` /
`get_lesson_for_recap` for a video lesson's recap — see "Composed lessons"). Every ready lesson is also an episode of the
user's private podcast feed (see "Podcast feed").

## The three formats

Pick by what the learner has and wants (the MCP `create_audio_lesson` description says the same): **dialogue** — practise a
situation; **sleep** — learn the new words of a text, slowly; **story** — listen to (and repeat) a whole story or
conversation they already have, in the background.

**Dialogue (format A, "ChinesePod style").** Input: a situation to practise (+ optionally a pasted
dialogue). Chapters:
1. *Introduction* — the English host sets the scene (Claude's `intro_en`).
2. *First / Second listen* — the dialogue a little under natural speed (0.75), two Chinese voices.
3. *Third listen, a little slower* (0.6).
4. *Line by line* — each line three times (0.7), then its English, then the line once more (below).
5. One chapter per point (word or structure), most important first: the word slowly twice (0.6), **its tones**
   (below), Claude's English explanation (Chinese inside it is spoken by the Chinese teacher voice), the
   dialogue line that uses it (0.6), an extra example (Chinese 0.7, English, Chinese), the word once more.
6. *Final listen* — the whole dialogue again (0.75), then the outro.

**Speeds and voices (dialogue, Oct 2026).** Jerome on 去朋友家吃饭 (Azure, MiniMax out of credit): "the guy's voice
was kind of hard to hear — maybe slow the audio a little." On the app's scale (MiniMax's; Azure maps it with its
`speed_factor` 0.75 → `1 + (rate − 1) × 0.75`, Google takes it as is):

| Part | Before | Now | Azure before → now |
|---|---|---|---|
| First / second / final listen (`RATES.dialogue`) | 0.9 | 0.75 | 0.93 → 0.81 |
| Third listen, "a little slower" (`dialogueSlow`; also the line inside a word section) | 0.75 | 0.6 | 0.81 → 0.7 |
| Line by line, the examples (`line`) | 0.8 | 0.7 | 0.85 → 0.77 |
| The word, the tone lines' Chinese (`word`) | 0.6 | 0.6 | 0.7 |
| Chinese inside the English explanations (`teacher`) | 0.7 | 0.7 | 0.77 |

The Azure male speaker is now **Yunyang** (`zh-CN-YunyangNeural`, the newsreader — steady, full voice, every
syllable articulated) instead of Yunxi (a young, lighter, quicker voice that was the one hard to hear next to
Xiaoxiao); Yunxi stays the second male voice when both speakers are men (`voices.ts`; story lessons' speakers use the
same table). MiniMax keeps Male Announcer and, since Dec 2026, Kind-hearted Auntie (News Anchor before: removed by ear, docs/AUDIO.md "Voices removed by ear"), Google Wavenet B / A. Loudness is NOT normalised between
speakers: the Worker can't decode MP3 cheaply to measure it (an mp3gain-style `global_gain` shift would be possible
without decoding, but needs a measurement first) — the providers' voices are mastered to similar levels, and the
problem was the voice and the pace. Not compared by ear in the build container (no TTS keys there): the voice was
chosen from Microsoft's descriptions and confirmed available in the uksouth region.

**Line by line ×3 + 1 (Oct 2026).** Jerome: more time to process each line, and after hearing the English he hears
the Chinese again and fills in the words he missed. Per line (`compileDialogueLesson`, `LINE_BY_LINE_REPEATS` = 3), all
at `RATES.line` (0.7) and all ONE clip (the four plays share it):
```
我要一碗牛肉面。 (0.6 s) 我要一碗牛肉面。 (0.6 s) 我要一碗牛肉面。 (0.7 s)
I'd like a bowl of beef noodles. (0.7 s)
我要一碗牛肉面。 (1.1 s) → the next line
```
Pauses: `PAUSES.lineRepeat` 0.6 s (the dialogue's own line gap) between the three plays, `lineThenEnglish` 0.7 s,
`englishThenLine` 0.7 s, `afterLineByLine` 1.1 s (was 1.3 s after the English — trimmed a little). The host's lead-in
says so: "Now line by line: each line three times, then the English, then the line once more." **Length**: a line goes
from ~10.5 s (measured on lessons A / B: 12 lines, ~2 min) to ~20 s, so a 12-line lesson grows by ~2 minutes (13 → ~15
min at a 12-minute target; the cap, `maxLessonMinutes` 1.8 × target + 3, is far off). The prompt's sizing line now says a
line takes ~20 s in this part, so the plan writer leans to 8–10 lines for a 12-minute lesson; no content is cut.
**Transcript**: ONE row per line, "我要一碗牛肉面。 ×3 +1" with its pinyin and English (`transcriptRows`: the host's
English joins the row as before, and the same line by the same voice right after it joins too — `TranscriptRow.again`,
only after the `narrator` voice, once; the chip text is `repeatLabel`: "×3 +1", read as "said 3 times, then once more
after the English"; Lab `AudioLessonTimeline.transcriptRows` / `repeatLabel`, parity-tested). A point's example (Chinese,
English, Chinese again) is now one row too, "+1".

**The learner's voice (Oct 2026).** In lessons A and B (滴滴司机打电话, 面馆排队) the traveller / customer — the learner's
own part, "我" — got a woman's voice though Jerome is a man; D only got a man because its description said so. Now the
learner's part follows the account's `users.voice_gender` (Profile → "Your voice when your messages are read aloud",
the chat's read-aloud setting, docs/CHAT.md "Chat read-aloud voice"):
- The plan's speakers carry `learner: true` on the ONE speaker whose part the learner plays (the traveller / customer /
  guest / patient who says 我); `validateDialoguePlan` allows at most one, a boolean.
- The briefing (`learnerPartLine`): "The learner is a man: their own part in the dialogue … is spoken in a male voice.
  Mark that speaker learner: true with gender "male", and make the other speaker female so the two voices contrast." The
  system prompt says the same rule.
- At `submit_lesson` (`acceptPlan` with `learnerGender`, read by `learnerVoiceGender` in `db/audio-lesson-queries.ts`
  from the lesson's owner): with male / female set, a plan that marks no learner is sent back once ("mark the speaker
  whose part the learner plays…"); then `applyLearnerGender` gives the learner's speaker that gender, and when the other
  speaker had it (the plan meant the two to contrast) the other takes the learner's old one. `voices.ts` then picks the
  voices by gender as before (Azure: Yunyang for the man, Xiaoxiao for the woman).
- `other` / not set: as before — the plan's genders as written, no learner required.
Lessons already made keep their audio (the script is compiled once).

**Tones** (`shared/audio-lesson/dialogue-tones.ts`, Oct 2026 — "when we go over the individual words, also explain
what the tones are"). Right after the word ×2, the host says each character's tone, then where the word says one
differently — the same facts as a sleep lesson's tone lines, in English, built by code from the point's own pinyin
(never written by Claude):
```
打扰了 ×2
打, dǎ, third tone.                ← spoken: <打> "third tone." (the pinyin is only shown)
扰, rǎo, third tone.
了 (as in 打扰了), le, neutral tone. ← spoken <打扰了的了>: 了 alone would be read liǎo
In 打扰了, 打 is said with a second tone, before another third tone.
```
- `wordCharTones`: the point's pinyin split into one syllable per character where the characters' readings say
  ("dǎrǎo" = dǎ + rǎo, not dǎr + ǎo; pinyin-pro readings, tones ignored), else the pinyin segmenter, else pinyin-pro on
  the characters (tone numbers, a typo); 一 / 不 changes applied with `applyYiBuToneChanges`. Citation tone = the
  written one; a syllable written unmarked takes the character's own reading with those letters (任务 rènwu → 务 wù 4,
  said neutral; 了 le / 的 de are neutral themselves); 一 yī, 不 bù. Said = written + third-tone sandhi within each
  stretch of characters (a comma ends one). Erhua (一点儿) → no tone lines.
- `dialogueToneLines`: one line per distinct character, "打, third tone." — the character by the teacher voice at the
  word rate (a one-character word reuses its own clip), "third tone." by the host (five shared clips); a polyphone the
  voice would read differently alone is said inside the word ("银行的行"). Then per changed character: "In 任务, 务 is
  neutral tone here." / "In 你好, 你 is said with a second tone, before another third tone." / "In 一杯, 一 is said
  with a fourth tone, before a first tone." / "In 姐姐, the second 姐 is neutral tone here." / "In 暖和, the second
  character is neutral tone here." (a polyphone by place).
- Pacing: a character said in an earlier point of the lesson (same syllable) is not said again; at most 4 character
  lines (`DIALOGUE_TONE_MAX_CHARS`) and 2 change lines per point; 0.2 s inside a line, 0.45 s after it
  (`PAUSES.toneInner` / `toneLine`), the usual 0.9 s before the explanation. A 3-character word adds ~12 s; the prompt
  now asks for 2–3-sentence explanations (~40 words) so a word section stays around a minute (~1:15 at most).
  Claude's prompt says the app says the tones (so the point's pinyin must be as said, neutral syllables unmarked) and
  never to describe tones itself. No per-character "you know it from 打开" line: Claude's explanation already relates
  characters to the learner's known words (check_known_words).
- Transcript: each tone line is one row ("打, dǎ, third tone.", the Chinese segment's `display`); a word row
  ("打扰了 ×2" with its pinyin) no longer swallows the narration after it (`transcriptRows`: only a row that started
  as narration takes more narration in — Lab `AudioLessonTimeline.kt` the same).
- Lessons already made keep their audio: the script is compiled once, when the plan is accepted. A new lesson
  gets the tones and the new speeds (there is no re-render-from-plan path; Retry only resumes a failed build).

**Sleep (format B, slow immersion, comprehensible input).** Input: any Chinese text. Chinese throughout —
no pinyin is ever spoken; the only English is one recap line per word and one translation per example sentence,
both in a calm English voice (role `recap`: Azure `en-US-EmmaNeural`, Google `en-US-Neural2-F`; app rate 0.9). For
each new word (one chapter each, round 3 order, Oct 2026; round 4 adds the per-character lines and the varied wordings):
1. **"这是一个新词。我说三遍。" + the word ×3** — Jerome hears this every word, so its pauses are short (0.5 s
   between the two phrases, 0.9 s before the word, 1.3 s between repeats, 2 s after). The intro is said in one of a
   few plain wordings ("我们来学一个新词。我念三遍。" …, see "Variation").
2. **Each character, one by one** (every distinct character of the word; a one-character word once): its tone
   (below, "导，第三声。"), then its own line (`char_notes`, below, "Each character": "你学过‘导游’的‘导’。" /
   "‘航’也在‘航空’里。" / "‘驶’是一个新字，你以前没见过。"), then the next character; after the last one, where the word
   says a tone differently ("在‘任务’里，‘务’读轻声。"). Plans written before round 4 say `characters_zh` here instead.
3. **What it MEANS** (`meaning_zh`, REQUIRED, 5–8 short sentences, each ≤ 30 characters): comprehensible input — the
   meaning said, then said again a little differently, a tiny everyday situation, a contrast with a known word, and
   restated plainly, all with words the learner knows ("邮局是一个地方。" "在邮局，你可以寄信。" "你想给妈妈寄一封信，
   你去邮局。" … "邮局不是银行。银行里有钱，邮局里有信。" "邮局，就是寄信的地方。"); 2.2 s after each sentence.
4. **ONE English recap line**: "The word was 银行: bank, as in the place where you keep your money, not the bank of a
   river." — Claude writes only what follows the colon (`recap_en`) and pins down the sense when the English word has
   several; the word inside it is the sleep voice's own clip (`sleepRecapText`, `mixed` with the recap / sleep voices).
5. **"我们听三个句子。" and the three example sentences**: each said three times (1.8 s between, 1.2 s after), then its
   `english` translation ONCE in the recap voice (`sleepTranslationText`), 2 s (`sleepAfterEnglish`), the sentence again,
   1.8 s, a fifth time, 2.5 s, the next sentence — **layout 2** (`SLEEP_LAYOUT`, Nov 2026; Jerome: "so I can hear the
   English and then re-listen to the Chinese and fill in the gaps"; the story's layout 2 did the same in Oct). One clip per
   sentence (the five plays reuse it), all at the sleep rate. A sentence without English is said three times only. The
   transcript shows each sentence as ONE row "×3 +2" (`transcriptRows`). Layout 1 (lessons made before Nov 2026) = ×3,
   the English, 2.5 s, the next sentence; they are re-rendered (below, "Re-rendering").
3.5 s before the next word. A text of ≤ 600 characters is read once more at the end (原文).
`validateSleepPlan` refuses a word whose `meaning_zh` has fewer than 5 or more than 8 sentences, repeats a sentence
word for word, or has a sentence that only says where a character comes from (`isCharacterOrigin` — that belongs in
`characters_zh`); a missing / pinyin-laden `recap_en`; and an example sentence without a spoken English translation
(letters required, ≤ 140 characters, no pinyin). The
transcript shows the recap as one row (`transcriptRows`: a `recap` line + the `sleep` word right after it); a line
said several times in a row is ONE row with "×3" (`TranscriptRow.repeat`), and an example sentence's spoken
translation joins that sentence's row (it is already its `english`).

**Each character** (round 4, Oct 2026, `shared/audio-lesson/characters.ts`, `worker/…/audio-lessons/char-links.ts`).
Jerome: "the last one doesn't seem to explain all the characters" — the round-3 `characters_zh` was optional and the
agent covered about half of them (安静的周末: 附, 锻, 炼, 筝, 天, 散 … had nothing). Now every character gets a line,
and WHICH words it names is decided in code, never from the model's memory. `pickCharLinks` per distinct character:
1. **known** — 1–3 words he has REVIEWED (a learning or mature card; `learnerVocabulary` tier ≥ 1) that contain the
   character with the same reading as in the taught word, mature first, then the most frequent (wordfreq rank), then
   2-character words: "你学过‘导游’的‘导’。";
2. **common** — else 1–2 words containing it with the same reading within the top 5000 of the wordfreq list
   (`CHAR_LINK_LIMITS.commonMaxRank`): the character dictionary's frequent words (`CharRecord.words`) ranked by the
   word dictionary (`WordRecord.rank` / `syllables`), both static assets read through `CHAR_DICT`: "‘航’也在‘航空’里。";
3. **other_reading** — else his reviewed words where it is read differently ("你在‘不行’里见过‘行’，这里读音不一样。");
4. **new** — else, when no reviewed note of his (word or sentence) contains it: the app's own line, "‘驶’是一个新字，
   你以前没见过。" (one of `NEW_CHARACTER_LINES`); **none** — met only in a sentence card: nothing more is said.
The taught word itself is never offered. Readings: the word's pinyin when it lines up with the characters, else
pinyin-pro (`charReadings`). The facts reach the agent in `check_known_words` (per character `say` + `words`, sleep
only) and again in any refusal; at `submit_lesson` the worker recomputes them for the plan's words and
`charNoteProblems` checks each `char_notes` entry `{ char, words, zh }`: one per distinct character in order; named
words (and anything quoted in `zh`) only from the facts; known 1–3, common 1–2 and never "学过 / 认识 / 见过 / 你知道";
not "新字" for a character he knows; zh Chinese only, ≤ 40 characters, saying the character and every named word;
a new character: words [] (its zh is replaced). `stampCharNotes` then writes each note's `kind` from the facts (never
the model's) and clears a new character's zh, so the compiler says the new-character line itself. Without the
dictionary binding (tests) there are no common words — a character is then "new" only if he truly never met it.

**Variation** (`shared/audio-lesson/phrases.ts`). The fixed lines of a word block come in 4–6 hand-written, plain
(HSK 1–3) wordings each, never improvised by the model: the intro (`NEW_WORD_INTROS`: "这是一个新词。我说三遍。",
"我们来学一个新词。我念三遍。", "下面是一个新词。请听三遍。" …), the tone line (`TONE_LINES`: "导，第三声。" / "导，是第三声。" /
"导，读第三声。" / "导，它是第三声。"), the tone-change line (`TONE_CHANGE_LINES`), the new-character line
(`NEW_CHARACTER_LINES`), "我们听三个句子。" (`SENTENCES_INTROS`) and the English recap's opening (`RECAP_OPENINGS`: "The
word was" / "That word was" / "Our new word was" / "The new word was"). `variantIndex` picks deterministically from a
seed of the lesson (`sleepVariationSeed`: title + words) and the word's index — an offset plus a step that is never a
multiple of the pool size, so a plan always compiles to the same script and two consecutive words never use the same
wording (new-character lines count their own index across the lesson). No seed = variant 0 = the original line.

**Character tones** (`shared/audio-lesson/tones.ts`). Claude gives every Han character of the word its CITATION
tone — `char_tones: [{ char: '导', pinyin: 'dǎo', tone: 3 }, { char: '航', pinyin: 'háng', tone: 2 }]` (tone 1–4,
5 = 轻声 for an inherently neutral character like 了 / 的) — and the compiler (`charToneLines`) speaks, after the
word ×3, one line per distinct character, "导，第三声。" (the sleep rate, `PAUSES.sleepCharTone` 1.5 s after each), shown in the
transcript as "导，dǎo，第三声。" (`SpeechSegment.display` → the transcript line's text; the pinyin is not spoken —
a Chinese voice reads Latin pinyin as letters, and the character alone IS that syllable). A polyphone whose reading
alone (pinyin-pro's default, a stand-in for the voice's) differs is spoken inside the word: "银行的行，第二声。". Then,
where the word is SAID with another tone, one line from the word's pinyin: a neutral syllable written unmarked
("在‘任务’里，‘务’读轻声。" for rènwu), third-tone sandhi, which pinyin never writes ("在‘你好’里，‘你’读第二声。";
in a run of 3rd tones all but the last), and the 一 / 不 changes via `applyYiBuToneChanges` ("在‘一样’里，‘一’读第二声。");
a repeated character gets 第二个 (姐姐). `validateSleepPlan` (`charToneProblems`) refuses a missing list, one that isn't
one entry per Han character in order, a tone outside 1–5, a pinyin that isn't one tone-marked syllable or whose mark
disagrees with the tone, 一 / 不 not at yī 1 / bù 4, a syllable that isn't the one in the word's pinyin (行 xíng in
银行 yínháng), and a tone the word's pinyin contradicts (other than a neutral syllable or 一 / 不). Joined pinyin is
split where the characters' syllables say ("fāngàn" → fāng + àn). Plans written before `char_tones` compile without
these lines.

**Story (format C, "Listen & repeat a story", Oct 2026).** Input: a longer Chinese story or conversation as pasted — a
transcript, a dialogue with speaker labels, an article (≤ 6,000 characters). Nothing is taught and the Chinese is never
rewritten: the app splits it, Claude only translates, and the lesson is the whole text, chunk by chunk:
1. the chunk (one or two sentences) in Chinese at the slowest rate, 2 s;
2. the same again, 2 s; a third time, 2 s;
3. its English translation once (the calm English voice, role `recap`, app rate 0.9), 2 s;
4. the Chinese twice more (2 s between), 2.5 s; the next chunk.

The English sits in the MIDDLE (Jerome, Oct 2026: "you get the English in the middle, then another repetition of Chinese, so
you transition in Chinese as well"): he hears the words again knowing what they mean, and every chunk ends — and the next
begins — in Chinese. Until Oct 2026 a chunk was ×3 then its English (layout 1); the compiled script carries `layout: 2`
(`STORY_LAYOUT`, `STORY_REPEATS_BEFORE` 3 / `STORY_REPEATS_AFTER` 2, `STORY_PAUSES` repeat / afterEnglish / afterChunk). The
five plays are ONE clip (and the English another): the distinct-clip count is unchanged. The transcript shows the chunk once,
"×3 +2" (`transcriptRows`: the recap voice's English joins the row, the plays after it are `again`; `repeatLabel` "said 3
times, then 2 times more after the English"); the current-line highlight stays on that row through all six lines.

The music bed is on by default (background listening, like sleep); the transcript is on by default.

- **The splitter** (`splitStoryText`, `shared/audio-lesson/story.ts`, deterministic, unit-tested in `story.test.ts`): breaks
  after 。！？!?… (a run of them — "真的吗？！", "……" — and the closing quotes / brackets right after), at line breaks and at
  speaker turns; never inside quotes (“” 「」 『』 ‘’ 《》 and ASCII ", tracked as a stack; an unclosed quote keeps the rest of
  its line together). A chunk shorter than 8 letters / characters (`minChunkChars`; punctuation doesn't count) takes the next
  sentence in while it stays ≤ 40 (`maxChunkChars`) — within one speaker's turn or a run of narration lines, never across a
  turn or a heading; a short tail that can't joins the chunk before it. A sentence over 40 is cut at its commas (，；：、) about
  evenly (41 → 21 + 20); a piece still over 80 at sentence ends inside its quotes, then by count.
- **Speaker labels** ("A：", "B:", "明慧：", "Speaker 1:", or a lone "A：" line whose turn is the next line) come off the spoken
  text and pick the voice: a Latin label always counts; a Han label (≤ 8 characters) only when it starts 2+ lines and doesn't
  end in a speech verb ("他说：" / "老师问：" are narration). The first label gets `speaker_a`, the second `speaker_b`, a third
  `speaker_a` again (two voices only); genders from the translation pass (a plain A / B alternates, A female); narration
  is the app's own voice (`teacher` = the provider's default card voice). The transcript shows "明慧：你好！…" (`display`).
- **Headings** — `# …`, a line starting 第一章 / 第二幕 / 第三回 … (followed by a space, a colon or nothing), or 【…】 on a line
  of its own — become chapters and are not spoken. Without headings a chapter starts every 10 chunks, titled with the first
  words of its first chunk (its first clause when that is 4–12 characters, "小明每天早上七点起床…"); ≤ 40 chapters.
- **Cleaned out of the spoken text**: short asides in brackets ("（笑）", "[laughs]", ≤ 12 characters — stage directions), list
  markers ("- ", "1. "), and symbols a voice reads out (/ | \\ _ * # ~ brackets). Lines without Chinese are dropped.
- **Length**: as long as the text — about 3.6 s of audio per Han character (`STORY_MS_PER_HAN`; 2.35 s before the two plays
  after the English; the forms' "About 5 minutes of audio." — `storyEstimateLine`, Lab `AudioLessonFormats`, parity-tested).
  A lesson holds at most 90 minutes (60 until the layout change — about the same amount of text)
  (`STORY_LIMITS.maxMinutes`, estimated per chunk the way `estimateScriptMs` measures a script) and 120 chunks (two distinct clips
  each, under the 260-clip limit): `fitStoryChunks` keeps the first chunks that fit and the rest is LEFT OUT — the POST answers
  `notice: "The text is long: this lesson covers the first 1,518 of 3,900 characters (about 90 minutes). Paste the rest as
  another lesson."` (`storyCutNotice`; also on the lesson's detail and the player), the forms say so while typing. That is
  roughly 1,500 Han characters a lesson. No `target_minutes`.
- **Translation** (`worker/src/services/audio-lessons/story.ts`): one Claude pass, `structuredCall` with Sonnet (Haiku on the
  last attempt), forced tool `submit_translations`, thinking off, 30 chunks a call (`translateBatch`) with the 3 chunks before
  as context; per chunk natural, faithful English (no additions, no corrections) + pinyin (through `applyYiBuToneChanges`);
  per speaker label a voice gender. Every asked chunk must come back (else the call is retried). The translations are
  checkpointed in `agent_transcript` (`{ story: StoryState, usage }`) after every batch, so a delivery past the 4-minute deadline
  resumes with the next batch; a failure fails the lesson with the reason and Retry translates again. Usage: Sonnet's
  $2 / $10 per M tokens. The plan (`StoryPlan`: title, speakers, chunks with pinyin / english / speaker / section, `cut`) is
  validated (`validateStoryPlan`) and compiled (`compileStoryLesson`); then speaking and rendering are the same as the other
  formats. A story of 75 chunks ≈ 150 distinct clips.
- **Rates**: the chunks are app rate 0.5 (`STORY_RATE`); any Chinese clip at 0.5 is spoken at the provider's slowest natural
  rate, like the sleep voice (`lessonClipRate`: MiniMax 0.5, Azure 0.6, Google 0.6).
- E2E_TEST_MODE: `fakeStoryTranslate` ("Line 3 of the story." + pinyin-pro's pinyin).
- **Re-rendering** (`worker/src/services/audio-lessons/rerender.ts`): a READY story lesson whose script is in an older layout
  is rebuilt in the current one from its stored plan — `compileStoryLesson(plan)` — and a READY **sleep** lesson in layout 1
  (Nov 2026) from its stored SCRIPT — `upgradeSleepScript` inserts the sentence twice after each example sentence's English
  (recognised by its shape: the sentence ×3 in the sleep voice, the first carrying its `english`, then that translation), so
  it needs exactly the clips it already has whichever version of the compiler wrote it (equal to compiling the plan in
  layout 2, tested). Either way the clips are CUT OUT OF ITS OWN MP3
  (`cutClips`: the old script + its timeline give each clip's first frame, the pauses before the next clip where it ends — every
  check that could catch a file that doesn't match its script (frame count vs `duration_ms`, whole-frame starts, text per line,
  the same length at every use) refuses rather than guesses). The per-clip parts are deleted after a render, so this is what
  makes it free: no translation, no TTS. A clip the file doesn't have (the plan changed) is made with `speakClip` and the
  lesson's pinned Chinese provider, one try; one that can't be made (e.g. MiniMax paused for credit) leaves the lesson exactly
  as it was (`failed` + reason in the log, the old file still plays). The row switches in ONE conditional UPDATE (`script_json`,
  `timeline_json`, `audio_key`, `duration_ms`, `size_bytes`, only while still ready on the old file) and the old file is then
  deleted. Id, title, plan, created / finished dates, `listened_at`, companion mini lessons are untouched; the file gets a new
  version (`…-<version>.mp3`), so the podcast feed's enclosure URL + guid change (a podcast app sees it as a new episode) and
  both apps' offline copies (web Cache API `/__audio-lessons/<id>/<version>.mp3`, Lab `files/audio-lessons/<id>-<version>.mp3`)
  are fetched again the next time the list / player loads. Idempotent: an up-to-date lesson is `up_to_date`.
  Runs on audio-lesson-queue (`{ lessonId, rerender: true }`, `rerenderAudioLesson`). Queued by `POST /api/admin/audio-lessons/rerender
  { format: 'story' | 'sleep' | 'all' (default), dry_run? (default true) }` (admin; the dry run lists each lesson with its
  length now and about how long after) = MCP `audio_lessons_rerender`, and ONCE per format automatically by the first cron
  (any of them, hourly at :37 at the latest) after the deploy that brought its layout 2 (`queueRerendersOnce(env, format)`,
  claimed by an `app_keys` row `story_rerender_layout_2` / `sleep_rerender_layout_2` holding the counts; logged as
  `{"job":"story_rerender"}` / `{"job":"sleep_rerender"}`). A story / sleep lesson still being made with a layout-1 script (or
  retried) is moved to layout 2 before rendering (`runAudioLessonJob`: the story compiled again from its plan, the sleep script
  upgraded), so nothing new is made in the old layout.

Speeds are on the app's scale (MiniMax's: 1 = normal, cards 0.6); Azure maps them with its
`speed_factor` (0.75 → cards 0.7). Pauses: `PAUSES` in `shared/audio-lesson/compile.ts`.

### Speech rates (sleep)

The sleep voice's Chinese is as slow as each provider still sounds natural — `SLEEP_ZH_PROVIDER_RATE`
(`compile.ts`), in the PROVIDER's own scale, applied by the worker to every `sleep`-voice clip instead of the usual
mapping (`lessonClipRate`, `synth.ts`):

| Provider | Sleep rate | Why there |
|---|---|---|
| MiniMax (`audiobook_female_1`) | 0.5 | its floor; it re-synthesises at the pace (no time-stretch) and stays clean at 0.5 |
| Azure (Xiaoxiao, style `gentle`) | 0.6 (`<prosody rate="-40%">`) | neural zh-CN voices drag and smear syllables below ~0.6 |
| Google (Wavenet A) | 0.6 | WaveNet turns robotic below ~0.6 |

Before round 3 the sleep lines were MiniMax 0.6 / 0.55 (word) and Azure 0.7 / 0.66. The script records the app rate
0.5 (`RATES.sleep`, `RATES.sleepWord`) — the estimate and the clip identity use it. English (recap + translations)
stays at the app's 0.9 (Azure 0.93): calm but natural. These were chosen from the providers' documented ranges and
the rates the app already uses; no clip was synthesised to compare them in the build container (no TTS keys there).

### Pacing (sleep, per word)

| Step | Pause after |
|---|---|
| 这是一个新词。 | 0.5 s (`sleepIntroPhrase`) |
| 我说三遍。 | 0.9 s (`sleepAfterIntro`) |
| the word ×3 | 1.3 s between (`sleepWordRepeat`), 2 s after the third (`sleepAfterWord`) |
| each tone line | 1.5 s (`sleepCharTone`) |
| each sentence of a character's line | 1.8 s (`sleepCharNote`) |
| each `characters_zh` sentence (plans before round 4) | 2 s (`sleepSentence`) |
| each meaning sentence | 2.2 s (`sleepMeaning`) |
| the English recap | 1.5 s (`sleepRecap`) |
| 我们听三个句子。 | 1.5 s |
| each example sentence | 1.8 s between the first three plays, 1.2 s before its translation, 2 s after it (`sleepAfterEnglish`), 1.8 s between the last two plays, 2.5 s after the fifth (`sleepAfterTranslation`) |
| end of the word | 3.5 s (`sleepBetweenWords`) |

A word now takes about 3¾ minutes (`SLEEP_MINUTES_PER_WORD`, `agent.ts`; 3 before the ×2 after each sentence's English
in Nov 2026 — 8-word lessons then ran ~27 min and gain ~40 s a word; 2.7 before the character lines): the briefing
asks for `round((minutes − 0.5) / 3.75)` words (2–12; 20 min → 5, 25 min → 7) and a plan estimated over `1.3 × target + 2`
minutes is sent back ("teach fewer words"). The distinct-clip limit is 260 (each word ≈ 20 clips).

## Composed lessons (Nov 2026)

**Format D — built from blocks by an agent.** Jerome's homework is anchored in his video lessons (free conversation with
his tutor); he wanted an optional audio-only RECAP to listen to before doing it — the conversation at a high level, then the
words and structures, mostly Chinese with short English anchors and lots of repetition (he needs to hear new material 2–3
times) — and to EXPERIMENT with the format before writing it down as a skill for his level. So the app has no recap format:
it has a block engine, and the agent (Claude through the MCP) composes lessons from blocks, takes his feedback and tries again.

- **The plan IS the lesson.** `format: 'composed'` + a JSON plan of blocks (`shared/audio-lesson/composed.ts`, spec v1;
  the reference text `COMPOSED_SPEC_DOC` in `composed-doc.ts`, numbers in the dependency-free `composed-limits.ts`) compiles
  DETERMINISTICALLY (`compileComposedLesson`) into the same speech / pause script every other format makes, so the worker
  records and joins it exactly like them (`synth.ts` → `mp3.ts`), with chapters, the transcript (hanzi · pinyin · English,
  repeats as "×3 +2" rows), the podcast feed, the music bed (off by default, like dialogue) and both apps' players
  unchanged. No model runs on the server (usage `model: 'none'`, $0 of Claude); no new migration (`format` is TEXT).
- **Low-level blocks**: `chapter` (title), `zh` (hanzi, pinyin?, english? — transcript only —, voice teacher | speaker_a |
  speaker_b | sleep, rate, repeat 1–6, gap_ms), `en` (English; Chinese inside in Han characters is spoken by the teacher
  voice; voice narrator | recap), `pause` (ms), `sequence` (one line + its English in a pattern such as
  `["zh","zh","en",2000,"zh"]` — numbers are pauses; gap_ms between plays, en_gap_ms next to the English).
- **High-level blocks** (macros; every default overridable):
  | Block | Default pattern |
  |---|---|
  | `drill` (hanzi, english) | zh ×3 (slow, 0.9 s gaps) → en ×1 (1.3 s around it) → zh ×2; one transcript row "×3 +2" |
  | `word_focus` (word, english, meaning_zh?, examples?) | chapter "周末 — weekend"; word ×3; each character's tone by the host (`dialogueToneLines`: "周, first tone."); the meaning_zh sentences; "周末 means weekend." once; each example as a drill; the word once more |
  | `structure` (pattern, explanation_en, examples) | chapter = the pattern (shown, never spoken: "要是…就…"); the English one-liner; each example as a drill |
  | `exchange` (lines with speaker A / B) | slow ×2 in two voices (A female, B male unless `speakers` says otherwise); the English gist (`gist_en`, else each line's English); natural speed ×1 |
  | `retell` (sentences or text) | the paragraph sentence by sentence, slowly, NO English; the whole of it ×2 |
  | `recall` (english prompt, hanzi) | the prompt → 3 s of silence → the answer ×2 |
- **Real audio**: `clip` (from_ms, to_ms in lesson time, speaker me | tutor | other, call_id?, label?) — a moment of the
  recorded video lesson cut from that person's own microphone into the lesson MP3 (see "Lesson clips" below).
- **Speeds**: `sleep` 0.5 (each provider's slowest natural rate), `slow` 0.6 (default), `normal` 0.7, `natural` 0.85, or a
  number 0.5–1.2. **Pinyin**: given → checked by the pinyin check (`fixSpecPinyin`, impossible syllables corrected,
  `pinyin_fixes` in the answer); missing → made automatically (`autoLinePinyin`: pinyin-pro + the 一 / 不 rule), shown,
  never spoken. A line said again keeps its pinyin in the transcript (`again()`), so it never reads as narration.
- **Validation** (`composedPlanShapeProblems`, then `validateScript` + the length cap — `previewComposedLesson`): unknown
  block types (the list of known ones in the message), empty / Latin / slashed Chinese, tone numbers, pinyin in English,
  bad voices / rates / pauses / patterns, an "en" step with no english, ≤ 300 blocks, ≈ 45 minutes estimated, and the
  shared script limits (260 DIFFERENT clips — a line said again reuses its clip —, 1,500 segments, 40 chapters).
- **The dry run**: `POST /api/audio-lessons { format: 'composed', plan, title?, source?, dry_run: true }` or
  `POST /api/audio-lessons/composed/preview` (no `dry_run` needed; NOT in the cost guard's job group — nothing is made, so
  iterating on a plan is never rate-limited) → `{ dry_run: true, problems, estimate_minutes, chapters: [{ title, at }],
  transcript_preview: [{ at, text, pinyin?, english?, repeat? }], clips, segments, tts_chars, pinyin_fixes? }`, timed with
  the estimate (`estimateScriptMs`) through the real `buildTimeline` + `transcriptRows`; nothing stored.
- **Making it**: the same POST without `dry_run` → 202 `{ lesson, estimate_minutes, chapters, clips, pinyin_fixes? }`: the
  plan (pinyin-checked) and its compiled script are stored at once, the row queued on audio-lesson-queue (`{ lessonId }`),
  the job skips "writing" and records; 400 + `problems` for a plan that can't be made; 409 at 3 lessons being made; no Claude
  key needed. Retry works like any lesson (the script is kept).
- **Source**: `source: { lesson_id | call_id, label? }` must be a video lesson the caller was in (`resolveRecapSource`,
  `services/calls/recap.ts`; else 400 "source.call_id is not one of your lessons"); stored in `input_json.source` with its
  label — "Recap of the 21 Nov lesson" in the learner's time zone (`recapSourceLabel`) — which `AudioLessonSummary.source_label`
  carries and both apps show under the title in the list (web `.al-row-source`, Lab `LessonRow`) and after the kind in the
  player ("🧩 Composed lesson · Recap of the 21 Nov lesson").
- **The material — `GET /api/calls/:id/recap?max_segments=`** (`services/calls/recap.ts`, call members only — 404 for
  anyone else): the whole lesson (all its calls), the merged transcript speaker by speaker ("Laoshi (tutor)") with each
  line's offset from the start ("4:05") and its stored pinyin / translation, the board text, the in-call chat, the lesson
  report (summary, topics, vocabulary, corrections, follow-ups), and for the LEARNER: their own `lesson_notes` written around
  the lesson (a logged lesson's notes reach the learner there as "[From tutor …]") and the homework sent from it (assignments
  whose batch is a session-notes job of this lesson's calls, `from_this_lesson: true`) or around it (same relationship, an
  hour before the lesson → the next lesson / 7 days), a deck's words read from the learner's own copy (≤ 80). Never the
  tutor's private student profile, her session-notes jobs or anyone's e-mail (tested).
- **MCP** (`mcp-server/src/tools/lesson-recap.ts`, `tools/audio-lessons.ts`): `list_my_lessons` (GET /api/calls grouped into
  lessons), `get_lesson_for_recap { lesson_id? | call_id?, max_lines?, pinyin? }` (default: the newest lesson with a
  transcript; one line per segment "1:05 Learner (student), me: 我打算去爬山。 | wǒ dǎsuàn qù páshān. | I'm planning…"),
  `compose_audio_lesson { plan, title?, dry_run (default true), source? }` (its description is `COMPOSED_SPEC_DOC`), and
  `get_audio_lesson` / `list_audio_lessons` as for any lesson (`source` on each row).
- **Example**: `SAMPLE_COMPOSED_RECAP_PLAN` (`shared/audio-lesson/composed-sample.ts`) — the recap of an invented lesson
  about weekend plans: "What we talked about" (one English line), "The conversation" (an exchange: slow ×2, the gist,
  natural ×1), 打算 and 爬山 (word_focus with a lesson line as the example), 要是…就… (structure, two drills), "Your turn"
  (two recalls), 复述 (a retell) — about 6 minutes, 46 clips:
  ```json
  { "version": 1, "title": "Recap: weekend plans", "blocks": [
    { "type": "chapter", "title": "What we talked about" },
    { "type": "en", "text": "In this lesson you talked about the weekend and your plan to go hiking, 爬山, with friends." },
    { "type": "exchange", "title": "The conversation", "gist_en": "…", "lines": [
      { "speaker": "A", "hanzi": "你周末打算做什么？", "english": "What are you planning to do at the weekend?" },
      { "speaker": "B", "hanzi": "我打算跟朋友一起去爬山。", "english": "I'm planning to go hiking with friends." } ] },
    { "type": "word_focus", "hanzi": "打算", "pinyin": "dǎsuàn", "english": "to plan to",
      "meaning_zh": ["打算就是你想做的事。"], "examples": [{ "hanzi": "我打算跟朋友一起去爬山。", "english": "I'm planning to go hiking with friends." }] },
    { "type": "structure", "pattern": "要是…就…", "explanation_en": "要是 means if; the result comes after 就.",
      "examples": [{ "hanzi": "要是下雨，我们就在家看电影。", "english": "If it rains, we'll watch a film at home." }] },
    { "type": "recall", "english": "How would you say: what are you planning to do at the weekend?", "hanzi": "你周末打算做什么？" },
    { "type": "retell", "text": "这个周末我打算去爬山。我跟朋友一起去。要是下雨，我们就在家看电影。" } ] }
  ```
- **Companion mini lesson**: works for a composed lesson too (the brief lists every Chinese line, `composedPlanLines`; no
  conversation exercise required). Podcast show notes: "Composed lesson — built from blocks …".
- **Lesson clips — see the next section.** **The learner's turns (`say`) — "Say it back" below.**

### Lesson clips (Dec 2026)

Jerome (Dec 2026) wanted an all-Chinese podcast that walks through what he got wrong in a video lesson — "in this part
you said …", then HIS OWN audio from the call, why it's wrong, the right version. So a composed lesson can PLAY a moment
of the recorded video lesson: `{ "type": "clip", "from_ms", "to_ms", "speaker"?: "me" | "tutor" |
"other", "call_id"?, "label"?, "after_ms"? }`.

- **Naming the moment**: `from_ms` / `to_ms` are LESSON time — ms from the start of the lesson, the same clock
  `get_lesson_for_recap` uses (`lessonTimeBase` in `services/calls/recap.ts`, ONE rule for both; `times: true` prints
  each line as `4:05 [245120–247900]`, and the recap API's lines carry `ms` + `end_ms`). The lesson is the plan's
  `source` (or the block's `call_id`). ≤ 20 s a clip, ≥ 0.3 s, ≤ 60 clips (`COMPOSED_LIMITS.maxClipMs` / `maxClips`;
  the script checks it again, `SCRIPT_LIMITS.maxClipMs`).
- **Whose voice**: every person records their OWN microphone (docs/VIDEO_CALLS.md), so `speaker: "me"` (default) is cut
  from the lesson owner's piece and holds only his voice; `"tutor"` is the relationship's tutor, `"other"` the other
  member. Default labels: 你在课上说的 / 老师在课上说的 / 课上的录音 (`defaultClipLabel`).
- **Resolving** (`services/audio-lessons/lesson-clips.ts` `resolveComposedClips`, at every dry run and create — the
  plan is resolved before it is compiled, so `compileComposedLesson(plan, clips)` stays pure): `requireCall` (a lesson
  the caller was in; anyone else: "call_id is not one of your lessons"), the speaker's recording piece covering
  `from` (5-minute pieces; a clip crossing a piece's end is refused — end it before or start it after), a WebM / Ogg
  Opus piece (Safari's mp4 / AAC pieces are refused: no AAC decoder in the Worker yet), and WHAT WAS SAID: that
  speaker's transcript lines at least half inside the window, joined — the clip's transcript text, pinyin and English.
  The dry run shows each clip as `{ clip: "🎙 你在课上说的", text, pinyin?, english? }` in `transcript_preview`, so the
  author checks the window holds the sentence meant (speech recognition times are good to ~0.2 s: pad a little), and
  lists a clip with no recording there as a problem. It also reads each piece's Opus packets (no decoding —
  `windowAudioMs`, exactly the length the render's `decodeWindow` gives) and refuses EVERY clip whose window holds under
  0.1 s of audio ("the recording has no audio at 1:20–1:22": a silent / stopped microphone), all in ONE dry-run answer —
  before Dec 2026 such a clip passed the dry run and failed the render with "The recording has no audio at that moment".
- **In the script** a clip is a speech segment with `voice: "recording"`, `rate: 1`, `text` = what was said, and
  `clip: LessonClipRef { call_id, piece_id, from_ms, to_ms (piece time), speaker, label }`; its identity
  (`speechKey`) is `clip|piece|from|to` — the same moment played twice is cut once. It is never sent to TTS
  (`speechChars` / `tts_chars` leave it out); `estimateScriptMs` counts its real length; `validateScript` checks the
  window and skips the Chinese-text checks (he may have said it in English).
- **Cutting** (job.ts "speaking", `cutLessonClip` → `services/audio-lessons/recorded-clip.ts`, pure): the owner must
  still be a member of the call (checked again), the piece is read once per delivery (`RecordingCache`), its Opus
  packets taken out (WebM: `real-voices/webm.ts`'s parser, one SimpleBlock = one packet; Ogg: pages → packets, timed
  from each packet's TOC sample count minus the pre-skip), decoded from 240 ms BEFORE `from` (thrown away: the decoder
  settles) straight to **24 kHz mono** by **libopus in WebAssembly** (`opus/decoder.ts` + `opus/opus-decoder.wasm`:
  the decoder of the npm package `opus-decoder` 0.7.12, MIT / libopus BSD — `opus/LICENSE.md` —, taken out of the
  package's JavaScript by `scripts/audio/extract-opus-wasm.mjs` and imported PRECOMPILED, because a Worker may not
  compile WebAssembly from bytes at run time; wrangler's CompiledWasm rule bundles it, `vitest.config.ts` compiles it in
  tests; ONE instance per isolate — its memory is a fixed 28 MB — with a decoder made and destroyed in it per clip), **levelled** (gain so the RMS of the voiced 20 ms windows — within 30 dB of the loudest — is −19 dBFS, about
  where the TTS voices sit; ≤ +24 dB so a near-silent clip never turns into hiss; a soft knee above −1 dBFS; 15 ms
  fades at both cuts) and **encoded** by `@breezystack/lamejs` 1.2.7 (pure JS LAME, LGPL) as MPEG-2 Layer III 24 kHz
  mono 64 kb/s — `LESSON_MP3`, checked frame by frame (`checkClipFormat`) like a TTS clip, stored as a part
  (`customMetadata.provider = lesson-recording`) and joined by `assembleMp3` like any clip. So the lesson stays ONE MP3:
  the web and Lab players and the **podcast feed** play it unchanged. A 20 s clip costs well under a second of CPU
  (measured: decode ~40 ms, encode ~0.4 s); ≤ 15 clips are cut per delivery before the job re-enqueues itself.
  A missing recording or an unreadable piece fails the lesson with "Couldn't cut the lesson clip "…" (m:ss into its
  recording): …" (Retry once fixed).
- **Shown**: the transcript line carries `label` (`AudioLessonTranscriptLine.label`, kept on the row by
  `transcriptRows`) → web `TranscriptLine` "🎙 你在课上说的" above the transcribed text, amber edge (`.al-line-clip`);
  Lab `TranscriptRowView` the same (`al-clip-label`; the row case parity-tested); the podcast transcripts name it as the
  cue's speaker ("🎙 你在课上说的: …"); MCP `get_audio_lesson` lists it as "🎙 你在课上说的: …".
- **Not done**: Safari's mp4 / AAC pieces (an AAC decoder in WebAssembly); a clip across two pieces; per-clip gain
  overrides.

### Say it back — hands-free turns (Dec 2026)

Jerome (Dec 2026), about the "my mistakes in this lesson" composed lessons: "kind of like a phone call: I listen to
the explanations, and then I have to say the thing they said, like 3 times correctly. So I can lie there listening,
and when it's my turn, maybe there's a noise … At that moment it listens to me, does the transcription, and gives a
little ding — correct or incorrect — … so I can do this revision without holding my phone and looking at it." So a
composed plan can hand him the microphone: a **`say` block**, and the players' **🎧 Hands-free** mode.

- **The block** (`shared/audio-lesson/composed.ts`, numbers `COMPOSED_SAY` in `composed-limits.ts`, reference in
  `COMPOSED_SPEC_DOC`): `{ "type": "say", "hanzi", "pinyin"?, "english"?, "prompt"? ("你来说：" — e.g. "你应该说："),
  "times"? (right takes needed, 1–5, default 3), "max_tries"? (times–10, default 6), "listen_ms"? (how long the
  microphone waits for him to START, 2000–20000, default 6000), "model_before"? (true: the model sentence before his
  turn — he repeats it; false: after it — he recalls it first), "check"? ("repeat"), "rate"?, "voice"?, "after_ms"? }`,
  ≤ 60 say blocks. **`check`** names how a take is judged: `"repeat"` (say this exact sentence; a stored plan without
  it is "repeat"), `"any_of"` / `"respond"` (open answers — the next section). A new kind is a new case in `judgeTake`
  (say.ts).
- **In the file** a say block compiles to: a **chime** (`SpeechSegment` `voice: "cue"`, `cue: "say"` — two soft
  rising bell notes, ~0.65 s, synthesised by the worker, `services/audio-lessons/cue.ts`, encoded like a lesson clip:
  never TTS, never in the transcript, one part however many turns), 250 ms, the **prompt** (teacher voice, normal
  speed), 400 ms, the **model sentence** (model_before), then the turn's **own pause** — a `PauseSegment` carrying
  `say: SayMarker` (check, hanzi, pinyin, english, times, max_tries, listen_ms, `model_segment`) that is never merged
  with the pause after it — `sayGapMs`: about the sentence once and a bit + 1.8 s, 3–12 s (a passive listener's time to
  say it) — then the model (when model_before is false) and `after_ms`. In a podcast app it is just that: chime,
  prompt, model, pause.
- **Timed**: `buildTimeline` lists each marker as an `AudioLessonSayPoint { index, at_ms (the pause's start: where
  hands-free stops), resume_ms (its end: where it carries on), model_start_ms / model_end_ms (the model in the file,
  played again from there), check, hanzi, pinyin?, english?, times, max_tries, listen_ms, chapter }`, stored in
  `timeline_json.say_points` and served on the lesson's detail (`say_points`; absent when none). The dry run answers
  `say_points: [{ at, hanzi, pinyin?, english?, check, times, max_tries, listen_ms, model: before | after }]`; MCP
  `get_audio_lesson` lists them too.
- **The turn — ONE pure machine** (`shared/audio-lesson/say.ts`; Lab `core/…/AudioLessonSay.kt`, parity-tested by
  `parity/fixtures/audio-lesson-say.ts`): the players feed it events (`reach` — the audio PLAYED into `at_ms`, never a
  seek: `sayPointReached`, a step > 1.5 s is a seek —, `heard`, `silence`, `unavailable`, `available`, `stop`) and run
  the steps it returns in order: `pause · cue · listen` at a turn; right → `ding · listen`, the last right one →
  `ding · praise (很好) · resume`; wrong → `buzz · model · listen`, the last try → `buzz · model · resume` (no shame,
  on); silence (nothing in listen_ms) → `cue · listen` once, a second silence in a row → `model · resume`; offline /
  no microphone / both transcription paths failing → ONE `notice` ("Listening isn't available right now — the lesson
  will just pause at your turns", spoken by the device's English voice and shown) and `resume`, later turns are plain
  pauses until it works again; anything he does himself (play, pause, a seek, a chapter, Skip, hands-free off, the
  lock screen / headset buttons) → `stop`: the turn ends unfinished, the microphone closes.
- **The check** is the spoken-answer rule, `practiseSentence` (shared/coach/practise.ts; Lab `CoachPractise.practise`)
  — the Coach's "Practise saying it": tidied, punctuation ignored, homophones by sound (`checkSpokenAnswer`), the
  erhua 儿 optional, one swallowed 是 / 的 / 了 forgiven (`droppedFunctionChar`), a take containing the sentence
  counts; accepted = `spokenResult(…).accepted`. **When a take ends** (`sayListenStop`): what he said so far is
  already the WHOLE sentence (`match` — what makes a fast take snappy; a take accepted only with one little word
  missing, `dropped`, e.g. "…散步" for "…散步了", is no early match: he may be about to say it, so it waits for quiet
  and is then judged right as before); he spoke and then nothing new for **`sayQuietMs`** — no new word AND nothing
  voice-loud on the apps' meter (web 0.12 average, Lab 0.18 peak) — 2 s + 50 ms a Han character, within **2.2–3 s**
  (`quiet`; with no live words — an upload take — the meter alone); nothing at all in listen_ms, or still going
  **`sayOvertimeMs`** after it — 6 s, or 800 ms a character for a long sentence (1.6× a slow reading at ~2 characters
  a second: 120 characters → 96 s) — (`timeout`). Why (Jerome, Dec 2026, on the Lab app: "I was still slowly saying
  the thing when it … cut me off a bit … when I started saying it much faster, it picked it up"): the gap was a flat
  1.3 s of no NEW TRANSCRIBED WORD, and live words arrive in bursts, so a careful speaker's pause between words — or a
  word still being said, not yet transcribed — looked like "done". Now his audible voice keeps the take open, the gap
  is longer and grows with the sentence, and a slow full sentence always fits the cap. (Not built: a per-device
  "🐢 Give me more time" switch doubling the gap — only if this is still too quick.)
- **Progress** per lesson and file version on the device (web localStorage `audio-lesson-say-v1:<id>`, Lab
  `AudioLessonPrefs` `say:<id>` — `saySaved` / `readSaySaved`): per point the last turn's right / tries, its very
  first take ever (right / wrong / silence), done and the outcome (passed / gave_up / skipped). A done point is passed
  through (resume mid-lesson); a rebuilt lesson starts afresh. **The summary** after the last turn (or at the end
  with some not reached): "12 / 14 right first time · 12 said right · 2 to practise more", ↺ Practise again (every
  point open again, the first takes kept). The transcript marks each turn's line "🎤 ×3", "🎤 ✓" once done.
- **Marked in the list** (Jerome, Dec 2026: "which listens will ask me to speak?"): a lesson with turns carries
  **"🎤 Interactive · 16 turns"** (`sayBadgeLabel`; Lab `AudioLessonSay.badgeLabel`, parity-tested) under its title
  in the lessons list (web `.al-interactive-badge`, Lab `InteractiveBadge`) and in the player's header. The list's
  `GET /api/audio-lessons` carries **`say_count`** (absent on a plain listen) — computed in the list's SQL
  (`json_array_length(timeline_json, '$.say_points')`, composed rows only; no migration); the detail counts its
  `say_points`. MCP `list_audio_lessons` / `get_audio_lesson` show it as `say_turns`.
- **Hands-free** starts ON for a lesson with turns until turned off on the device (web `audio-lesson-handsfree-off-v1`,
  Lab `handsfree-off`; `sayModeDefault`); the 🎧 Hands-free chip turns it off (the turns are then the file's pauses).
- **Web** (`hooks/useHandsFree.ts`, `components/audioLessons/SayTurnCard.tsx`, `services/sayTurns.ts`): watches the
  audio every 100 ms; the microphone is the voice boxes' pipeline (`useVoiceDictation`: live Soniox words, the upload
  fallback, the playback bus's mic hold — the lesson audio is paused first); the sounds are Web Audio (a blip before
  the microphone opens, a ding, a soft low buzz, 很好 by the device's Chinese voice or a bright arpeggio); the model is
  the file's own clip, played from `model_start_ms` to `model_end_ms`. **The screen must stay on** — a browser can't
  listen with it off — so the page holds a Wake Lock while hands-free is on and the lesson plays or a turn is on, and
  says so under the controls. The turn card (for whoever looks): what to say (the English; the Chinese once the model
  was heard), ●●○, "你说的 …" ✓ / ✕, "Take 2 of up to 6", Skip ⏭.
- **Lab app — the main use: lying down, phone locked.** The turns run in the background service's engine
  (`data/audiolessons/HandsFree.kt` in `AudioLessonEngine`), not the screen: the tick (250 ms) watches for a turn,
  ExoPlayer is paused / seeked directly, the microphone is the study cards' recorder (`VoiceRecorder.startLive`, 16 kHz
  PCM) streaming to Soniox (the upload when live gives nothing), a connected **Bluetooth headset's microphone** is used
  for the take (Android 12+: `setCommunicationDevice` while it listens, cleared right after so the lesson plays in full
  quality — `HeadsetMic`), sounds through an `AudioTrack` as media, 很好 by `DeviceChineseVoice`. Android lets an app use
  the microphone in the background only while a **microphone foreground service** holds it, started while the app is on
  screen; Media3 promotes the media service as mediaPlayback only, so **`HandsFreeService`** (type `microphone`, a quiet
  "🎧 Hands-free — listening at your turns" notification that opens the lesson) runs beside it: the player screen
  starts it when the lesson has turns, hands-free is on and the microphone is allowed (asked once, on the first play),
  and it stops when hands-free goes off, the lesson ends or the player is released. The lock screen's play / pause /
  previous / next end a turn first (`SectionPlayer.onUserCommand`). A microphone that hears only silence in the
  background (no permission / service) → two silences → on; never stuck.
- **Analytics** (TS + Kotlin): `audio_lesson.handsfree { on, format }`, `audio_lesson.say_attempt { ok, attempt, mode
  (the check kind), state }`, `audio_lesson.say_point_done { right_first_time, tries, outcome }`,
  `audio_lesson.say_unavailable { reason: offline | mic | transcription }`, `audio_lesson.say_summary { points,
  right_first_time, passed }`; `server.audio_lesson_built` carries `say_points`. **Cost guard**: a turn costs only the
  transcription — the live key (`POST /api/transcribe/live`) and the upload (`POST /api/transcribe`) are already in
  their group (`costGroupFor`); making the lesson is the composed create (job group) as before, the chime is free.
- **Tests**: `shared/audio-lesson/say.test.ts` (compile order + the marker, timeline offsets in whole frames,
  model before / after, the chime not in the transcript and not TTS, validation messages, ≤ 60, the preview, the
  machine: right / wrong / homophone / max tries / silence / offline / stop / resume / practise again / summary, when
  playback reaches a point, when a take ends — a slow speaker not cut off, voice keeping a take open, no early match
  one little word short, the timing scaling with the sentence —, the list badge); worker "say blocks" also checks the
  list's `say_count`; worker `composed-audio-lessons.test.ts` "say blocks" (dry run, the job
  makes the chime itself, the detail's points on the file, a valid MP3); MCP `audio-lessons.test.ts`; Lab
  `AudioLessonSayParityTest`, `HandsFreeTest` (the runner with a fake player / sounds / microphone), Roborazzi
  `say-01…06` (06: the list with "🎤 Interactive · 16 turns"); E2E `audio-lesson-say.spec.ts` (a lesson with two turns made through the API, hands-free on, Chromium's
  fake microphone, the list's "🎤 Interactive · 2 turns" beside a plain lesson with none, the player header's badge,
  the upload stand-in answering a right then a wrong take → ✓ badge, ✕ take, the summary
  "1 / 2 right first time", kept after a reload, ↺ Practise again, hands-free off).
- **Ideas for later (Jerome floated them; NOT built)**: conditional branches (got it badly wrong → play an extra
  explanation clip before the retry). (Several accepted answers and open questions judged by meaning were built — the
  next section.)
- **Voice-only homework**: a tutor sends a ready audio lesson as homework (kind `audio_lesson`, docs/HOMEWORK.md §13): the
  student gets their own copy; it is done at the end of the lesson or once every turn is done, and the done note tells
  the tutor how the turns went ("🎧 Said back: 12 / 14 right first time").

### Say it back — open answers (Dec 2026)

Jerome, about the hands-free turns (lying in bed, phone locked, no hands): "it could just ask me questions and I have to
give it a valid response". Two more `check` kinds on the `say` block — the machine (say.ts, Lab `AudioLessonSay.kt`,
parity-tested) is the same; only `judgeTake` and two steps are new.

- **`"any_of"`** — several right answers: `answers: [2–6 Chinese sentences]` (`COMPOSED_SAY.minAnswers / maxAnswers`),
  any one counts by the same spoken-answer rule (`practiseAgainstVersions` — Lab `CoachPractise.practiseVersions`).
  `hanzi` = the model played (default the first answer; added to the accepted list), `question`? spoken instead of the
  prompt. Deterministic, offline. The take ends early as soon as ANY of them is said (`sayListenStop`'s `answers`,
  from `sayAccepted`). The card shows the model and "or 还不错。 · 挺好的。".
- **`"respond"`** — an open question he answers in his own words: `question` (Chinese, spoken by the teacher voice,
  ≤ 60 characters), `english`? (the question's English, shown), `expect` (English, ≤ 200: what a valid answer must do,
  for the judge — "says what they did at the weekend, in the past tense"), `examples: [1–4]` (strings or lines; every
  one must contain `must_use`), `must_use`? (a word or structure: "了", "要是…就…" — `usesAll`, every piece in order),
  `times` default 1, `max_tries` default 3, `prompt`? said before the question (none by default), `model_before` is
  refused (the examples come after). **In the file**: chime, the question, a pause `sayGapMs(first example) + 2.5 s`
  (time to think), then "比如：" and every example (`example_segments` → the point's `example_ranges`; `model_start /
  end` = the first) — so a podcast listener hears good answers after the pause.
- **Judging a respond take** (`judgeTake`): an example said (spoken-answer rule) → ✓ at once on the device ("That is
  one of the example answers."); no Chinese at all or more English words than Chinese characters (`sayNotChinese`) → ✕
  at once ("Answer in Chinese."); anything else → the step **`judge`**: the player plays a short "thinking" blip (two
  soft notes, so the silence isn't a mystery) and asks the server — `POST /api/audio-lessons/:id/say/:index/judge
  { said }` (the turn is read from the caller's OWN lesson, never from the request) → `{ ok, reason_en, better_zh?,
  better_pinyin?, by }` — then feeds the verdict back as the event `judged`. While it waits, takes / silences are
  ignored; a late verdict after he took over changes nothing (`turn.pending`).
- **When an open take ends**: the same `sayListenStop` rules (voice keeps it open, a 'dropped' match waits), timed by
  `sayTakeChars` — any_of: its longest answer; respond: its longest example but at least `SAY_RESPOND_MIN_CHARS` (20),
  i.e. the longest quiet gap (3 s — he may stop to think mid-answer) and 16 s past listen_ms. Both kinds count toward
  `say_count` ("🎤 Interactive · N turns") like any turn.
- **The judge** (`services/audio-lessons/say-judge.ts`): **Jev as a ROUTER only** (docs/INSTANT_FEEDBACK.md) —
  `instantFeedback` on the `oral` surface with the task ("Answer this question… A valid answer: …"): `clean` → ✓ at
  once (Jev never says ✕; a wrong ✓ is cheap here — practice, and the examples play anyway); `flagged` / `unsure` / no
  read → **Claude**: `structuredCall`, forced tool `judge_answer`, thinking off, `SONNET_MODEL` then `HAIKU_MODEL` on the
  last of 2 attempts, 9 s, no SDK retries → `{ ok, reason_en (≤ 15 words), better_zh }` — better_zh is HIS answer
  corrected or made more natural, only when it helps (his own sentence handed back is dropped); its pinyin is the app's
  (`appPinyin`), never the model's. An answer without `must_use` never takes Jev's ✓ (Jev isn't asked). Claude's
  verdicts are cached for everyone in `lesson_answer_checks` (`say_respond`, `SAY_JUDGE_VERSION`). Claude failing → 503
  (`retryable`). `E2E_TEST_MODE`: `fakeSayJudge` FIRST (明天 / 不对 → ✕ + the first example as the better version; 吧 → ✓
  + a better version; else ✓). Cost guard: the `ai` group. `server.audio_lesson_say_judged { ok, by: jev | claude |
  stand_in | none, route, cached, better, ms }`.
- **After the verdict** (`decide` in say.ts): ✓ → ding (+ **`better`**: "更自然的说法：" + better_zh, when the judge gave
  one) → listen, or the last right one → ding · 很好 · better · resume; ✕ → buzz · better (else **model** = an example:
  `sayModelRange`, a different example each take) · listen / resume on the last try. **Unjudged** — offline, an
  error, a 503 or no answer in 9 s (web `SAY_JUDGE_TIMEOUT_MS`, Lab `AppHandsFreeJudge`): the answer is ACCEPTED
  without a ding or a buzz (`first: 'unjudged'`, state `unjudged`, "Couldn't check this one — here is an example
  answer."), an example plays, and the turn moves on — never stuck. The `better` step speaks through the practice TTS
  (`POST /api/practice/tts`, cached on the device — web `speakBetter` / `getTTSWithCache`, Lab `LessonMedia.tts` +
  MediaPlayer as media); when it can't (offline / TTS failing) the player plays the example from the file instead.
- **Kept**: each point's progress carries `last` — the last decided take (`said, ok, state, reason?, better_zh?,
  better_pinyin?`) — on the device with the rest (web localStorage, Lab `AudioLessonPrefs`); the summary counts
  `unjudged` ("· 1 not checked").
- **The turn card** (web `SayTurnCard`, Lab `SayTurnCard.kt`): the question (hanzi + pinyin), its English, "Use 了";
  never the answer before he tries; after a take "你说的 …" with ✓ / ✕ / ⋯ (Thinking…) / · (Not checked), the judge's
  reason, the better version ("More natural" after a ✓, "Better" after a ✕) or "For example …".
- **Analytics**: `audio_lesson.say_attempt` gains `outcome` (right | wrong | unjudged | silence), `judge` (local |
  model | none) and `better` — once per decided take (a take waiting for the judge is counted when its verdict comes);
  `mode` is the check kind. Never what he said.
- **Dry run / MCP**: `say_points` carry `check` and, for these kinds, `answers` / `question`, `expect`, `examples`,
  `must_use`; `get_audio_lesson` lists them the same way.
- **Tests**: `shared/audio-lesson/say-open.test.ts` (compile, validation messages, the dry run, the machine: any_of,
  an example said, not Chinese, judge ✓ with a better version, ✕ then the last try, unjudged, a late verdict, example
  ranges, the kept last take); worker `routes/__tests__/say-judge.test.ts` (Jev clean → no Claude, flagged / no read →
  Claude, must_use, failure → 503, the stand-in, the tool answer's checks, owner only, the cost group); MCP
  `audio-lessons.test.ts`; web `SayTurnCard.test.tsx`; Lab `AudioLessonSayParityTest` (80 seeded scenarios with any_of /
  respond points and verdicts, model ranges, notChinese), `HandsFreeTest` (judge → better spoken → on; unjudged /
  unspoken → examples from the file), Roborazzi `say-07…09`; E2E `audio-lesson-say-respond.spec.ts`.

## Music

A very soft, slow ambient bed under the lesson — mixed in the PLAYERS, not the file (the Worker can't decode / mix MP3
cheaply), so the lesson MP3 and the **podcast feed stay speech-only** for now.

- **The track**: `frontend/public/audio/lesson-music-v1.mp3` and the Lab's identical
  `android-lab/app/src/main/res/raw/lesson_music.mp3` (480 KB, 24 kHz mono 40 kbps, a 96 s loop), made by
  `scripts/audio/generate-lesson-music.mjs` — procedural (four slow pad chords Dmaj9 → Bm7 → Gmaj7 → Asus2, soft sine
  partials with a detuned twin, 8 s crossfades, a slow swell), no samples, no third-party audio; written for this app
  and dedicated to the public domain (**CC0 1.0**). It is rendered circularly (exactly periodic) and breathes out to
  near silence at its seam, so a player's loop restart or an encoder's padding is never heard. Peak −12 dBFS, ~−26 dB
  RMS. Rebuild: `FFMPEG=/path/to/ffmpeg node scripts/audio/generate-lesson-music.mjs` (needs libmp3lame); bump the
  file name (`LESSON_MUSIC` in `shared/audio-lesson/music.ts`) when the track changes.
- **Rules** (`shared/audio-lesson/music.ts`, Lab `core/…/AudioLessonMusic.kt`, parity-tested): on by default for
  sleep and story lessons, off for dialogue lessons, the learner's choice remembered per format; it plays only while the lesson
  plays (pause, the end, headphones out and the sleep timer stop it); volume 0.05–1, default 0.35, × the sleep timer's
  fade (`musicOutputVolume`), so it fades out with the voice.
- **Web** (`AudioLessonPlayerPage.tsx`): a second `<audio loop>` from an object URL of the track (Cache API
  `audio-lesson-music-v1` after the first fetch; also in the PWA precache via `includeAssets`), 🎵 Music chip
  (`aria-pressed`) + a volume slider under the chips. localStorage `audio-lesson-music-on-v1:<format>`,
  `audio-lesson-music-volume-v1`.
- **Lab** (`data/audiolessons/LessonMusic.kt`): `LessonMusic` drives an `ExoMusicTrack` — a second ExoPlayer in the
  background service (`REPEAT_MODE_ONE`, `CONTENT_TYPE_MUSIC`, no audio focus of its own: the lesson's player holds it,
  and a call / another app pauses the lesson and with it the music); `AudioLessonEngine` calls it from
  `onIsPlayingChanged`, `STATE_ENDED` and the sleep-timer tick. 🎵 chip + slider in the player.
- Analytics `audio_lesson.music` (on, format, volume_pct).
- **Follow-up (not done)**: a pre-mixed music version for the podcast feed — would need decoding + mixing PCM and
  re-encoding (a Container / a native encoder), or rendering the lesson's speech over a pre-encoded music bed frame by
  frame; not worth it until someone asks for music in the podcast app.

## How it is made

```
POST /api/audio-lessons → audio_lessons row (queued) → audio-lesson-queue
  1. writing    Claude Opus 5.5 (services/audio-lessons/agent.ts): briefing → check_known_words → submit_lesson
                (story: splitStoryText → fitStoryChunks → translations in batches, services/audio-lessons/story.ts)
  2. speaking   each DISTINCT clip through the TTS providers → R2 audio-lessons/<user>/<id>/parts/<hash>.mp3
  3. rendering  clips + generated silence → ONE MP3 (Xing header) → audio-lessons/<user>/<id>-<version>.mp3
```

**Plan vs script.** Claude writes a *plan* — the content only (`DialoguePlan`: intro, two speakers, the
dialogue, the points with English explanations; `SleepPlan`: the words, explanations, three sentences
each). `compileDialogueLesson` / `compileSleepLesson` (`shared/audio-lesson/compile.ts`, pure) turn it
into the *script*: ordered `speech` / `pause` segments in chapters, with voice roles and speeds. The
structure (three plays, ×3 repeats, pauses) is code, so it is always right; `validateDialoguePlan` /
`validateSleepPlan` / `validateScript` (`validate.ts`) check the rest (no pinyin in English narration,
the point is in its line, 3 sentences containing the word, sentences short, Chinese-only for sleep, at
most 260 distinct clips, length vs target). Problems go back to Claude as the tool's error → it repairs
in the same conversation.

**Writing (the agent).** `claude-opus-5-5`, adaptive thinking (always on for Opus 5.5), effort `high`,
`tool_choice` auto (Opus 5.5 refuses forced tool use, so the prompt asks for `submit_lesson` and a turn
that ends without it gets one nudge). Tools: `check_known_words` (status known / learning / in_deck /
new + per character the learner's known words containing it) and `submit_lesson`. Transcript
checkpointed in `audio_lessons.agent_transcript` after every turn (append-only, thinking blocks kept);
≤ 10 rounds. No server-side refusal fallback: a refusal fails the lesson with a readable reason.

**Known words.** `learnerVocabulary` (db/audio-lesson-queries.ts): every note's best card tier from the
server's cached card state — the same definition as `services/known-counts.ts` /
`shared/progress/known.ts` (known = Review with stability > 21 d). `services/audio-lessons/vocab.ts`:
`checkWords`, `analyseText` (sleep: greedy longest-match of the text against known/learning words →
the uncovered stretches, given to Claude in the briefing), `levelSample` (80 known words showing the
level).

**Speaking.** `speakClip` (`synth.ts`) → `callProviderTTS` (the provider's limiter + account pause,
batch priority, waits ≤ 40 s for a slot). Chinese: the admin's STORED order (MiniMax → Azure); the
provider of the first Chinese clip is **pinned** for the lesson (`zh_provider`) so one lesson never
mixes voices. English (the host): Azure (`en-US-AndrewNeural`), then Google (`en-US-Neural2-D`).
Voices per role (`voices.ts`): two speakers get two different voices even of the same gender; the
teacher = the provider's default card voice; sleep = MiniMax `audiobook_female_1` / Azure Xiaoxiao with
style `gentle`. Identical clips (a word said three times, the fixed phrases) are made once. A rate
limit or account pause re-enqueues the job with a delay (≤ 5 min) — nothing fails; three real failures
of one clip fail the lesson (Retry resumes, keeping the clips and the script). A delivery past 4 min
re-enqueues itself. A build untouched for 45 min is marked failed (Retry).

## Rendering (MP3 in a Worker)

`services/audio-lessons/mp3.ts`, pure. Every clip is requested as **MPEG-2 Layer III, 24 kHz, mono**
(Azure's `audio-24khz-96kbitrate-mono-mp3`, Google's `sampleRateHertz: 24000`, MiniMax's
`LESSON_MINIMAX_AUDIO_SETTING` = 24 kHz / 64 kbps) and checked frame by frame (`checkClipFormat`) — a
clip in another format is refused rather than joined. Then:
- `parseMp3Frames` drops ID3 tags and each clip's Xing / Info / VBRI tag frame (one in the middle would
  make a player think the lesson ends after that clip);
- silence = 8 kbps frames with all-zero side info (24 bytes, 24 ms each, decoded as digital silence);
- `assembleMp3` concatenates and puts ONE Xing frame (frame count, byte count, 100-point seek TOC) in
  front, so the duration is exact and seeking works although frame bitrates differ.
Each clip's first frame has an empty bit reservoir and silence frames use none, so no frame borrows
bits across a join. Verified: ffmpeg decodes without warnings with exact silence lengths; Chromium reads
the exact duration, seeks and plays to the end (Android's MediaPlayer / ExoPlayer read Xing TOCs too).
Chapters and transcript lines are timed in whole frames (`buildTimeline`, `shared/audio-lesson/timeline.ts`)
from the same clip lengths, so the chapter list lines up with the audio.

## Storage

- D1 `audio_lessons` (migration 0046 reused, 0111 adds the columns; rows from the first, removed attempt
  have `format` NULL and are never listed): status `queued | writing | speaking | rendering | ready |
  failed`, progress + clips done / total, input, agent transcript, plan, script, timeline (chapters +
  transcript), words, file key / size / duration, usage, pinned provider, `for_relationship_id` (a
  tutor's label only — nothing is ever sent to a student).
- R2 `audio-lessons/` — registered in `STORAGE_PREFIXES` as person-made, never collected; the lesson's
  DELETE and account deletion remove it. Not served by the public `/api/audio/*`; only
  `GET /api/audio-lessons/:id/audio` (owner, Range → 206).

## API

- `GET /api/audio-lessons` → `{ lessons }` · `GET /api/audio-lessons/:id` → `{ lesson }` (chapters, transcript, words, speakers, usage)
- `POST /api/audio-lessons` `{ format: dialogue|sleep|story, description?, dialogue?, text?, title?, target_minutes? (5–40; ignored for story), for_relationship_id? }` → 202 `{ lesson, notice?, chunks? }` (story: how many chunks, and the cut notice; 400 + `problems`; 409 at 3 lessons being made; 503 without the Claude key)
- `POST /api/audio-lessons` `{ format: 'composed', plan, title?, source?: { lesson_id | call_id, label? }, dry_run? }` → 200 dry run `{ dry_run: true, problems, estimate_minutes, chapters, transcript_preview, clips, segments, tts_chars, pinyin_fixes?, source? }` (nothing stored) / 202 `{ lesson, estimate_minutes, chapters, clips, pinyin_fixes? }` · `POST /api/audio-lessons/composed/preview` = the dry run, outside the cost guard's job group · summaries carry `source_label` (see "Composed lessons")
- `GET /api/calls/:id/recap?max_segments=` → `{ recap }` — a video lesson's material for a recap, call members only (see "Composed lessons")
- `audio_lessons.format` is a TEXT column without a CHECK, so the story and composed formats needed no migration.
- `GET /api/audio-lessons/:id/audio` · `POST /api/audio-lessons/:id/retry` · `DELETE /api/audio-lessons/:id`

## Companion mini lesson

A podcast can have ONE companion mini lesson that drills its characters, sentences and meanings
(`worker/src/services/companion-lesson.ts`; the rules: `shared/lesson/unlock.ts`, docs/STUDY_SESSION.md
"Unlockable lessons"). Written by Claude (Sonnet, forced tool, thinking off) from the plan — the dialogue
lines with speakers, the points and their explanations (sleep: the words and their sentences; story: the
chunks) with each character's syllable — as a ~10–15 minute lesson (14–22 exercises): a note per new word
(each character with its tone and meaning), match / listen_choice / choice on the words and tones,
scramble / translate / dictation / speak on the podcast's own lines, and the dialogue replayed as a
conversation exercise with comprehension questions (sleep: a closing sentence_making). Validated with
`validateLessonSpec` plus `companionSpecProblems` (two repair rounds), every pinyin through
`applyYiBuToneChanges`; titled `"<podcast title> — mini lesson"` (`companionLessonTitle`).

- `POST /api/audio-lessons/:id/companion-lesson { unlock?: 'audio' | 'manual', prompt? }` (ready lessons
  only; 409 otherwise) → 202, `audio_lessons.companion_status = 'generating'` and `{ lessonId, companion: true }`
  on audio-lesson-queue (`runCompanionJob`; E2E_TEST_MODE: `fakeCompanionSpec` inline). Failures land in
  `companion_status = 'failed'` + `companion_error`; a build "generating" for 20 min reads as failed.
- Created LOCKED: `unlock: 'audio'` (default) = until this podcast is listened to; `'manual'` = until "✓ Done —
  unlock" next to `prompt` (default "Listen to “<title>”").
- One per podcast (`custom_lessons.companion_of`): asking again replaces its content in place while nobody
  has started it; a started one is kept (200, `started: true`).
- Every summary carries `listened_at` (first listen that reached ≥ 85 % or the last chapter, any device —
  `POST /api/audio-lessons/listened`) and `companion` (`generating | failed | locked | unlocked`, lesson id + title).
- UI: the list shows "🔒 Mini lesson waiting" / "✓ Mini lesson unlocked"; the player's card: "✨ Make its mini
  lesson" → "Writing…" → "🔒 Mini lesson waiting" + unlock → once the listen reaches the end "🔓 Mini lesson
  ready: <title> → ▶ Start" (`/lessons/:id/play?from=player`). Web `components/audioLessons/CompanionCard.tsx`,
  Lab `ui/audiolessons/CompanionCard.kt`.
- MCP `create_companion_lesson { audio_lesson_id, unlock?, prompt? }` (waits ≤ ~50 s); `create_custom_lesson` takes `unlock`.

## Podcast feed

A private RSS feed per user, so the lessons play in any podcast app (AntennaPod, Pocket Casts, Apple
Podcasts) — downloads, chapters, the app's own sleep timer. `worker/src/routes/podcast.ts`,
`services/podcast-feed.ts`, migration 0112 `podcast_feeds`.

- **Public routes, before the auth middleware** (the token in the path is the only credential):
  `GET /api/podcast/<token>/feed.xml` — RSS 2.0 + iTunes tags + Podcasting 2.0 (`podcast:chapters`,
  `podcast:locked`, `itunes:block` so no directory lists it), one `<item>` per READY lesson, newest first:
  title, description (format, the words, the chapters as `0:00 开始` timestamps — tappable in most apps — and the
  transcript, see "Transcripts in podcast apps"), `content:encoded` (the whole transcript), `podcast:transcript` × 3,
  pubDate (finished_at), `itunes:duration`, `guid` = `audio-lesson-<id>-<version>` (a rebuilt lesson is a new
  episode), enclosure. `GET /api/podcast/<token>/lessons/<id>/<version>/audio.mp3` — `audio/mpeg`,
  `Accept-Ranges`, Content-Length; a valid Range is always 206 (end clamped to the file), past the end 416,
  HEAD supported. `GET /api/podcast/<token>/lessons/<id>/chapters.json` — JSON chapters.
  `GET /api/podcast/<token>/lessons/<id>/<version>/transcript.vtt|srt|json` — the timed transcript (below).
- **Token**: 32 random bytes, base64url (43 characters; anything else is refused before D1 is asked). Stored
  twice, never in clear: `token_hash` = SHA-256 (how a request finds its user) and `token_enc` = AES-GCM with a
  key derived from `SESSION_SECRET`, so Settings can show the same link again. If that secret ever changes the
  link can't be shown (it still works); Settings then offers "Make a new link".
- **Scope**: every lesson lookup is `id AND user_id = <the token's user>` and the version must match, so a token
  reads one user's ready lessons and nothing else; a wrong, malformed or reset token is a plain 404.
- **Reset / off**: `POST /api/me/podcast-feed/reset` writes a new token (the old feed AND file URLs 404 at
  once); `DELETE /api/me/podcast-feed` removes the row. `GET /api/me/podcast-feed` makes it on first use.
- **Rate limit**: Workers rate-limit binding `PODCAST_RATE_LIMITER` (wrangler.toml, 120 requests / 60 s) keyed
  per token (feed and files separately) and per client IP for unknown tokens → 429 + `Retry-After: 60`; a
  per-isolate fixed window with the same numbers when the binding is absent (tests, dev).
- **Never logged**: the request log line carries the route PATTERN (`/api/podcast/:token/feed.xml`) and nothing
  in these routes prints the path (`podcast-feed.test.ts` checks every console line). Cloudflare's own
  invocation logs (dashboard only) still record request URLs — visible only to the account owner.
- **UI**: web Settings → "🎧 Audio lessons · Podcast feed" (`components/settings/PodcastFeedSection.tsx`;
  linked from the Audio lessons page as `/settings#podcast-feed`): the link shown masked, Copy link, Open in
  podcast app (`podcast://`), Apple Podcasts (`pcast://`), Reset link, Turn off, when a podcast app last
  fetched it. Lab: the same section in Settings and as a sheet from the Audio lessons screen
  (`ui/audiolessons/PodcastFeed.kt`). MCP `get_audio_lesson_feed`. Analytics `audio_lesson.podcast_feed`
  (action), `server.podcast_feed_fetched` (items).

### Transcripts in podcast apps

Jerome (Oct 2026): "add all the text — hanzi, pinyin and English — so I can read the transcript in my podcast app."
`worker/src/services/podcast-transcript.ts` (pure, `services/__tests__/podcast-transcript.test.ts`) builds it from the
stored timeline (`timeline_json.transcript`, one line per clip, ms) grouped like the player's rows (`transcriptRows`: a
line said ×3, its English and the line again is ONE row). A Chinese line stored without pinyin (a sleep lesson's
explanations, a word's repeat) gets the app's automatic pinyin (pinyin-pro + the 一 / 不 rule, ASCII punctuation); a
dialogue's lines carry their speaker's name (`json_extract(script_json, '$.speakers')` in the feed query); a story's lines
already carry their label ("明慧：…").

- **Show notes, HTML** (`content:encoded`, CDATA — `]]>` split): intro, the words, then the whole transcript by chapter —
  `<h3>1:05 · 粗 cū — thick</h3>` (the time is tappable in most apps), each Chinese row as hanzi (+ speaker, + `×3 +1`) /
  *pinyin* / English, narration as plain paragraphs. A chapter whose Chinese lines are exactly an earlier chapter's (a
  dialogue's second / third / final listen and line by line, a story's "再听一遍") keeps its narration and says "(The same 6
  lines as in “First listen”.)". Feed budget: newest first, the HTML of a whole feed stops carrying transcripts after
  ~3 MB of notes (`FEED_NOTES_BUDGET_CHARS`; Jerome's ~50 lessons are ~1.5 MB); older episodes then get the short notes
  (chapters + "the full transcript is in this episode's transcript").
- **Show notes, plain** (`description`, `itunes:summary`): intro, words, chapters as `0:00 开始 kāi shǐ`, then the
  transcript (hanzi / pinyin / English on their own lines) cut at 4,000 characters with a pointer to the rest — some apps
  show only that much.
- **Timed transcripts** (`<podcast:transcript>` × 3, `language="zh-cn"`): WebVTT (`text/vtt`, `rel="captions"`), SRT
  (`application/x-subrip`, `rel="captions"`) and the namespace's JSON (`application/json`). Served from
  `…/lessons/<id>/<version>/transcript.vtt|srt|json` with the feed's rules (token → that user's ready lessons only, wrong
  token / lesson / version = 404, rate-limited as a file, `private, max-age=3600`); the version is the MP3's, so a
  re-render (new timings) is a new URL. **One cue per row**, from its start to the next row's start: the hanzi / pinyin /
  English stay on screen while the line is said three times, translated and said again, instead of flickering through four
  identical cues; lines = hanzi, pinyin, English (narration: its one line). A dialogue speaker is a `<v Cook>` span (VTT),
  `Cook: ` (SRT) or `speaker` (JSON). SRT: AntennaPod reads `Name: ` as the speaker and drops what follows a second colon,
  so other `": "` in SRT text become `：`. A lesson without a stored transcript gets no tags (404).
- **Which app shows what** (their docs, Oct 2026): Pocket Casts (Android / iOS) shows `podcast:transcript` — VTT, SRT,
  JSON or HTML — and HTML show notes; AntennaPod ≥ 3.5 shows transcripts (JSON preferred, then VTT, SRT; its parser joins a
  cue's lines with spaces and merges cues shorter than 5 s) and the HTML notes; Podcast Addict reads SRT / JSON / HTML
  transcripts (not VTT) and the HTML notes; Apple Podcasts accepts VTT / SRT through the tag for catalogue shows — a private
  feed added by URL shows the HTML show notes. After a deploy, a pull-to-refresh of the feed in the app picks up the notes
  and transcript links of existing episodes (same guids, no duplicates).

## Chapter titles with pinyin

`shared/audio-lesson/chapter-pinyin.ts` (`splitChapterTitle` / `chapterTitleParts` / `chapterTitleWithPinyin`, unit-tested in
`chapter-pinyin.test.ts`) gives every chapter title the pinyin of its Chinese part, **when the title is shown** — the stored
titles are unchanged, so every lesson made before gets it too:

- a taught word's chapter ("打扰了 — sorry to bother you") takes the lesson's own pinyin from `words` ("dǎrǎo le", as said);
- anything else with Chinese ("开始", a story's "小明每天早上七点起床…" — its pinyin cut short too, a heading) gets the
  automatic pinyin: pinyin-pro, then `applyYiBuToneChanges`;
- a title that already carries its pinyin (sleep: "自驾游 zìjiàyóu") is split, never doubled; an English title
  ("Introduction", "First listen") is left alone.

Where: the **podcast feed** — `chapters.json` titles and the episode notes' `0:00 …` chapter lines read
"打扰了 dǎrǎo le — sorry to bother you" (`chaptersJson` / `episodeDescription`, `services/podcast-feed.ts`; the MP3 carries no
ID3 tags or chapters at all, the feed and the JSON are built on request, so old episodes change as soon as a podcast app
re-reads them — `chapters.json` is `max-age=3600`); `GET /api/audio-lessons/:id` adds `label` (the title without its pinyin)
and `pinyin` to each chapter (`lessonDetail`); the players show the pinyin on a small muted line under the title in the
chapter list and the now-playing header, hidden with 拼 (web `components/audioLessons/ChapterTitle.tsx` runs the same
function on the device, so a lesson saved offline before this has it too; Lab `AudioLessonChapter.label` / `pinyin` from the
API, `AudioLessonChapterPinyinTest`). The episode title and the lock-screen chapter line are unchanged.

## Offline (web)

`frontend/src/services/audioLessons.ts`: the list + each ready lesson's details in localStorage, the
MP3 in the Cache API (`audio-lessons-v1`, keyed by lesson + file version; a rebuilt lesson replaces the
old file), the position per lesson. Opening a lesson downloads it once ("Saving to this phone… 40 %");
afterwards it plays with no connection.

## The player (web)

Full screen and dark: chapter name, scrubber, ⏮ ↺10 ▶ 10↻ ⏭, speed (0.75 / 0.9 / 1 / 1.25×, pitch kept,
remembered), 🎵 music (see "Music"), 🌙 sleep timer (10–60 min or end of chapter; the last 30 s fade out), ☰ chapters, 📝
transcript (on for dialogue and story, off for sleep; the current line highlighted and followed, tap a line to
jump; an English sentence with Chinese inside shows as one row, `transcriptRows`; 拼 / EN chips hide the pinyin / English
lines, remembered per device — `audio-lesson-transcript-pinyin-v1` / `-english-v1`, Lab `AudioLessonPrefs`), **word chips** in
the transcript (every format: the Chinese of each row — and the Chinese inside an English narration row — is word chips made on
the device by the deterministic segmenter, docs/LANGUAGE_EXPLORER.md "Word chips without an LLM": web `components/audioLessons/TranscriptLine.tsx`
over the chat's `ChatWordsText`, Lab `TranscriptRowView` over `ChineseWords` + `DeviceWords`; a word opens the language
explorer's Word view (source `audio_lesson`), a word already in a deck has the quieter underline; a tap anywhere else on the row
still seeks, a word tap never does; layout unchanged — no per-word pinyin, the row's own pinyin line follows 拼; until the word
lists load the row is its plain text), the word list,
Media Session (lock screen / headphones: play, pause, ±10 s, back / next a section, seek — see "Feedback while
listening"), ⏪ Back a section / 😵 Too hard under the controls. The page must
stay open: the web player stops when you navigate away.

## The player (Lab app)

`android-lab/…/ui/audiolessons/` + `data/audiolessons/`: the same list, form and player, built for
the train and for bed. The lesson plays in `AudioLessonService`, a Media3 `MediaSessionService`
around ExoPlayer, so it carries on with the screen off and the app closed: a media notification
and lock-screen controls (play / pause, previous / next = a SECTION via `SectionPlayer` and 🚩 Too hard —
see "Feedback while listening"; the in-app ⏮ ⏭ are chapters, "previous" within 3 s of a chapter's start
goes one further back), headphone buttons, audio focus,
pause when headphones are unplugged. The sleep timer (fade over the last 30 s, then pause; or the
end of the chapter) and the remembered position run in the service's `AudioLessonEngine`, not the
screen. Speed uses `PlaybackParameters(speed, pitch = 1)`. MP3s are kept under
`files/audio-lessons/<id>-<audio_version>.mp3` (old versions deleted) and the sync saves every
ready lesson, so they play offline without being opened first; seeking uses ExoPlayer's MP3 index
seeking so chapter / transcript taps land exactly. The player's pure helpers are ported to
`core/…/AudioLessonTimeline.kt` and parity-tested (`android-lab/parity/fixtures/audio-lesson.ts`).

## Cost per lesson

`usage_json` / `get_audio_lesson.usage`: Claude tokens (input incl. cache writes, output, cache reads),
rounds, Claude's cost at list price ($4 / $20 per M), TTS characters per language and distinct clips,
the providers used. Typical (estimates): a 12-minute dialogue ≈ 60–80 distinct clips, ~1.5k Chinese +
~2.5k English characters; a 20-minute sleep lesson (7 words) ≈ 120 clips, ~2.5–3.5k Chinese + ~1k English characters. Azure
neural TTS is ~$16 per M characters (F0: 0.5 M free a month) → well under $0.10; Claude (3–5 rounds
with adaptive thinking) ≈ $0.10–0.40. Time is bound by the TTS rate: Azure F0 = 15 clips/min shared
with the audio backfill → roughly 5–15 minutes per lesson.

## Tests

- Lesson clips: `worker/src/services/__tests__/recorded-clip.test.ts` (WebM / Ogg Opus packets and their times, the TOC sample
  count, the WebAssembly decoder at 24 kHz on a 440 Hz tone, levelling + fades, a lesson-format MP3 out, mp4 / empty / reversed
  refused — the fixtures `services/__tests__/fixtures/tone-440hz-3s.webm|ogg` are ffmpeg-made tones, nobody's voice);
  `routes/__tests__/composed-audio-lessons.test.ts` "clip blocks" (the dry run finds his own / the tutor's piece and shows the
  line said there; no source, no recording, across a piece end, someone else's lesson, Safari mp4 refused; the job cuts the
  clip once though played twice, TTS never sees it, the MP3 is valid, the transcript + podcast cue carry the label; a
  recording gone fails with a reason); `shared/audio-lesson/composed.test.ts` "clip" (compile with / without a resolution,
  preview rows, speechKey, validateScript, no TTS); MCP `lesson-recap.test.ts` (`times`), `audio-lessons.test.ts` (the
  clip line); web `TranscriptLine.test.tsx`; E2E `audio-lessons.spec.ts` "a composed lesson with a clip of his own voice"
  (the real worker in workerd: seeded pieces → dry run → made → cut → the player's 🎙 row); Lab `AudioLessonParityTest`
  (the clip row case).

- `shared/audio-lesson/dialogue-tones.test.ts`: the dialogue tones — joined pinyin split by the characters' readings
  (dǎrǎo), neutral syllables (任务 / 觉得 / 姐姐), sandhi within a stretch (你好, 少放点, a comma), 一 / 不 (written or not,
  看一看), a polyphone (银行, 暖和), tone numbers → pinyin-pro, erhua → none; the spoken vs shown lines, English pieces
  without Chinese or pinyin, the lesson-wide skip and the per-point cap; the compile order (word ×2 → tones →
  explanation), the clip reuse and pauses, the sample's 一个, the slower rates; the transcript rows (the word row
  stays the word). Worker `audio-lesson-job.test.ts`: the dialogue rates per provider and the Azure voices; the learner's part in their voice gender (male → the traveller marked `learner` is the man, Yunyang, the driver the woman; no learner marked → sent back once; female; other / not set → unchanged; `applyLearnerGender` swaps; at most one learner).

- `shared/audio-lesson/story.test.ts`: the splitter (sentence ends and their runs, closing quotes, never inside quotes, unclosed
  quotes, long sentences at commas / hard, speaker labels Latin / Han / "他说：", a lone label line, no merging across turns,
  short sentences merged — also across narration lines, headings, asides / list markers / symbols / English lines dropped,
  CRLF), the compile order (×3 at 0.5 with 2 s, the English, 2 s, ×2 more, 2.5 s; one clip per chunk; the pinyin / English on
  the first only; voices; a third speaker; chapters per heading / every 10; the transcript rows "×3 +2" with the English joined,
  their timing and the current line through the repeats), the 90-minute cut + notice (still ~1,500 characters), the
  forms' estimate (calibrated within 20 % of the compiled script), `validateStoryPlan`, `pickAudioLessonInput` (story), format
  info + music default.
- `worker/…/__tests__/audio-lesson-story.test.ts`: the job on real SQLite with a mocked translation and voices — one batch, the
  一 / 不 rule over Claude's pinyin, 10 distinct clips for 5 chunks, the chapters / transcript / usage; a long text in batches of 30
  with a deadline in the middle → re-enqueue → resume without translating again, the cut noted; no Chinese → failed; a throwing
  translation → failed, Retry translates again; the slowest provider rates; the translation call's shape and its check.
- `worker/…/__tests__/audio-lesson-rerender.test.ts`: `cutClips` gives back every clip exactly and refuses a timeline / file that
  doesn't match; a layout-1 lesson re-rendered from its own file (nothing spoken, same id / title / dates, new version, old file
  gone, the new file byte-for-byte the new script's render, "×3 +2" rows), again → `up_to_date`; dialogue / unfinished / missing
  lessons untouched; a clip not in the file made with the pinned provider, a paused provider → the lesson left as it was; a
  truncated file → left as it was; the dry run / queueing lists only ready layout-1 stories and the cron's one-time run fires once;
  the job compiles a layout-1 script again before rendering.
- `shared/audio-lesson/characters.test.ts`: the picker (known words first — mature, then frequent; common words within
  the rank limit and with the word's reading; other reading; new vs met-only-in-a-sentence; never the word itself;
  one step for a one-character word / 姐姐), `char_notes` validation against the facts (invented / unquoted-in-facts
  words, "学过" for common words, "新字" for a known one, a new character naming words), `stampCharNotes`, the compile
  order (tone → its line → next character → meaning; the app's new-character line), and the wordings (4–6 per pool,
  every one Chinese-only / short / closed, deterministic, never the same twice in a row in a compiled lesson).
- `shared/audio-lesson/audio-lesson.test.ts`: compile (three plays, line by line ×3 + the English + once more with its pauses and one clip per line, ×3 repeats, the sleep word order a–e, the short
  intro pauses, the translations after each triplet, voices and rates, source text), plan validation (5–8 meaning
  sentences, no repeats / origins, a spoken English translation per sentence), timeline, transcript rows (×3, the
  translation joined), the music rules, player helpers; character tones (导航 / 任务 /
  你好 / 一样 / 不是 / 姐姐 / 银行 lines, their place and pauses, the transcript's pinyin, `char_tones` validation).
- `worker/…/__tests__/audio-lesson-mp3.test.ts`: frame parsing (tags, Xing, junk), format check,
  silence, assembly (frame boundaries, durations, the Xing header + TOC).
- `worker/…/__tests__/audio-lesson-job.test.ts`: the character facts from cards + a fake `CHAR_DICT` (`makeCharLinks`),
  `check_known_words` carrying them and a refusal naming them; the sleep rates per provider (`lessonClipRate`), the word target
  and length limit, the prompt's order; the whole job on real SQLite with a mocked model and
  voices — a repair round, a rate-limit wait → re-enqueue → resume without remaking clips, rendering,
  parts deleted, provider pinning, failure + Retry, the nudge.
- `worker/src/routes/__tests__/podcast-feed.test.ts`: feed XML well-formed with one item per ready lesson,
  token scope (wrong / malformed / other user's lesson → 404), reset and turn off invalidate feed + files,
  Range / HEAD / 416, the token never in a log line, rate limit.
- `mcp-server/src/tools/audio-lessons.test.ts` (incl. format story: the enum, the when-to-use description, chunks + notice
  passed back); `e2e/tests/audio-lessons.spec.ts` (a story lesson from a pasted conversation: no length slider, the estimate,
  in the list with 📖, the player's header, one row ×3 per line with the speaker, pinyin and English, 拼 / EN, tap to seek, the
  heading as chapter, music on; E2E_TEST_MODE: fake
  model = the sample plans, fake voices = silent lesson-format clips; make → play → chapters →
  transcript (×3 rows with the translation) → music on by default for sleep, plays / pauses with the lesson,
volume, off remembered, off for dialogue → sleep timer → offline, music included). Lab: `LessonMusicTest` (the music
starts / stops with playback, the fade, the toggle), `AudioLessonParityTest` (rows + music rules), screenshots
`audio-lessons-17-player-sleep-music` / `18-player-dialogue-music-off`, `AudioLessonStoryTest` (the create screen offers Story with
its paste box and estimate and no length slider; the player's header, ×3 rows, 拼 / EN), screenshots `audio-lessons-19…22` (story
form, cut notice, player, no pinyin); transcript word chips: `frontend/src/components/audioLessons/TranscriptLine.test.tsx` (chips render with
the row's pinyin / English / ×N unchanged, a word tap opens the explorer and does not seek, a tap elsewhere seeks, an English row
chips only its Chinese), Lab `AudioLessonTranscriptWordsTest` + screenshots `audio-transcript-words-*`.

## Lessons from the first attempt (June 2026, removed in #321)

It joined MiniMax clips (32 kHz MPEG-1) and Google clips (24 kHz MPEG-2) byte for byte — a file whose
sample rate changes mid-stream, which players mis-time or cut — with no pauses at all, built lessons
from a deck's word list with Haiku, fired 8 TTS calls at once with no rate limiter, and had no
chapters, no offline player and no notion of what the learner already knew.

## Feedback while listening

Jerome listens walking or on the train with the phone locked, and Claude tunes the next lesson to his
level, so every lesson takes one-tap feedback that never needs the screen:

- **A section** is one transcript row as the player shows it (`transcriptRows`): a sentence with its
  repeats ("×3 +2"), a sleep word with its repeats, an English narration with the Chinese inside it, a
  composed lesson's line with its repeats (the same `transcriptRows` fold) — the unit "say that again" means. Shorter (a single clip) would make back land mid-repeat; longer (a chapter)
  would throw away minutes.
- **Back a section** (`backSectionTarget`, shared/audio-lesson/feedback.ts): the row playing from its start
  (`again`); when that row started less than **2 s of listening** ago (`BACK_SECTION_GRACE_MS`, scaled by the
  playback speed — 1.5 s of audio at 0.75×), the row before (`back_section`) — you pressed because of what
  you just heard. Before the first row: the start; no transcript: the previous chapter, nothing recorded.
- **Next section** (`nextSectionTarget`): the next row (`skip` — many skips read as "too easy").
- **Too hard**: noted where the audio is; playing carries on. The same 2 s decide which row it is about
  (`flaggedRowIndex`: within 2 s of a row's start → the row before).

**Lab app (the main target).** The media notification and the lock screen (`AudioLessonService`, Media3):
⏮ = back a section, ⏯, ⏭ = next section, and a custom **🚩 Too hard** button (a session command; the flag
fills in — "Noted — too hard" — for 2.5 s, with a haptic, since the lock screen can't show a toast).
Previous / next USED to be chapters; on the lock screen they step sections now (the in-app ⏮ ⏭ stay chapters).
A headset's previous / next buttons do the same (Android routes them to the session). One custom action only,
so the compact view stays clear — "again" needs no button: ⏮ more than 2 s into a line replays it. The player
screen has the same two under its controls (⏪ Back a section · 😵 Too hard, "Noted — too hard: 他很累。").
Where a press came from (`where`): `headset` (a media-button event outside the notification), `lock_screen` /
`notification` (system media controls, told apart by the keyguard), `player`. Best effort: Android doesn't
say which surface sent a command.

**Web.** The browser has no custom lock-screen actions: Media Session `previoustrack` / `nexttrack` step
sections (recorded as `lock_screen` while the page is hidden, else `notification`), `seekbackward` /
`seekforward` stay ±10 s, and **😵 Too hard** + **⏪ Back a section** are buttons under the player's controls
(`components/audioLessons/FeedbackBar.tsx`). The page must stay open (see Known limitations).

**Events** (offline-first): `{ id (client), audio_lesson_id, kind: too_hard | again | back_section | skip,
where, position_ms, chapter_index, row_index, row, previous_row ({ index, start_ms, text, pinyin?, english? }
of the row playing and the one before — reaction lag), speed, audio_version, created_at }` (`buildFeedbackEvent`).
Web: own IndexedDB `audio-lesson-feedback` (`services/audioLessonFeedback.ts`), posted at once when online and by
every sync (`flushAudioLessonFeedback`; kept, marked uploaded, for the transcript's 😵). Lab: the Outbox (kind
`audio-lesson-feedback`, one event per item, id = the event id) + JsonCache `audio-lessons/feedback/<id>` (rows
marked too hard → 😵 on the transcript). Rules ported to `core/…/AudioLessonFeedback.kt`, parity-tested
(`parity/fixtures/audio-lesson-feedback.ts`).

**Server** (`routes/audio-lesson-feedback.ts`, `services/audio-lesson-feedback.ts`, table `audio_lesson_feedback`,
migration 0157; no model call, so no cost guard):
- `POST /api/audio-lessons/:id/feedback { events }` (≤ 100) → `{ accepted, stored, rejected }` — the caller's own
  lesson (404 otherwise), idempotent by event id, checked by `pickFeedbackEvent`; deleting the lesson deletes them.
- `GET /api/me/audio-lesson-feedback?lesson_id=&since=&limit=` → `{ lessons: [{ lesson, events, summary }], cursor, more }`
  — per lesson (newest press first), events oldest first, `summary` = `summarizeLessonFeedback` (counts, the rows
  he reacted to ranked — too hard counts double —, the furthest press, one line "Too hard ×2 · went back ×1 —
  hardest: 他很累。 (too hard ×2, replayed ×1)").

**MCP** `get_audio_lesson_feedback { lesson_id?, since?, events?: none | recent | all, max_lessons? }`
(`mcp-server/src/tools/audio-lesson-feedback.ts`): per lesson the title, format, minutes, `listened_to_the_end`,
`furthest_press_at`, the summary line, counts, `hardest_lines` (time, text, pinyin, English, too_hard / replayed /
skipped) and the presses (when, at, what, from, the line playing and the one before). Analytics:
`audio_lesson.too_hard { format, where }`, `audio_lesson.back_section { format, where, kind }`,
`audio_lesson.next_section { format, where }`, `server.audio_lesson_feedback`.

## Known limitations

- The web player must stay on screen; for background playback with the screen off use the Lab app.
- Pinned provider + rate limits: with MiniMax out of credit and Azure F0 shared with the backfill, a
  lesson takes minutes.
- `analyseText` is a greedy match, not a word segmenter; Claude makes the final call.
- No URL input yet (paste the text).
- Lesson clips: only WebM / Ogg Opus recording pieces (not Safari's mp4), and one piece per clip.
- Story: a lesson is at most ~90 minutes (~1,500 characters); a longer text needs several lessons (the first part is made, the
  notice says so).

## Code map & API (moved from CLAUDE.md, Nov 2026)

The agent-facing detail that used to live in CLAUDE.md: where the code is, the endpoints, the rules each
part follows. CLAUDE.md keeps only the cross-cutting rules and points here.

### Audio lessons (`worker/src/routes/audio-lessons.ts`, `services/audio-lessons/`, page at `/audio-lessons`; read docs/AUDIO_LESSONS.md)
Agent-written listening lessons rendered to ONE MP3 each. **dialogue** = English host + a Chinese dialogue
played three times, line by line, then the new words / structures; **sleep** = Chinese, very slow:
the new words of a pasted text, per word: "这是一个新词。我说三遍。" + the word ×3 (short pauses), each character's tone
(`char_tones`) + its characters (`characters_zh`), what it MEANS in 5–8 short comprehensible-input sentences
(`meaning_zh`), ONE English recap line in a calm English voice ("The word was 银行: bank, as in …" — `recap_en`, voice
role `recap`), then three sentences each ×3, its English translation (recap voice), then ×2 more (layout 2 `SLEEP_LAYOUT`, Nov 2026; transcript "×3 +2"; ready layout-1 sleep lessons are re-rendered from their own MP3 by the same `rerender.ts` — `upgradeSleepScript`, no TTS; cron once `sleep_rerender_layout_2`); **story** ("Listen &
repeat a story", `shared/audio-lesson/story.ts`, worker `services/audio-lessons/story.ts`) = a pasted longer story or
conversation split BY CODE (`splitStoryText`: after 。！？!?…, at line breaks / speaker turns, never inside quotes; labels
"A：" / "明慧：" off the spoken text and onto two voices `speaker_a` / `speaker_b`, narration in the app voice `teacher`;
`# …` / 第一章 headings = chapters, else a chapter every 10 chunks; a short sentence merged into the next, ~8–40
characters a chunk), each chunk said ×3 at the slowest rate with 2 s after each, then its English once (recap voice),
2 s, then the Chinese ×2 more, 2.5 s (layout 2, `STORY_LAYOUT`; transcript "×3 +2"; ready layout-1 stories are re-rendered
from their own MP3 — no translation / TTS — by `services/audio-lessons/rerender.ts`, queued once by the cron after deploy and by
admin `POST /api/admin/audio-lessons/rerender` = MCP `audio_lessons_rerender`; new audio version); Claude only TRANSLATES (`structuredCall`, Sonnet, forced tool, thinking off, 30 chunks a call, checkpointed in
`agent_transcript`; pinyin through `applyYiBuToneChanges`) — the Chinese is never rewritten; ≤ 6,000 characters pasted,
≤ 90 minutes / 120 chunks made (~1,500 characters; `fitStoryChunks`; the rest is left out and `notice` says so); no `target_minutes`. The sleep
voice (and any Chinese at app rate 0.5, i.e. a story's chunks) runs at each provider's slowest natural rate
(`SLEEP_ZH_PROVIDER_RATE`: MiniMax 0.5, Azure 0.6, Google 0.6). Both players mix a
soft procedural music loop under the lesson (`shared/audio-lesson/music.ts`; CC0, made by
`scripts/audio/generate-lesson-music.mjs` → `frontend/public/audio/lesson-music-v1.mp3` + Lab `res/raw/lesson_music.mp3`;
🎵 toggle + volume, on for sleep and story / off for dialogue); the MP3 and the podcast feed stay speech-only. The players'
transcript has 拼 / EN toggles (remembered per device) and its Chinese is word chips from the device segmenter (a word → the language explorer; a tap elsewhere on the row seeks).
Claude Opus 5.5 (`agent.ts`, tools `check_known_words` + `submit_lesson`, transcript checkpointed) writes a
PLAN; `shared/audio-lesson/compile.ts` makes the speech/pause SCRIPT; each distinct clip goes through
`callProviderTTS` (`synth.ts`; Chinese in the stored order with the first provider PINNED per lesson,
English Azure → Google; all clips 24 kHz mono MP3); `mp3.ts` joins frames + generated silence + one Xing
header in the Worker. Queue `audio-lesson-queue` (re-enqueues on rate limits / after 4 min). R2
`audio-lessons/` (person-made). Web player: offline (Cache API), chapters, ±10 s, speed, transcript,
sleep timer, Media Session. MCP `create_audio_lesson` / `get_audio_lesson` / `list_audio_lessons` / `get_audio_lesson_feed`.
**composed** (Nov 2026, "Composed lessons" above) = a plan of BLOCKS an agent writes through the MCP (`compose_audio_lesson`,
dry run first; `shared/audio-lesson/composed.ts` — chapter / zh / en / pause / sequence + the macros drill / word_focus /
structure / exchange / retell / recall, `clip` (real audio from the recorded lesson) and `say` (the learner's turn — hands-free "Say it back": the player stops, listens, checks, dings)), compiled deterministically into the same script — no Claude call on
the server; `source: { lesson_id }` labels it "Recap of the 21 Nov lesson"; the material comes from `GET /api/calls/:id/recap`
(MCP `list_my_lessons` / `get_lesson_for_recap`).
- `GET|POST /api/audio-lessons` (POST `{ format: dialogue|sleep|story, … }` → 202 `{ lesson, notice?, chunks? }`), `GET|DELETE /api/audio-lessons/:id` (a story's detail carries `notice`), `GET /api/audio-lessons/:id/audio`, `POST /api/audio-lessons/:id/retry`
- **Private podcast feed** (`routes/podcast.ts`, `services/podcast-feed.ts`, docs/AUDIO_LESSONS.md "Podcast feed"): public,
  mounted BEFORE the auth middleware — `GET /api/podcast/:token/feed.xml` (RSS 2.0 + iTunes + `podcast:chapters`, one item
  per ready lesson), `GET /api/podcast/:token/lessons/:id/:version/audio.mp3` (Range → 206, HEAD, 416),
  `…/lessons/:id/chapters.json`, `…/lessons/:id/:version/transcript.vtt|srt|json` (`<podcast:transcript>`, one cue per
  transcript row: hanzi / pinyin / English, a dialogue's speaker); each item's `content:encoded` = the whole transcript by
  chapter (hanzi / pinyin / English; repeated listens point back; ~3 MB feed budget, then short notes), `description` =
  the first ~4,000 characters (`services/podcast-transcript.ts`, docs/AUDIO_LESSONS.md "Transcripts in podcast apps"); the token (32 random bytes) is the only credential and grants that user's lessons only;
  stored as SHA-256 (lookup) + AES-GCM (key from `SESSION_SECRET`, so Settings shows it again); wrong / reset token = 404;
  rate-limited (`PODCAST_RATE_LIMITER` `[[ratelimits]]`, 120/min per token, per IP for unknown tokens); never logged (the
  request log carries the route pattern). Signed in: `GET /api/me/podcast-feed` (made on first use), `POST …/reset`,
  `DELETE` (off). Settings → "🎧 Audio lessons · Podcast feed" (`components/settings/PodcastFeedSection.tsx`; Lab
  `ui/audiolessons/PodcastFeed.kt`, also a sheet from the Audio lessons screen). Artwork `frontend/public/podcast-artwork.jpg`.
