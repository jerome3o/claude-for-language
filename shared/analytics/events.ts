/**
 * The usage-event catalogue (docs/ANALYTICS.md): every event the apps and the
 * server may record, with the props each one may carry. ONE list for the web
 * app, the Lab app (android-lab/core/…/analytics/AnalyticsEvents.kt, parity-
 * tested against this file) and the worker (POST /api/analytics/events drops
 * names it does not know).
 *
 * Adding an event = one line here (+ the Kotlin mirror) and one `track(...)`
 * call where it happens.
 *
 * PRIVACY RULE: props are ids, enums, counts, durations and booleans ONLY.
 * Never message text, card content, typed answers, recordings, transcripts,
 * tokens, URLs or e-mail addresses. `sanitizeProps` (privacy.ts) enforces it:
 * a key not listed for the event is dropped, and so is any string value that is
 * not a short id / enum token.
 */

export type AnalyticsArea =
  | 'app'
  | 'study'
  | 'homework'
  | 'chat'
  | 'calls'
  | 'tutor'
  | 'readers'
  | 'quests'
  | 'picture_hunt'
  | 'dates'
  | 'tone_ear'
  | 'idioms'
  | 'meme_review'
  | 'clips'
  | 'vr'
  | 'phone'
  | 'conversation'
  | 'lessons'
  | 'coach'
  | 'decks'
  | 'add'
  | 'settings'
  | 'feedback'
  | 'notifications'
  | 'errors'
  | 'auth'
  | 'es'
  | 'server';

export interface AnalyticsEventDef {
  area: AnalyticsArea;
  /** What it means, for the docs and the MCP tools. */
  description: string;
  /** The only prop keys this event may carry (privacy rule above). */
  props: readonly string[];
  /** Written by the worker, never sent by a client. */
  server?: boolean;
  /**
   * This event is the OLD way of doing something; the named event is the new
   * one. feature_adoption reports any use of it as "old path still in use".
   */
  replacedBy?: string;
}

const e = (
  area: AnalyticsArea,
  description: string,
  props: readonly string[] = [],
  extra: Pick<AnalyticsEventDef, 'server' | 'replacedBy'> = {}
): AnalyticsEventDef => ({ area, description, props, ...extra });

export const ANALYTICS_EVENTS = {
  // ── app ────────────────────────────────────────────────────────────────
  'app.open': e('app', 'The app was opened or came back after 30 min away (a new analytics session).', ['install_kind']),
  'app.screen_view': e('app', 'Left a screen; `screen` is the route pattern, duration_ms the time on it.', ['duration_ms', 'from']),
  'app.update_applied': e('app', 'A new app version was installed / reloaded.', []),
  'voice.take_lock_stop': e('app', 'A voice take stopped by the take lock (shared/voice/takeLock.ts): via = footer — the "■ Stop recording" the primary action became | leave — ✕ while recording | back — the back gesture while recording | advance — something tried to move on mid-take; screen = lesson | lesson_preview.', ['via', 'screen']),
  'voice_input.used': e('app', 'A voice-first text box (say it, or type it) settled one answer or take (surface = where: lesson_translate | lesson_dictation | coach | chat | …; outcome = submitted — said and submitted as heard | edit — ✏️ Edit put the transcript in the box | edited — an edited transcript submitted | typed — a typed answer submitted | retaken — 🔁 Retry | failed | empty | cancelled; via = live | upload | none; live_error as in study.take_transcribed; speech_ms = how long the mic was open; ms = stop → transcript; blocked = why speaking was off when typed: none | offline | denied | no_mic | unsupported | mic_error).', ['surface', 'outcome', 'via', 'live_error', 'speech_ms', 'ms', 'blocked']),

  // ── study ──────────────────────────────────────────────────────────────
  'study.session_start': e('study', 'Opened Study with cards to do.', ['scope', 'due', 'new_cards', 'offline']),
  'study.session_end': e('study', 'Left Study (or emptied the queue).', ['reviews', 'duration_ms', 'reason']),
  'study.card_rated': e('study', 'Rated a card.', ['rating', 'card_type', 'queue', 'time_ms', 'recorded', 'multiple_choice']),
  'study.mc_fallback': e('study', 'A typing card meant to offer multiple choice fell back to typing: reason = timeout (no options within 8 s) | error (the request failed) | empty (no usable options) | offline (no connection and none cached); card_type.', ['reason', 'card_type']),
  'study.ask_claude': e('study', 'Asked Claude about the card on screen (language = what the answer was asked in: zh | en; quick = a quick-question chip; via = thread when asked in the card\'s Claude thread — the sheet since Nov 2026).', ['card_type', 'language', 'quick', 'via']),
  'study.ask_claude_language': e('study', 'Changed what Ask Claude answers in (中文 / English) — from Settings or the Ask Claude sheet header.', ['language', 'source']),
  'study.ask_claude_tool': e('study', 'Used a learning tool on an Ask Claude message: a word chip, a long-press menu item, the coach chip (role = mine | claude).', ['action', 'role']),
  'study.ask_claude_listening': e('study', 'Switched Ask Claude 🎧 Listen first on / off (Claude\'s Chinese answers arrive hidden) — from the sheet header or Settings.', ['on', 'source']),
  'study.ask_claude_listen_play': e('study', 'Ask Claude 🎧: a hidden answer played (auto = by itself when it arrived; slow = the 0.75× chip).', ['auto', 'slow']),
  'study.ask_claude_listen_reveal': e('study', 'Ask Claude 🎧: held (or 👁) a hidden answer to reveal its text.', []),
  'study.edit_card': e('study', 'Opened Edit card from a study card.', []),
  'study.flag_card': e('study', 'Flagged a card for the tutor.', []),
  'study.sentence_coach': e('study', 'Opened the Sentence coach from a study card.', []),
  'study.write_it': e('study', 'Opened stroke-order practice (Write it).', []),
  'progress.known_mode': e('study', 'Switched the Progress page\'s Characters & words chart between Total and Per week (mode = total | rate; remembered per device).', ['mode']),
  'study.take_transcribed': e('study', 'A pronunciation take got its "You said" (via = live | upload | failed | offline; live_error = why the live Soniox stream gave nothing: none | timeout | soniox_<code> | closed | empty | socket | no_session | aborted; ms = Stop → result; where = homework when the card was a homework pass word, absent in Study).', ['via', 'live_error', 'ms', 'where']),
  'study.answer_spoken': e('study', 'Said the answer of a typing card with the 🎤 button (result = submitted | filled — ✏️ Edit put it in the box | retaken — 🔁 Retry on the review | failed | empty | cancelled; via = live | upload | none; live_error as in study.take_transcribed; speech_ms = how long the mic was open; ms = stop → transcript; auto_submit = "Skip the review" switch on; retry = a "🎤 Say it again" from the answer side; reviewed = the take went through the review step; edited = ✏️ Edit on the review; practice = "🎤 Say it" practice after 👁 Show answer with no attempt — never the card’s answer; where = homework on a homework pass word).', ['card_type', 'result', 'via', 'live_error', 'speech_ms', 'ms', 'auto_submit', 'retry', 'reviewed', 'edited', 'practice', 'where']),
  'study.production_sentence_pick': e('study', 'Tapped one of the English example sentences under "Or say a sentence:" on a meaning → hanzi card\'s question (docs/STUDY_SESSION.md "Or say a sentence"): action = select (the 🎤 now records his Chinese for it) | clear (tapped again); index = its place (0, 1); source = card (the card\'s own sentence) | set; offered = how many were offered; where = homework on a homework pass word.', ['action', 'index', 'source', 'offered', 'where']),
  'study.production_sentence_said': e('study', 'A spoken answer on a meaning → hanzi card that offered English examples, or that used the word in a sentence: chosen = he had picked an example; result = sentence (the word used in a sentence: ✓ Used in a sentence + the instant read) | word (the word itself) | missed (no word); where = homework on a homework pass word.', ['chosen', 'result', 'where']),
  'study.sentence_practice': e('study', '🎤 Say it — the word or a sentence on a listening card\'s answer side (docs/STUDY_SESSION.md "Say it in a sentence (the listening card)"): a take settled — practice only, the card is never rated or changed. outcome = clean | flagged | unsure (a sentence with the word: Jev\'s instant read of it, a router — one of the note\'s example sentences said = clean) | word_right | word_close | word_wrong (the word said on its own: the spoken check against the card) | no_word (a longer take without the word) | failed (nothing transcribed / no read to be had); attempt_n = this take\'s number on this card this session; where = homework on a homework pass word.', ['card_type', 'outcome', 'attempt_n', 'where']),
  'study.answer_why_more': e('study', 'Tapped "Explain more ›" after an answer\'s one-line why (docs/STUDY_SESSION.md "Answer feedback: one line and a diff"; action = open — the check\'s tips / fix shown in place | close | ask — nothing on hand, Ask Claude about the answer | ask_fallback — the small "💬 Ask Claude" link when the check gave no reason; surface = where the answer sat).', ['surface', 'action']),
  'study.spoken_answer_checked': e('study', 'A spoken answer was checked on a typing card (verdict = exact | punctuation_only | equivalent | alternative | sound — a homophone | contains — said inside a sentence | close — other tones | wrong; retry = the answer of a "🎤 Say it again"; reviewed = submitted from the review step; practice = "🎤 Say it" practice after Show answer — shown as "You said" only, the rating untouched; where = homework on a homework pass word).', ['card_type', 'verdict', 'retry', 'reviewed', 'practice', 'where']),
  'study.tone_check': e('study', 'The tone check of a spoken answer settled (Settings → Study → "Tone check"; shared/pronunciation/toneCheck.ts): verdict = pass | tone — ✗ by a tone | sound — ✗ by a sound or a missed character | unchecked; reason (unchecked only) = offline | timeout | over_budget | busy | unsupported_audio | not_configured | nothing_heard | failed | not_fitting — the check was against another text than what he said; mode = fussy | normal; flagged_n / chars_n = characters flagged / checked; ms = end of the take → result; changed = it turned a ✓ from the transcript into ✗; practice = "🎤 Say it" practice; where = homework on a homework pass word).', ['card_type', 'verdict', 'reason', 'mode', 'flagged_n', 'chars_n', 'ms', 'changed', 'practice', 'where']),
  'study.tone_check_play': e('study', 'Played the reference clip from a tone-checked character in "You said" (issue = tone | sound | missing | ok).', ['card_type', 'issue', 'where']),
  'study.tone_check_detail': e('study', 'Tapped a tone-checked character in "You said" to see its numbers: score vs the line, consonant vs vowel / tone part (issue = tone | sound | missing | ok).', ['card_type', 'issue', 'where']),
  'study.you_said_coach': e('study', 'Tapped the round ✎ (Check in Coach) on the orange "You said · Contains the answer" box (✏️ Check until Oct 2026): the sentence said around the answer opens in the Sentence Coach (Check my sentence); source = read (a read card\'s take) | spoken (a typing card answered by speaking) | practice (🎤 Say it after Show answer); where = homework on a homework pass word.', ['card_type', 'source', 'where']),
  'study.you_said_play': e('study', 'Tapped ▶ on a read card\'s "You said" box, or on the compact "You said" row under a spoken answer / 🎤 Say it practice on a typing card: played the take it was transcribed from (where = homework on a homework pass word).', ['card_type', 'where']),
  'study.you_said_pinyin': e('study', 'Tapped what he said on a typing card\'s compact "You said" row (docs/STUDY_SESSION.md "You said against the target"): action = open (his own pinyin shown under it; the row\'s second line is the target — the answer or the picked example) | close; target = word | example; source = spoken | practice; where = homework on a homework pass word.', ['card_type', 'action', 'target', 'source', 'where']),
  'study.you_said_english': e('study', 'Tapped the EN chip on a "You said" box / row whose take is a sentence (docs/STUDY_SESSION.md "You said in English"): action = open (the English of what he said shown under it, remembered per device) | close; state = what the line showed at the tap — ready | loading | offline | failed; surface = read (a read card\'s box) | spoken (a typing card answered by speaking) | practice (🎤 Say it) | say_sentence (the listening card\'s 🎤 Say it) | sentence_round; where = homework on a homework pass word.', ['card_type', 'action', 'state', 'surface', 'where']),
  'study.deck_pill': e('study', 'Tapped the study card\'s 📚 deck pill (the deck name cut to one line): action = expand (the popover with the full name) | open_deck ("Open deck →" in it); where = homework (a homework pass word) | tutor_notes (practising tutor notes); unset = the study session.', ['action', 'where']),
  'study.char_sheet_open': e('study', 'Tapped a character on the card back: the character sheet (dictionary + words with it).', ['found', 'words']),
  'study.char_word_tap': e('study', 'Tapped a word in the character sheet\'s "Words with 字" list.', ['status', 'current']),
  'study.char_word_added': e('study', 'Added a word from the character sheet as a card.', []),
  'study.char_explain': e('study', '"More about 字" on the character sheet (short Claude explanation, cached for everyone).', []),
  // The language explorer (docs/LANGUAGE_EXPLORER.md): Character / Word views on a stack.
  'explorer.open': e('study', 'Opened the language explorer by tapping Chinese (source = where, kind = char / word).', ['source', 'kind']),
  'explorer.push': e('study', 'Tapped Chinese inside the explorer: another view pushed (kind = char / word, from = the view it was in).', ['kind', 'from', 'depth']),
  'explorer.more': e('study', '"More about this word" in the explorer\'s Word view.', ['kind']),
  'explorer.add_card': e('study', 'Added a word as a card from the explorer (kind = word — the Word view — or char — the Character view\'s "+ Add 字 as a card"; source_deck = it went straight into a source deck, deck_key = which: readers / chats / sentences / claude / explorer / practice).', ['kind', 'source_deck', 'deck_key']),
  'explorer.bump': e('study', '"⚡ Study it today" from the explorer (kind = word | char; just_added = right after "+ Add as card", before the new card synced to the device).', ['kind', 'just_added']),
  'explorer.card_variant_open': e('study', 'Tapped one of the word\'s card tiles (字 汉字 · EN English · 🔊 Audio) under "📚 You have this" in the explorer (kind = word | char; status = the tile\'s status, shared/decks/sibling-status.ts).', ['kind', 'card_type', 'status']),
  'explorer.card_variant_action': e('study', 'An action on one card of the word from the explorer\'s card tiles (action = bump — a card-level ⚡ Study it today — | unsuspend | wake).', ['kind', 'card_type', 'action']),
  'explorer.add_gloss': e('study', '"+ Add as card" with no meaning on the device: the gloss path was asked for one (kind = word | char; found = it gave a meaning).', ['kind', 'found']),
  'explorer.add_fill': e('study', '"+ Add as card" opened the fill sheet — the meaning to type (kind = word | char; reason = offline | no_meaning).', ['kind', 'reason']),
  'explorer.drill_start': e('study', 'Started a quick drill from the explorer (kind = char / word; practice only, no review events).', ['kind', 'items']),
  'explorer.drill_finish': e('study', 'Finished a quick drill from the explorer.', ['kind', 'items', 'correct', 'duration_ms']),
  'explorer.write': e('study', '"✍️ Write it" from the explorer\'s Character view.', []),
  'study.word_tag_open': e('study', 'Tapped a word tag (part of speech, register, measure word, HSK…) for its explanation (kind = pos | separable | transitivity | register | measure | hsk | frequency | spoken | trad | phrase; tag = its id, e.g. register:P; source = study | explorer | pass; tag_source = lexicon | ai — an AI-suggested ✨ pill).', ['kind', 'tag', 'source', 'tag_source']),
  'study.word_tag_word': e('study', 'Tapped Chinese inside a word tag\'s explanation sheet (a register note\'s "use 人品 in casual speech", a separable or measure-word example) → the language explorer (kind = the tag kind; tag_source = lexicon | ai; item = char | word; inside = the sheet was opened from inside the explorer).', ['kind', 'tag_source', 'item', 'inside']),
  'study.study_more': e('study', 'Pressed Study More (bonus new cards).', ['count']),
  'study.new_cards_paused': e('study', 'Home said "New cards paused" — today\'s review load is over the account\'s "Pause new cards on heavy days" limit (once a local day; load = reviews due today, limit = the setting).', ['load', 'limit']),
  'study.celebration': e('study', "Emptied today's queue (the once-a-day celebration).", ['reviews', 'active_ms']),
  'study.long_term_toggle': e('study', '"Add to my long-term review" switched for a word.', ['value']),
  'study.sentence_reveal': e('study', 'Tapped an example sentence row open.', ['step']),
  'study.sentence_explain': e('study', '"What\'s going on here?" on an example sentence.', []),
  'study.sentence_practise': e('study', '🎤 on an example sentence row (practice only — no review, no recording kept): mode = read (said the sentence shown) | translate (English-first: said it in Chinese); result = right | close | wrong | failed | empty; via = local (judged on the device, homophones count) | claude (a translate take that wasn\'t the sentence, judged by the lesson answer check) | offline (no check to be had) | instant (a card\'s sentence row decided by a quiet Jev read — docs/STUDY_SESSION.md "Instant read first").', ['mode', 'result', 'via']),
  'study.sentence_gate': e('study', '"Get two sentences right before Good / Easy" (part of Hard mode): action = rated (a card rated while the gate applied) | blocked (a greyed Good / Easy tapped once — "Tap again to rate anyway") | unlocked (the last sentence needed was said right); unlocked = Good / Easy free at that moment; needed / got = sentences; card_type.', ['action', 'unlocked', 'needed', 'got', 'card_type']),
  'study.hard_mode': e('study', 'Hard mode (docs/STUDY_SESSION.md "Hard mode"): action = set (the setting changed; mode = off | red | all; where = header | settings; the ladder\'s own actions carry where = homework in the homework pass) | right (the question\'s own answer checked right) | miss (checked close / wrong; result) | retry (🔁 Try again) | give_up (👁 Show answer / Skip before a right answer — Good and Easy greyed) | next (on to the Sentence round or the answer); card_type; mode = the setting at that moment.', ['action', 'mode', 'where', 'result', 'card_type']),
  'study.hard_mode_override': e('study', 'Hard mode\'s greyed Good / Easy rated anyway (docs/STUDY_SESSION.md "Hard mode"): the second tap within 3 s of "Tap again to rate Good anyway" — rating = good | easy (got_it in the homework pass); reason = gave_up (he looked at the answer) | sentences (the round / gate not done); card_type.', ['rating', 'reason', 'card_type']),
  'study.rating_blocked_peek': e('study', 'A dimmed rating (Again / Hard / Good / Easy, or the homework pass\'s Not yet / Got it) tapped while the revealed card was turned back to its question (docs/STUDY_SESSION.md "Peek at the question"): nothing was rated — the card turned back to the answer instead. card_type; where = session | homework.', ['card_type', 'where']),
  'study.hard_mode_read_again': e('study', '🎤 Read it again on Hard mode\'s answer in place (after 👁 Show answer; docs/STUDY_SESSION.md "Hard mode") — practice only, the card stays a miss: result = right | close | wrong (the read card\'s rule) | failed (couldn\'t transcribe) | empty (heard nothing); tries = takes on this showing; via = live | upload | none; card_type; where = session | homework.', ['result', 'tries', 'via', 'card_type', 'where']),
  'study.sentence_round': e('study', 'The Sentence round between a card\'s question and its answer (Settings → Study, "Sentence round before the answer"): action = shown (the round opened) | right | miss (a take judged close / wrong) | retry (Try again) | say_again (🎤 Say it again on an exercise already right — never takes the right back) | skip (Skip to the answer, confirmed in "Skip this exercise?") | skip_cancel (Keep going in that confirm) | done (enough right, the answer opens unlocked); index = the exercise\'s place in the round (0–3); mode = read | translate | listen (Sentences by ear); got / needed = exercises right so far / to get right; after_reveal = a take (or 🔁 Try again) after he had seen the exercise\'s answer — it counts toward the round but is not written to the sentence practice history.', ['action', 'index', 'mode', 'got', 'needed', 'after_reveal']),
  'study.sentence_listen': e('study', 'Hard mode\'s "Sentences by ear" (Settings → Study, on by default): a listen exercise of the Sentence round — the clip only, the meaning given in English — judged. result = right | close | wrong; checked_by = claude (the lesson answer check as a meaning check, online) | exact (his English IS the sentence\'s English, no call) | self (offline / no English / no check: ✓ Got it · ✗ Missed it); input = spoken | edited | typed | none (👁 Show the answer before answering); replays = ▶ taps after the first play; slow = the 0.75× was used; fallback = the clip wouldn\'t play and it became a read exercise (result then empty); where = session | homework; retry = judged on a 🔁 Try again after the answer was shown (counts for the round, not the history). An answer said back in CHINESE heard right on the device is checked_by exact.', ['result', 'checked_by', 'input', 'replays', 'slow', 'fallback', 'where', 'retry']),
  'study.round_difference_shown': e('study', 'Hard mode held an answer that was RIGHT but not the model / expected answer on the page with "You said" vs the model answer instead of going on by itself (docs/STUDY_SESSION.md "Right, but said differently"): kind = question (the card\'s own answer) | translate (a Sentence round "Say it in Chinese" take); reason = acceptable | reworded | homophone | alternative; verdict = Claude\'s check (correct | acceptable) or the device\'s (sound | alternative); where = session | homework; held = it stopped the round / question going on by itself.', ['kind', 'reason', 'verdict', 'where', 'held']),
  'study.sentence_answer_check': e('study', 'Hard mode\'s check of a SENTENCE answer by Claude (docs/STUDY_SESSION.md "Sentence answers checked by Claude"): a meaning → hanzi card whose answer is a sentence, answered (typed / said) in a way the device didn\'t accept, checked by the lesson answer check on the question — verdict = correct | acceptable (counts as right) | almost (≈ Nearly) | wrong | offline | error (no check: the device\'s verdict stands); retry = how many answers were tried on this showing before this one (0 = the first); input = spoken | typed; cached = from the device or server cache; ms = the wait; card_type; where = session | homework.', ['verdict', 'retry', 'input', 'cached', 'ms', 'card_type', 'where']),
  'study.read_take_check': e('study', 'A read card\'s take (hanzi → meaning, two or more characters) the device judged ✗ Didn\'t match, checked by Claude as a read-aloud check (docs/STUDY_SESSION.md "Read takes checked by Claude"): verdict = correct (✓ Right) | acceptable / almost (≈ Close, e.g. a same-meaning word) | wrong (✗) | offline | error (no check: the device\'s verdict stands); retry = takes checked on this showing before this one; input = spoken; cached = from the device or server cache; ms = the wait; card_type; where = session | homework.', ['verdict', 'retry', 'input', 'cached', 'ms', 'card_type', 'where']),
  'study.sentence_hidden': e('study', '"Stop showing this sentence" on an example sentence (long-press / ⋯ in the Sentence round or the answer side\'s list): reason = weird | wrong | not_useful | too_rare; where = round | list. "Show again" = unhidden.', ['reason', 'where', 'unhidden']),
  'study.sentence_new_audio': e('study', '🔁 New audio in the long-press menu of an example sentence (docs/AUDIO.md "New audio on one sentence"): the clip made again by the first stored-clip provider, then played. outcome = ready (made and played) | busy (the voice is rate-limited — try again) | failed | offline (no connection, nothing asked) | limited (the hourly cap); where = list | round; ms = the wait.', ['outcome', 'where', 'ms']),
  'study.sentence_audio_pick': e('study', '🔁 New audio → pick a voice + speed for one example sentence (docs/AUDIO.md "Pick the voice and speed"): action = open | preview (the first take) | retry (↻ Try again) | use (✓ Use this) | close (left without using a take); outcome = ready | busy | failed | offline | limited | gone | changed; where = list | round; voice_index = the voice\'s place in the curated list (0 = the house voice); speed_pct = the generation speed × 100; takes = previews made so far; ms = the wait.', ['action', 'outcome', 'where', 'voice_index', 'speed_pct', 'takes', 'ms']),
  'study.listening_speed_step': e('study', 'The session end screen said "Audio is now N% of natural speech" ("Speed up slowly" moved the listening speed; shared/study/listeningSpeed.ts): target_pct = the new target.', ['target_pct']),
  'study.sentence_topup_requested': e('study', 'A word asked for more example sentences: fewer than four left in rotation (why = few) or fewer than six fresh ones — never practised — left (why = fresh), or the English → 汉字 card’s “Or say a sentence” had fewer than four English examples (why = production); count = sentences asked for; queued = asked now (false = waiting for a connection).', ['why', 'count', 'queued']),
  'study.listen_context': e('study', 'A listening card answered: its "Listen in context" question side — sentences played (incl. the auto-played first one), whether "Try the sentences first?" was shown, whether he chose "Play the word anyway"; real_played = 🎧 real rows played on it.', ['sentences_played', 'word_first_prompt_shown', 'played_word_anyway', 'real_played']),
  'study.listen_context_shown': e('study', 'A listening card\'s "Listen in context" question showed its sentences: how many, how many never heard there before (fresh), how many heard before; real = 🎧 real rows on top of them; flagged = rows with a word he has never had on a card (the "!" badge, shared/study/unseenWords.ts) (docs/STUDY_SESSION.md "Listen in context").', ['shown', 'fresh', 'heard_before', 'real', 'flagged']),
  'study.listen_more_sentences': e('study', '"+ More sentences" on a listening card\'s question side (sentences before / after).', ['before', 'after']),
  'study.tutor_note_practice': e('study', 'Practised cards from a tutor note.', ['count']),
  'study.tutor_model_play': e('study', "Played the tutor's model recording on a tutor note, or their own take beside it.", ['where', 'which']),
  'study.bump_added': e('study', '"⚡ Study it today": bumped cards the learner already had to the front of today\'s queue (card_types = how many card types of the note, 0 = the whole note; types = which, joined with / or whole; via = tap | long_press | right_click | keyboard — the "Hold ⚡ to choose the card" picker — | card — one card from ⋯).', ['source', 'count', 'already', 'card_types', 'types', 'via']),
  'study.bump_studied': e('study', 'Rated a card from the ⚡ bump pocket.', ['card_type', 'queue']),
  'study.bump_next': e('study', '"⚡ Study it today" during a session on a new word: its lead card was put next (apps before Nov 2026 — now a word just seen waits, shared/decks/fresh-cards.ts).', ['card_type', 'source'], { replacedBy: 'study.fresh_card_shown' }),
  'study.fresh_card_shown': e('study', 'A word that was FRESH (just bumped ⚡ / added — shared/decks/fresh-cards.ts) came up for the first time since: waited = other cards rated since (counted up to 8), why = gap (8 other cards) | time (5 min) | nothing_else (nothing else left).', ['waited', 'why', 'card_type']),
  'study.bump_cleared': e('study', 'Took a word out of the ⚡ bump pocket by hand (via = tap | picker — every card unticked in "Hold ⚡ to choose the card").', ['source', 'via']),
  'study.bump_picker_open': e('study', '"Hold ⚡ to choose the card": the card-type picker opened from a ⚡ Study-it-today button (via = long_press | right_click | keyboard; bumped = the word was in today already; words = how many notes).', ['source', 'via', 'bumped', 'words']),
  'study.other_card_types_open': e('study', 'Opened ⋯ → "Practise this word other ways…" on the study card (apps before Nov 2026 — now the ⋯ menu\'s other-card tiles).', ['from_type'], { replacedBy: 'study.sibling_open' }),
  'study.other_card_types': e('study', '"Practise this word other ways…": sent other card types of the word into today (a card-level ⚡ bump). types = the chosen card types joined with / (apps before Nov 2026).', ['types', 'from_type', 'count', 'early'], { replacedBy: 'study.sibling_action' }),
  'study.sibling_open': e('study', 'Tapped one of the word\'s other cards in the study card\'s ⋯ menu (shared/decks/sibling-status.ts; status = not_started | new_today | learning | due | review | known | suspended | snoozed | leech).', ['card_type', 'status']),
  'study.sibling_action': e('study', 'An action on one of the word\'s other cards from the ⋯ menu (action = bump | snooze | suspend | unsuspend | wake | forget | details).', ['card_type', 'action']),
  'study.up_next_added': e('study', '"Up next": put words the learner already has on the ordered list introduced first within the daily budget (source = up_next_page | search | deck | card_hub | explorer | reader_recap | chat_recap | mcp | tutor | other).', ['source', 'count', 'already']),
  'study.up_next_moved': e('study', 'Reordered the "Up next" list (how = drag | top | bottom | drop — a search result dragged into place).', ['how']),
  'study.up_next_removed': e('study', 'Took a word off the "Up next" list by hand (the card is kept).', ['source']),
  'card.suspend': e('study', 'Suspended cards — out of all study until unsuspended (scope = card | word; source = study | card_hub | held_list | mcp).', ['scope', 'count', 'source']),
  'card.unsuspend': e('study', 'Unsuspended cards (source = study | card_hub | held_list | deck | mcp).', ['count', 'source']),
  'card.snooze': e('study', 'Snoozed cards — "not today" (length = tomorrow | week | month; scope = card | word).', ['scope', 'length', 'count', 'source']),
  'card.wake': e('study', 'Woke snoozed cards now (source = card_hub | held_list | deck | mcp).', ['count', 'source']),
  'card.forget': e('study', 'Forgot cards — reset to new with a forget event (scope = card | word; undone = the Undo right after).', ['scope', 'count', 'source', 'undone']),
  'card.leech_open': e('study', 'Opened the "⚠ Missed N×" leech sheet on a card (lapses = how many times missed).', ['lapses', 'card_type']),
  'settings.bury_siblings': e('settings', 'Turned "Don\'t show a word\'s other card types on the same day" on or off.', ['on']),
  'settings.revision_box': e('settings', 'Settings → Study → "Revision a day" (docs/STUDY_SESSION.md "Today\'s revision"): minutes = 10 | 20 | 30, 0 = Off (a row per lesson\'s revision).', ['minutes']),
  'settings.skip_handwriting': e('settings', 'Turned "Skip handwriting exercises" on or off (Settings → Study, or a lesson row\'s menu: source = settings | row_menu | undo): write_handwriting left out of mini lessons, handwritten dictation typed.', ['on', 'source']),

  // ── homework (student side) ────────────────────────────────────────────
  'homework.pass_start': e('homework', 'Opened a homework pass.', ['kind', 'items']),
  'homework.pass_item': e('homework', 'Answered one word of a homework pass — on the study card, never an FSRS review (result = right — Got it | wrong — Not yet; card_type = the card shown; answered = how it was tried before the reveal: take — the read card\'s 🎤 recording | spoken — a typing card said aloud | typed | choice — multiple choice | none — Show answer straight away; suggested = what the answer side suggested: right | wrong | none; followed = the choice matched the suggestion; angle = 1 | 2 — the first angle of the word or its second (Hard mode, docs/HOMEWORK.md §3e); hard = the Hard mode ladder ran on this showing).', ['result', 'card_type', 'answered', 'suggested', 'followed', 'angle', 'hard']),
  'homework.pass_hard_mode': e('homework', 'Hard mode in the homework pass (docs/HOMEWORK.md §3e; its own per-device setting, default all): mode = off | red | all; where = pass (the mode a pass opened with) | header (changed with the pass\'s 🎯 chip) | settings (Settings → Study).', ['mode', 'where']),
  'homework.pass_angle': e('homework', 'A second angle in the homework pass (Hard mode, docs/HOMEWORK.md §3e): action = queued (a word got right on its first angle; card_type = the second angle\'s card type) | answered (the second angle answered; card_type = its card; result = right | wrong).', ['action', 'card_type', 'result']),
  'homework.pass_done': e('homework', 'Finished a homework pass.', ['kind', 'items']),
  'homework.pass_undo': e('homework', 'Took back the last Got it / Not yet in a homework pass with ↺ (an `undo` event; result = the answer undone: right | wrong; reopened = it had finished the pass).', ['result', 'reopened']),
  'homework.skipped': e('homework', '"Skip this homework" on a tutor\'s homework row (long-press / ⋯; docs/HOMEWORK.md §3d): a `skip` event — the tutor sees "Skipped by <student>" (kind = deck | lesson | reader | link; undo = taken back with Undo).', ['kind', 'undo']),
  'homework.self_set': e('homework', 'Self-set homework (docs/HOMEWORK.md "Self-set homework"): action = add ("📌 Add to my homework" on one of his own lessons / readers — POST /api/me/homework) | remove ("Remove from my homework" on a self-set row — a `skip` event) | undo (the remove taken back); kind = lesson | reader | deck; due_in = days from today to the due date picked (add); from = lessons_page | readers | home | homework.', ['action', 'kind', 'due_in', 'from']),

  // ── chat ───────────────────────────────────────────────────────────────
  'chat.open': e('chat', 'Opened a conversation with a person (is_ai = an old Claude practice chat — apps before Nov 2026; those open their Claude thread now: claude.thread_open context_kind practice).', ['is_ai', 'unread']),
  'chat.send': e('chat', 'Sent a message to a person (is_ai = into an old Claude practice chat — apps before Nov 2026; role-plays are Claude threads now: claude.message_send).', ['kind', 'is_ai', 'reply', 'offline']),
  'chat.menu_action': e('chat', 'Chose an item in the message menu (long-press / ⋯).', ['action', 'kind']),
  'chat.reaction': e('chat', 'Reacted to a message.', []),
  'chat.make_flashcards': e('chat', 'Saved cards with Make flashcards.', ['count', 'focus']),
  'chat.correction': e('chat', 'The tutor corrected a message.', []),
  'chat.check_draft': e('chat', 'Check my Chinese on the compose box.', []),
  'chat.forward': e('chat', 'Forwarded a message.', ['kind']),
  'chat.search': e('chat', 'Searched inside a conversation.', ['results']),
  'chat.person_link': e('chat', 'Opened the other person\'s page (or a part of it: lesson board, homework, flagged cards, tutor notes) from a chat: the header name or the ⋯ menu. Replaces the learner\'s Tutor tab.', ['link']),
  'chat.connection_requests_open': e('chat', 'Tapped Home\'s "🤝 … wants to be your tutor" line (connection requests waiting) → Tutors & connections.', ['count']),
  'chat.pinyin_toggle': e('chat', 'Switched the 拼 / EN reading aids of a conversation.', ['aid', 'on']),
  'chat.discuss': e('chat', 'Discuss with Claude on a message (the old discussion sheet — apps before Nov 2026).', [], { replacedBy: 'claude.discuss_open' }),
  'chat.listening_mode': e('chat', 'Listening mode switched for a conversation, or the default for new chats.', ['scope', 'on']),
  'chat.listening_play': e('chat', 'Listening mode: tapped a hidden message to hear it.', ['slow']),
  'chat.listening_part': e('chat', 'Listening mode: tapped a part of a hidden message (split at its pauses) or dragged along it.', ['how']),
  'chat.listening_reveal': e('chat', 'Listening mode: held a hidden message to reveal its text.', []),
  'chat.inbox_open': e('chat', 'Opened the Chats tab.', ['conversations', 'unread']),
  'chat.album_sent': e('chat', 'Sent several photos at once as one album.', ['count', 'offline']),
  'chat.album_viewer_open': e('chat', 'Opened a photo album in the full-screen viewer.', ['count', 'index']),
  'chat.system_action': e('chat', 'Tapped the button on a system message in the chat (Join, Open card…).', ['kind']),

  // ── calls ──────────────────────────────────────────────────────────────
  'call.start': e('calls', 'Started a video call.', ['solo']),
  'call.join': e('calls', 'Joined a call.', ['role']),
  'call.leave': e('calls', 'Left a call (it goes on).', ['duration_ms']),
  'call.end': e('calls', 'Ended a call for everyone.', ['duration_ms']),
  'call.board': e('calls', 'Opened a board tile (text / draw / chat).', ['tile']),
  'call.board_page': e('calls', 'Added / turned / followed a board page.', ['action']),
  'call.board_gloss': e('calls', 'Accepted a board tab-complete (direction = zh: pinyin + meaning after Chinese | en: Chinese + pinyin after English; via = tab | chip; source = server | local: the device’s own pinyin / dictionary meaning).', ['direction', 'via', 'source']),
  'call.board_gloss_lookup': e('calls', 'One board tab-complete lookup settled (outcome = server | cached | rate_limited | unavailable | failed | offline | backoff | superseded; status = HTTP status of a failure, 0 = none; ms = until the server answered / failed; shown = server | local | none).', ['direction', 'outcome', 'status', 'ms', 'shown']),
  'call.screen_share': e('calls', 'Started or stopped sharing the screen (sound = the share carries a tab or system sound).', ['on', 'sound']),
  'call.annotate': e('calls', 'Drew on a shared screen or material.', ['target']),
  'call.desktop_overlay': e('calls', 'Desktop app: the drawing overlay on the shared screen opened / closed (on), or drawing on the real screen was switched on / off (draw).', ['on', 'draw']),
  'call.material_present': e('calls', 'Presented a lesson material.', ['material_kind', 'pages']),
  'material.contents_open': e('calls', 'Opened a lesson material’s Contents (in a call or the material viewer).', ['where', 'source', 'entries']),
  'material.contents_jump': e('calls', 'Jumped to a section from a lesson material’s Contents.', ['where', 'source']),
  'call.activity_start': e('calls', 'Started an in-call activity (either person may; role = the starter’s side: tutor / student / solo; scene = arrange the room’s scene / book by phone’s venue).', ['activity_kind', 'role', 'scene']),
  'call.activity_check': e('calls', 'Arrange the room: pressed Check and got the score (round = 0-based; right / total = pieces in the right place; role = arranger | guide | solo).', ['activity_kind', 'scene', 'round', 'right', 'total', 'role']),
  'call.booking_confirm': e('calls', '📞 Book by phone: the staff confirmed a booking and both saw the check (venue = restaurant | hotel; round = 0-based call; right / total = details booked right; role = staff | solo).', ['venue', 'round', 'right', 'total', 'role']),
  'call.errand_done': e('calls', '🚕 / 🏨 Errands: a task was checked (Done) and both saw the check (venue = didi | hotel; round = 0-based task; right / total = details right on both forms; role = a | b | solo — the side of the device that pressed Done).', ['venue', 'round', 'right', 'total', 'role']),
  'call.numbers_round': e('calls', '🔢 Numbers: a timed round ended (sent once, by the typer’s device; level = small | hundreds | wan | price | phone | date; tried / right = numbers; solo = a test call).', ['level', 'tried', 'right', 'solo']),
  'call.haggle_end': e('calls', '💰 Haggling: a round ended on a deal or a walk-away (sent once, by the device whose action ended it; market = night_market | antiques; round = 0-based; outcome = deal | walk; stars = 0–3 (3 = at or under the aim); pct = how close to the vendor’s floor, 0–100; role = buyer | vendor | solo).', ['market', 'round', 'outcome', 'stars', 'pct', 'role']),
  'call.scenario_end': e('calls', '🎬 Scenario games: a game ended (the summary was reached; sent once, by the host’s device / the solo player). scenario = the game’s id (sc-…); rounds = rounds checked; right / total = fields right over them; stars = stars earned over them (0–3 a round); role = a | b | solo (the side of the sending device).', ['scenario', 'rounds', 'right', 'total', 'stars', 'role']),
  'call.bill_end': e('calls', '🧾 Paying the bill: the friend ended a round (round = 0-based situation; payer = a (the guest) | b (the friend) | aa; goal_met = it ended the way the guest’s card wanted; used / total = strategies pulled off in Chinese; role = friend | solo).', ['round', 'payer', 'goal_met', 'used', 'total', 'role']),
  'call.showme_end': e('calls', '👉 Show me: a level ended (sent once, by the device whose action ended it; round = 0-based level; right / total = prompts done right of the level; stars = 0–3; ended = all | stop (the clock or a player stopped it); role = caller | doer | solo).', ['round', 'right', 'total', 'stars', 'ended', 'role']),
  'call.twenty_end': e('calls', '❓ Twenty questions: a secret ended (sent once, by the device whose action ended it; round = 0-based; won = guessed; questions = questions used when guessed, else 0; stars = 0–3; how = typed | spoken | gave_up | out; role = guesser | answerer | solo).', ['round', 'won', 'questions', 'stars', 'how', 'role']),
  'call.shop_end': e('calls', '🛒 Shopkeeper: a trip was scored (✓ Done shopping; sent once, by the device that pressed it; round = 0-based; stars = 0–3; off = % off the first prices, 0–100; items = things bought; all = everything on the list within budget; role = buyer | seller | solo).', ['round', 'stars', 'off', 'items', 'all', 'role']),
  'call.draw_end': e('calls', '✏️ Draw what I say: a picture’s score was final (it moved on; sent once, by the describer’s device; round = 0-based; right / total = checklist items ticked right; role = describer | solo).', ['round', 'right', 'total', 'role']),
  'call.games_menu_open': e('calls', '🎲 Games menu: a category of in-call games was opened (category = social | food | shopping | transport | home | health | services | school_work | seasons | travel | drills | search; count = games in it).', ['category', 'count']),
  'call.game_best': e('calls', '🎲 A new best at an in-call game (shown on the round end / results; activity_kind; stars = 1–3; role = a | b | solo — the side of this device).', ['activity_kind', 'stars', 'role']),
  'in_person.start': e('calls', '🤝 In-person games: made an in-person game (activity_kind; record = the host’s phone records the audio).', ['activity_kind', 'record']),
  'in_person.share': e('calls', '🤝 In-person games: the host showed / sent the guest link (method = qr | copy | share | new_link).', ['method']),
  'in_person.end': e('calls', '🤝 In-person games: the host ended a game (activity_kind; rounds = rounds played; stars = best play 0–3; recorded = a recording was kept; minutes = from start to end).', ['activity_kind', 'rounds', 'stars', 'recorded', 'minutes']),
  'in_person.audio_play': e('calls', '🤝 In-person games: played back a game’s recording (where = result | history).', ['where']),
  'call.game_english': e('calls', '🇬🇧 Chinese only: English counted during an in-call game round (sent by the speaker’s device when its own mic heard it; activity_kind; words = counted English words; role = a | b | solo). Never the words themselves.', ['activity_kind', 'words', 'role']),
  'call.game_english_dismiss': e('calls', '🇬🇧 Chinese only: “That wasn’t English” on a flag (activity_kind; mine = the flag was my own; phase = play | reveal | done).', ['activity_kind', 'mine', 'phase']),
  'call.game_round_check': e('calls', '🎲 Game feedback: a round’s instant read came back on the student’s device (verdict = good | later | none; activity_kind; english_count = English stretches sent; ms = round trip). Never the words.', ['verdict', 'activity_kind', 'english_count', 'ms']),
  'call.game_feedback_view': e('calls', '🎲 Game feedback: the call review page showed the game feedback (items, ready, waiting; role = student | tutor).', ['items', 'ready', 'waiting', 'role']),
  'call.game_english_listen': e('calls', '🇬🇧 Chinese only: the game English check’s mic stream changed state (state = connecting | listening | unavailable | paused | idle; reason = no_key | no_provider | socket | closed | recorder | soniox_<code> | none).', ['state', 'reason']),
  'call.activity_word_add': e('calls', 'In-call activity "Words you needed": added a word as a card.', ['activity_kind', 'word_kind', 'where']),
  'call.directions_round': e('calls', '🧭 Directions: a round ended (sent once, by the guide / solo player). outcome = found | skipped; city = the map id.', ['city', 'outcome', 'duration_ms', 'lost_pings', 'solo']),
  'call.directions_unavailable': e('calls', '🧭 Directions could not show its 3D view: reason = nowebgl | lost | crash | not_desktop (neither a touch screen nor a mouse); role = walk | guide | solo.', ['reason', 'role']),
  'call.directions_ride': e('calls', '🧭 Directions: the walker got on a ride (E). ride = bike | scooter; city = the map id.', ['city', 'ride']),
  'call.directions_ask': e('calls', '🧭 Directions: the walker asked a passer-by the way (E). city = the map id.', ['city']),
  'call.directions_touch': e('calls', '🧭 Directions: the walker used the on-screen touch controls (joystick / look) — once per game, on a phone or tablet. city = the map id.', ['city']),
  'call.prepared_activity_start': e('calls', 'The tutor started one of the activities prepared for this student from earlier lessons (⋯ → 🎲 Activities → "For <student> · from last lesson").', ['activity_kind', 'position']),
  'call.layout': e('calls', 'Changed the call layout (▦).', ['preset']),
  'lesson_slot.created': e('calls', 'A tutor scheduled lesson slots for a student (count = rows made; repeat = weekly × N; duration_minutes), from the app or MCP (docs/VIDEO_CALLS.md "Scheduled lessons").', ['count', 'repeat', 'duration_minutes'], { server: true }),
  'lesson_banner.join': e('calls', 'Tapped Join on the "📞 Lesson with <name> now" banner (live = a call was already on and was joined; phase = soon | now; role = tutor | student; offline = no network, nothing opened).', ['live', 'phase', 'role', 'offline']),
  'call.view_mode': e('calls', 'Switched between "Same view" and "My own view" in a call.', ['mode']),
  'call.view_bring': e('calls', '"Bring <name> to my view": made my view the shared one and invited the other person.', ['mode']),
  'call.view_join': e('calls', 'Joined the other person’s view from their invitation.', []),
  'call.timer': e('calls', 'Ran the call timer (action = set | start | pause | reset | clear; mode = countdown | stopwatch on set; minutes = the countdown length).', ['action', 'mode', 'minutes']),
  'call.presence_alert': e('calls', 'The other person joined / left the call: the toast showed (sound = the chime played).', ['kind', 'sound']),
  'call.sounds': e('calls', 'Switched call sounds (join / leave chimes, the timer bell) on or off.', ['on']),
  'call.reload': e('calls', '↻ Reloaded the call page and rejoined (where = menu | activity; update = a new version was waiting). Web only.', ['where', 'update']),
  'call.goals_open': e('calls', '🎯 Opened the structures-to-use panel (how = chip | menu | auto; role = student | tutor; goals = how many on the list).', ['how', 'role', 'goals']),
  'call.goals_tick': e('calls', '🎯 A structure was ticked as used (by = auto | tutor; mine = on the student device; source = learned | added).', ['by', 'mine', 'source']),
  'call.goals_add': e('calls', '🎯 Added a structure to the call list (fixed = how many fixed words).', ['fixed']),
  'call.goals_edit': e('calls', '🎯 Changed the structures list (action = remove | move | untick).', ['action']),
  'call.goals_listen': e('calls', '🎯 The student device listener changed state (state = listening | unavailable; reason = a short enum).', ['state', 'reason']),
  'call.lesson_plan_item': e('calls', '📋 This lesson: an item was ticked (item = numbers | directions | booking | errand | haggle | bill; how = auto when its activity finished | manual).', ['item', 'how']),
  'call.goals_check': e('calls', '🎯 The model check of a heard structure answered (ok; cached; answered = false when no answer and the word match counted; ms).', ['ok', 'cached', 'answered', 'ms']),
  'call.annot_pip': e('calls', 'Opened the mini window of my shared screen with the drawings over my other windows (Chrome desktop).', []),
  'call.review_open': e('calls', 'Opened a call review / lesson report.', []),
  'call.homework_from_call': e('calls', 'Make homework from this lesson.', []),
  'group.create': e('calls', 'Group class (prototype): created a group of students.', ['students']),
  'group.class_start': e('calls', 'Group class (prototype): started a class (reused = one was already live).', ['students', 'reused']),
  'group.notify': e('calls', 'Group class (prototype): sent each student the class link in their 1:1 chat.', ['sent']),
  'group.join': e('calls', 'Group class (prototype): joined a class.', ['role', 'people']),
  'group.leave': e('calls', 'Group class (prototype): left a class (it goes on).', ['duration_ms']),
  'group.end': e('calls', 'Group class (prototype): the tutor ended the class for everyone.', ['duration_ms', 'people']),
  'group.control': e('calls', 'Group class (prototype): the tutor used a control (mute / mute_all / spotlight / lower_hand).', ['kind']),
  'group.screen_share': e('calls', 'Group class (prototype): started or stopped sharing the screen.', ['on']),
  'group.quiz': e('calls', 'Group class (prototype): asked a quiz question or showed its answer.', ['action', 'options']),

  // ── tutor ──────────────────────────────────────────────────────────────
  'tutor.send_homework': e('tutor', 'Sent homework from the Send homework sheet.', ['items', 'mode', 'kind', 'split_days']),
  'tutor.remove_homework': e('tutor', 'Took homework back from a student.', ['kind']),
  'tutor.lesson_notes_add': e('tutor', 'Added lesson notes (drafting homework by default).', ['draft']),
  'tutor.session_notes': e('tutor', 'Submitted session notes to the homework agent.', []),
  'tutor.homework_draft_message': e('tutor', 'Asked Claude to change a homework draft.', []),
  'tutor.homework_draft_assign': e('tutor', 'Assigned a homework draft.', ['items']),
  'tutor.library_save': e('tutor', 'Saved a library lesson in the editor.', ['created']),
  'tutor.library_assign': e('tutor', 'Assigned a library lesson to students.', ['students']),
  'tutor.library_push_update': e('tutor', 'Pushed a library lesson update to copies.', []),
  'tutor.catalogue_copy': e('tutor', 'Copied a catalogue sample into the library.', ['exercise_type']),
  'tutor.budget_change': e('tutor', "Changed a student's daily new cards (pause_over = their \"Pause new cards on heavy days\" limit when it changed: a number, or off).", ['new_cards', 'secondary_cards', 'reset', 'pause_over']),
  'tutor.student_profile_save': e('tutor', 'Saved the private student profile.', []),
  'tutor.prepared_activities_prepare': e('tutor', 'Asked for in-call activities for the next lesson ("Prepare activities" / "↻ Make more"; source = student_page | call).', ['source', 'ready']),
  'tutor.prepared_activity_preview': e('tutor', 'Opened the preview of a prepared in-call activity (source = student_page | call).', ['activity_kind', 'source']),
  'tutor.prepared_activity_dismiss': e('tutor', 'Dismissed a prepared in-call activity (source = student_page | call).', ['activity_kind', 'source']),
  'tutor.recording_mark': e('tutor', 'Marked a recording (listened / needs work).', ['status', 'source']),
  'tutor.model_recording_saved': e('tutor', 'Saved her own recording of how it should sound on a needs-work mark.', ['replaced', 'duration_ms', 'source']),
  'tutor.model_recording_removed': e('tutor', 'Removed her model recording from a needs-work mark.', ['source']),
  'tutor.recording_queue_open': e('tutor', 'Opened the "Needs your ear" recording queue (or All recordings).', ['view', 'items', 'scoring']),
  'tutor.recording_reference_play': e('tutor', "Played the reference clip next to the student's recording.", ['source']),
  'tutor.flag_reply': e('tutor', 'Replied to a flagged card.', []),
  'tutor.queue_move': e('tutor', "Moved a deck in the student's queue.", ['to']),
  'tutor.invite_create': e('tutor', 'Created an invite link.', ['decks']),
  'tutor.insights_summary': e('tutor', 'Asked for the Claude-written insights summary.', []),
  'tutor.try_as_student': e('tutor', 'Tried a deck / lesson as the student (preview).', ['kind']),
  'tutor.claude_thread_open': e('tutor', "Opened one of the student's Claude chats read-only (context_kind; source = student_page | all_chats | card_hub).", ['context_kind', 'source']),

  // ── readers ────────────────────────────────────────────────────────────
  'reader.open': e('readers', 'Opened a graded reader.', ['source', 'pages']),
  'reader.ask_claude': e('readers', '📖 Ask Claude about this page: the reader page\'s Claude thread opened (from = toolbar | menu; resumed = continued the page\'s recent thread; words = looked-up / misread words on the page sent with it).', ['from', 'resumed', 'words']),
  'reader.finish': e('readers', 'Finished a reader (Finish button, or listened to the end with Play whole story). Old events carry a rating.', ['how', 'rating', 'pages']),
  'reader.story_play': e('readers', 'Started "▶ Play whole story" (pages play one after another, turning the pages).', ['from_page', 'pages', 'speed', 'offline']),
  'reader.story_stop': e('readers', 'Stopped "Play whole story" before the end.', ['page', 'pages']),
  'reader.word_tap': e('readers', 'Tapped a word chip.', []),
  'reader.word_more': e('readers', '"More about this word".', []),
  'reader.word_add_card': e('readers', 'Added a reader word as a card.', []),
  'reader.generate': e('readers', 'Asked for a new reader.', []),
  'reader.editor_save': e('readers', 'Saved a reader in the editor.', ['pages']),
  'reader.audio_block': e('readers', 'Used the phrase-block scrubber (jump / step).', ['action']),
  'reader.speed_changed': e('readers', 'Changed the reader playback speed (1 / 0.75 / 0.5).', ['speed']),
  'reader.read_aloud': e('readers', '🎤 Read it aloud on a reader page: a take judged against the page (practice only; result_bucket = all | 90 | 75 | 50 | under_50 — the % read right — or failed | empty; chars = characters on the page; via = live | upload | none; all_right = the whole page read right, no extra words — the take that throws confetti).', ['result_bucket', 'chars', 'via', 'all_right']),
  'reader.read_aloud_diff': e('readers', '🎤 Read it aloud: used a difference row (what it heard vs the page) — action = play (▶ the page word) | open_page_word / open_heard_word (the page word / what was heard opened in the language explorer; tap_page = a tap on a marked page word lit its row, before Nov 2026 — that tap opens the explorer now); kind = wrong | missed | tone | extra | sound.', ['action', 'kind']),
  'reader.word_recap_start': e('readers', '📝 Reader word recap: started the recap of the words tapped while reading — from = finish (the end-of-story offer) | readers (the Readers list, afterwards); words = how many.', ['from', 'words']),
  'reader.word_recap_finish': e('readers', '📝 Reader word recap: Done — words = in the recap, got_it_first_time = right the first time, added = switched to "Add to my long-term review" (new cards), bumped = "⚡ Study it today" on words already in the decks.', ['words', 'got_it_first_time', 'added', 'bumped']),
  'reader.recap_say': e('readers', '📝 Word recap "🎤 Say it": a take of the card\'s word checked against it (result = match | sound | contains | close | wrong — the "You said" row\'s state — or failed | empty; side = question (before Show answer) | answer; source = reader | chat — a reader\'s recap or an Ask Claude chat\'s). Practice only, nothing stored.', ['result', 'side', 'source']),
  'reader.queue_move': e('readers', 'Moved a story in the reader queue ("Up next" on the Readers list, or an agent): how = top / up / down / bottom / position / drag / reorder; via = app / mcp.', ['how', 'position', 'total', 'via']),

  // ── quests & picture hunts ─────────────────────────────────────────────
  'quest.generate': e('quests', 'Asked for a new quest.', ['difficulty']),
  'quest.play': e('quests', 'Opened a quest to play.', []),
  'quest.complete': e('quests', 'Finished a quest.', ['moves']),
  'picture_hunt.create': e('picture_hunt', 'Made a picture hunt.', ['source']),
  'picture_hunt.play_done': e('picture_hunt', 'Finished a picture hunt round.', ['found', 'total', 'gave_up']),
  'dates.start': e('dates', 'Started a 📅 Dates by ear round (docs/DATES_GAME.md; level = 1 | 2 | 3; duration = seconds; offline = played from the clips on the device).', ['level', 'duration', 'offline']),
  'dates.finish': e('dates', 'A 📅 Dates by ear round ran out of time (right / total = dates answered; best = a new best for this level + duration on this device).', ['level', 'duration', 'right', 'total', 'best']),
  'tone_ear.start': e('tone_ear', 'Started a 🎧 Tone ear round (docs/TONES.md; mode = mix | word | tones | sentence — the mode played; groups = his exact tone-mate groups; questions = the round size; offline = no connection).', ['mode', 'groups', 'questions', 'offline']),
  'tone_ear.finish': e('tone_ear', 'Finished a 🎧 Tone ear round (right / total = answers incl. the misses asked again; streak = longest run right; best = a new best for this mode on this device; ended_early = ✕ before the last question).', ['mode', 'right', 'total', 'streak', 'best', 'ended_early']),
  'tone_ear.sentences_queued': e('tone_ear', 'Opening 🎧 Tone ear queued In a sentence frames for his tone-mate groups (count = groups queued, capped per day).', ['count'], { server: true }),
  'idioms.open': e('idioms', 'Opened a 成语 idiom page (source = list / search / explorer / related; cached = read from the device).', ['source', 'cached']),
  'idioms.generate': e('idioms', 'An idiom entry started generating (status after the request; retry = Retry after a failure).', ['status', 'retry'], { server: true }),
  'idioms.add_card': e('idioms', '"+ Add as card" from an idiom page.', []),
  'idioms.quiz': e('idioms', 'Finished the "Try it" check on an idiom page (practice only, nothing recorded).', ['correct', 'total']),
  'meme_review.open': e('meme_review', 'Opened a 梗 Meme review issue (prototype; source = list / link; cached = read from the device; items = memes in it).', ['source', 'cached', 'items']),
  'meme_review.item_open': e('meme_review', 'Expanded one meme of an issue (item = its id m1…, position = 1-based).', ['item', 'position']),
  'meme_review.link_out': e('meme_review', 'Opened a meme\'s original video / post or a source in the browser (link = media / source; kind = video / post; platform = bilibili / youtube / weibo / …).', ['link', 'kind', 'platform']),
  'meme_review.add_card': e('meme_review', '"+ Add as card" for a meme (item = its id).', ['item']),
  'meme_review.quiz_finish': e('meme_review', 'Finished an issue\'s quiz (practice only, nothing recorded).', ['correct', 'total']),
  'meme_review.make_lesson': e('meme_review', '"Make a mini lesson from this issue" (status = started / writing / open — opened the lesson made before).', ['status']),
  'meme_review.generate': e('meme_review', 'A monthly meme-review issue started generating (via = cron / admin / mcp).', ['via', 'regenerate'], { server: true }),
  'meme_review.ready': e('meme_review', 'A monthly meme-review issue was written (items, searches and pictures used).', ['items', 'searches', 'images'], { server: true }),
  'meme_review.lesson_ready': e('meme_review', 'A mini lesson was made from a meme-review issue in the caller\'s account.', [], { server: true }),

  // ── clips (🎬 experimental, docs/CLIPS.md) ────────────────────────────
  'clips.open': e('clips', 'Opened the 🎬 Clips feed (clips = how many it holds, cached = shown from the device first, offline).', ['clips', 'cached', 'offline']),
  'clips.view': e('clips', 'A clip started playing in the feed (clip = its id, position = 1-based place in the feed, theme, muted).', ['clip', 'position', 'theme', 'muted']),
  'clips.complete': e('clips', 'Watched a clip to its end card (clip = its id, duration_ms = time it took, scenes).', ['clip', 'duration_ms', 'scenes']),
  'clips.like': e('clips', 'Liked / unliked a clip (on = liked; via = button / double_tap).', ['clip', 'on', 'via']),
  'clips.save': e('clips', 'Saved / unsaved a clip (on = saved).', ['clip', 'on']),
  'clips.learn_more': e('clips', 'Used the clip\'s Learn more sheet (action = open — the sheet opened / lesson / reader / podcast / study_words / add_card / more; via = double_tap / long_press / button / end_card; status = started / open / writing / failed).', ['clip', 'action', 'via', 'status']),
  'clips.quiz_answer': e('clips', 'Answered a clip\'s quiz scene (right = picked the answer; timeout = skipped — before Oct 2026: time ran out first).', ['clip', 'right', 'timeout']),
  'clips.interact': e('clips', 'Finished an interactive clip scene (layout = quiz / listen / order / reveal / speak; result = right / wrong / close / done / skipped; waited_ms = time before answering).', ['clip', 'layout', 'result', 'waited_ms']),
  'clips.next': e('clips', 'Went to the next / previous clip without swiping (via = button / key / end_card; dir = next / prev).', ['clip', 'via', 'dir']),
  'clips.explore': e('clips', 'Tapped Chinese in a clip into the language explorer (the clip pauses; layout = the scene\'s layout).', ['clip', 'layout']),
  'clips.caption_toggle': e('clips', 'Switched a clip caption / sound toggle (toggle = pinyin / english / mute / music; on).', ['toggle', 'on']),
  'clips.generate': e('clips', 'Clips started generating (count; via = app / mcp / more — "More clips like this").', ['count', 'via'], { server: true }),
  // ── vr (🥽 beta, web only — docs/VR.md) ───────────────────────────────
  'vr.enter': e('vr', 'Opened 🥽 VR (mode = flat — the page opened, the 3D preview / immersive — entered the headset session; supported = the browser can start immersive VR).', ['mode', 'supported']),
  'vr.window_open': e('vr', 'Opened a window in VR (kind = study / reader / homework / explorer / lesson_spec / feedback; source = tray / tap / homework / study / speech).', ['kind', 'source']),
  'vr.speech': e('vr', 'The VR 🎤 settled a take (target = what used it: study_answer / explorer_search / explorer_open / feedback_message / none; outcome = ok / empty / unused / failed).', ['target', 'outcome']),
  'vr.feedback': e('vr', 'Sent feedback from VR (screenshot = it carried one; via = feedback_api — POST /api/feedback through the feedback outbox; mode = flat / immersive).', ['screenshot', 'via', 'mode']),
  'vr_world.picker': e('vr', 'Opened the VR worlds picker /vr/worlds (worlds = how many are listed; docs/VR_WORLDS.md).', ['worlds']),
  'vr_world.enter': e('vr', 'Entered a VR world (world = its id, e.g. kitchen; mode = flat — the page opened as the 3D preview — / immersive — the headset session started).', ['world', 'mode']),
  'vr_world.task_done': e('vr', 'Did a VR world task (world; task_index = 0-based; ms = time on the task; hinted = the hint glow was shown; mode = flat / immersive).', ['world', 'task_index', 'ms', 'hinted', 'mode']),
  'vr_world.task_skip': e('vr', 'Skipped a VR world task (⏭ on the task panel; world; task_index).', ['world', 'task_index']),
  'vr_world.finish': e('vr', 'Finished every task of a VR world run (world; ms = the run\'s time; done = tasks done, total = tasks in the world — skipped ones are not done).', ['world', 'ms', 'done', 'total']),
  'vr_world.inspect': e('vr', 'Pointed at / clicked a thing in a VR world to see its word (world; status = his cards for that word: new / in_decks / known; grabbable = it can be picked up).', ['world', 'status', 'grabbable']),
  'vr_world.use': e('vr', 'Used a thing in a VR world (its panel\'s verb button: open the fridge, turn on the tap; world).', ['world']),
  'vr_world.add_card': e('vr', '"+ Add as card" on a VR world thing — into the "From VR" source deck (world; ok = it was added).', ['world', 'ok']),
  'vr_world.bump': e('vr', '"⚡ Study it today" on a VR world thing he already has a card for (world).', ['world']),
  'phone.open': e('phone', 'Opened 📱 Phone practice (docs/PHONE_PRACTICE.md; scenarios = how many are listed, done = how many finished on this device).', ['scenarios', 'done']),
  'phone.scenario_start': e('phone', 'Started a phone-practice scenario (scenario = its id; app = the app it starts in; replay = finished before).', ['scenario', 'difficulty', 'app', 'replay']),
  'phone.scenario_finish': e('phone', 'Finished (success) or left (gave_up) a phone-practice scenario; hints / mistakes / slips are counts, duration_bucket = lt2m / 2-5m / 5-10m / 10-20m / gt20m.', ['scenario', 'success', 'gave_up', 'hints', 'mistakes', 'slips', 'bonus', 'duration_bucket']),
  'phone.persona_message': e('phone', 'Sent a message to a persona in a simulated app (counts only: turn = the learner\'s nth message, actions = actions it triggered; outcome = ok / offline / failed; via = typed / voice / quick).', ['scenario', 'persona', 'turn', 'actions', 'outcome', 'via']),
  'phone.add_card': e('phone', '"+ Add as card" / ⚡ from a phone-practice summary (action = add / bump).', ['scenario', 'action']),

  // ── 💬 conversation helper (docs/CONVERSATION_HELPER.md) — never a word, sentence or transcript
  'conversation.open': e('conversation', 'Opened 💬 Conversation helper (sessions = past conversations listed).', ['sessions']),
  'conversation.start': e('conversation', 'Started listening (calibrate = the "say a sentence" step was offered; ding / keep_transcript / keep_audio = the switches).', ['calibrate', 'ding', 'keep_transcript', 'keep_audio']),
  'conversation.calibrated': e('conversation', 'The "say a sentence so I know your voice" step ended: result = found | none | skipped.', ['result']),
  'conversation.swap_speaker': e('conversation', 'Tapped "That\'s me" / "That\'s them" on a line (to = me | them).', ['to']),
  'conversation.popup': e('conversation', 'A word popped up (where = table | call; reason = unknown | asked | english_word; status = none | in_decks; repeats = times heard).', ['where', 'reason', 'status', 'repeats']),
  'conversation.struggle_check': e('conversation', 'The struggle rules fired and the check ran (kind = the ask kind; show = it popped a word; outcome = ok | offline | failed; ms).', ['where', 'kind', 'show', 'outcome', 'ms']),
  'conversation.listen_state': e('conversation', 'The live transcription changed state (state = connecting | listening | paused | unavailable; reason = an enum).', ['where', 'state', 'reason']),
  'conversation.end': e('conversation', 'Stopped listening (minutes, words popped, asked = struggle pop-ups among them, searching = Jev-routed words still on the list at the end).', ['where', 'minutes', 'words', 'asked', 'searching']),
  'conversation.word_search': e('conversation', 'The word search ran (docs/CONVERSATION_HELPER.md "Finding the word"): trigger = ask | jev; jev = yes | partly | no | failed | none (the Jev answer, none for an explicit ask); routed = it went on to the word search; found = a word came back; source = dictionary | model | none; outcome = ok | offline | failed | skipped; ms. Measures the unvalidated Jev question.', ['where', 'trigger', 'jev', 'routed', 'found', 'source', 'outcome', 'ms']),
  'call.word_popups': e('calls', '🔔 Word pop-ups switched on / off in a call\'s ⋯ menu (per device).', ['on']),
  'conversation.flashcards': e('conversation', '"Make flashcards from this conversation" (step = open | proposed | added | failed; where = table | call | history; words = chosen; cards = proposed / added).', ['step', 'where', 'words', 'cards']),
  'conversation.word_action': e('conversation', 'Did something with a popped word afterwards (action = add | bump | up_next | delete; where = table | call | history; reason = why it popped: unknown | asked | english_word | searching — whether he kept a searched word).', ['action', 'where', 'reason']),
  'audio_lesson.create': e('lessons', 'Asked for a new audio lesson (docs/AUDIO_LESSONS.md; format dialogue / sleep / story, chunks = a story lesson\'s lines).', ['format', 'target_minutes', 'chunks']),
  'audio_lesson.play': e('lessons', 'Started playing an audio lesson.', ['format', 'offline', 'resumed']),
  'audio_lesson.complete': e('lessons', 'Listened to an audio lesson to the end.', ['format', 'duration_ms']),
  'audio_lesson.sleep_timer': e('lessons', 'Set the sleep timer in the audio-lesson player (0 = off, -1 = end of chapter).', ['minutes', 'format']),
  'audio_lesson.download': e('lessons', 'Saved an audio lesson on the device for offline listening.', ['format']),
  'audio_lesson.podcast_feed': e('lessons', 'Settings → Audio lessons → Podcast feed (action: copy, open, open_apple, reset, off).', ['action']),
  'audio_lesson.music': e('lessons', 'Turned the soft music under an audio lesson on / off or changed its volume (docs/AUDIO_LESSONS.md "Music").', ['on', 'format', 'volume_pct']),
  'audio_lesson.too_hard': e('lessons', '"Too hard" while listening to an audio lesson (docs/AUDIO_LESSONS.md "Feedback while listening"; where = lock_screen / notification / player / headset).', ['format', 'where']),
  'audio_lesson.back_section': e('lessons', 'Back a section in an audio lesson (kind again = the row playing from its start, back_section = the row before; docs/AUDIO_LESSONS.md "Feedback while listening").', ['format', 'where', 'kind']),
  'audio_lesson.next_section': e('lessons', 'Next section in an audio lesson from the lock screen / notification / headset / player (docs/AUDIO_LESSONS.md "Feedback while listening").', ['format', 'where']),
  'audio_lesson.handsfree': e('lessons', 'Turned hands-free (say it back) on / off in an audio lesson with say turns (docs/AUDIO_LESSONS.md "Say it back").', ['on', 'format']),
  'audio_lesson.say_attempt': e('lessons', 'One spoken take at a say turn of an audio lesson, hands-free (mode = the check kind: repeat; state = the spoken result or silence).', ['ok', 'attempt', 'mode', 'state']),
  'audio_lesson.say_point_done': e('lessons', 'A say turn of an audio lesson ended (outcome passed / gave_up / skipped).', ['right_first_time', 'tries', 'outcome']),
  'audio_lesson.say_unavailable': e('lessons', 'Hands-free could not listen (offline / mic / transcription): the turns became plain pauses.', ['reason']),
  'audio_lesson.say_summary': e('lessons', 'Every say turn of an audio lesson is done: the summary showed ("12 / 14 right first time").', ['points', 'right_first_time', 'passed']),
  'podcast.subscribe': e('lessons', 'Subscribed to a Chinese podcast (docs/PODCASTS.md; suggested = from the Suggested list, episodes = how many the feed has).', ['suggested', 'episodes'], { server: true }),
  'podcast.unsubscribe': e('lessons', 'Unsubscribed from a podcast (docs/PODCASTS.md).', []),
  'podcast.transcribe': e('lessons', 'Asked for an episode to be transcribed (docs/PODCASTS.md; shared = someone had already asked, status = its status then).', ['shared', 'status'], { server: true }),
  'podcast.open': e('lessons', 'Opened a podcast episode\'s segment player (docs/PODCASTS.md; status = the transcription\'s, offline = from the phone).', ['status', 'offline', 'segments']),
  'podcast.download': e('lessons', 'Saved a transcribed episode\'s audio on the phone (docs/PODCASTS.md).', ['mb']),
  'podcast.segment_play': e('lessons', 'Played one segment of a podcast episode (slow = 0.75×, replay = the same segment again, auto = continuous listening) — Lab apps before Dec 2026; the episode now always plays straight through.', ['slow', 'replay', 'auto'], { replacedBy: 'podcast.play' }),
  'podcast.play': e('lessons', 'Started a podcast episode playing (docs/PODCASTS.md; from = segment — ▶ on a segment — / bar — the player bar\'s ▶ — / step — ⏮ ⏭ during or after a segment-only play; mode = segment — just that segment, it pauses at its end — / continuous — plays on, the transcript follows; Lab before Dec 2026: no mode, always continuous; slow = 0.75×).', ['from', 'slow', 'mode']),
  'podcast.reveal': e('lessons', 'Revealed the next line of a podcast segment (step = hanzi / pinyin / english).', ['step']),
  'podcast.add_card': e('lessons', 'Added words from a podcast segment as cards with "➕ Words" (count = cards made, existing = words already in a deck) — Lab apps before Dec 2026; a segment\'s words now go through the language explorer.', ['count', 'existing'], { replacedBy: 'explorer.add_card' }),
  'podcast.make_lesson': e('lessons', 'Asked for a mini lesson made from a stretch of a podcast episode (docs/PODCASTS.md; from = the first segment).', ['from']),
  'podcast.lesson_created': e('lessons', 'A mini lesson was written from a podcast episode (exercises, segments it was written from).', ['exercises', 'segments'], { server: true }),
  'watch.add': e('lessons', '📺 Watch: added a YouTube video (docs/WATCH.md; shared = someone had already added it, status = its transcript\'s then, source = paste / share / show; embeddable = false when the player said its owner turned embedding off — added without its length, read with the app voice).', ['shared', 'status', 'source', 'embeddable'], { server: true }),
  'watch.reader_mode': e('lessons', '📺 Watch: the video can\'t play inside the app (code = YouTube\'s 101 / 150 — its owner turned embedding off), so the player became the reader: the transcript line by line with the app voice.', ['code']),
  'watch.reader_play': e('lessons', '📺 Watch reader (embedding off): a line read with the app voice (action = prev / replay / next / tap / play_on; cached = the clip was on the device).', ['action', 'cached']),
  'shadow.start': e('lessons', '🗣 Shadow (docs/WATCH.md "Shadow"): started saying each line after the speaker (surface = watch / watch_reader — the app voice — / my_audio / podcast; hands_free = the microphone opens by itself; listen_first; auto_advance).', ['surface', 'hands_free', 'listen_first', 'auto_advance']),
  'shadow.take': e('lessons', '🗣 Shadow: one take of a line checked (result = match | sound | contains | close | wrong — the "You said" row\'s state — or failed | empty; score = the share of the line said right, in tens; try = the take number on that line; hands_free = the microphone opened by itself). Nothing is stored.', ['surface', 'result', 'score', 'try', 'hands_free']),
  'shadow.done': e('lessons', '🗣 Shadow: left the loop (tried = lines with a take, average = their best scores\' average, good = lines said well, takes = all takes, reached_end = the last line was reached).', ['surface', 'tried', 'average', 'good', 'takes', 'reached_end']),
  'shadow.pref': e('lessons', '🗣 Shadow: changed a setting (pref = hands_free / auto_advance / listen_first; on).', ['pref', 'on']),
  'watch.open': e('lessons', '📺 Watch: opened a video\'s player (status = the transcript\'s, offline = no connection, lines = lines so far).', ['status', 'offline', 'lines']),
  'watch.line': e('lessons', '📺 Watch: a line control (action = prev / replay / next / tap — a line in the transcript).', ['action']),
  'watch.speed': e('lessons', '📺 Watch: changed the playback speed (speed = 1 / 0.75 / 0.5).', ['speed']),
  'watch.pause_mode': e('lessons', '📺 Watch: turned "Pause after each line" on or off.', ['on']),
  'watch.listen_first': e('lessons', '📺 Watch: turned listen-first (hide the Chinese) on or off.', ['on']),
  'watch.reveal': e('lessons', '📺 Watch: revealed the next part of a line in listen-first mode (step = hanzi / pinyin / english / listen; where = card — the line on screen — or row — a transcript row).', ['step', 'where']),
  'watch.scroll': e('lessons', '📺 Watch: dragged the transcript by hand (it stops following the video; paused = it paused the video — listen first only).', ['paused', 'listen_first']),
  'watch.player_ready': e('lessons', '📺 Watch: YouTube\'s player said it was ready (ms = since the player was made; frame_w / frame_h = its size in CSS px — frame_h 0 was the Lab app\'s black picture; Lab only: vh = the page\'s innerHeight, lp = the WebView\'s LayoutParams height match / wrap / fixed / none, hw = the WebView is hardware accelerated, layer = hardware | none — the video display mode, webview = the WebView major version).', ['ms', 'frame_w', 'frame_h', 'vh', 'lp', 'hw', 'layer', 'webview']),
  'watch.player_size': e('lessons', '📺 Watch (Lab app): the player\'s size again ~3 s after ready (frame_w / frame_h in CSS px, vh = the page\'s innerHeight, pushed = the frame was 0 tall and the app pushed the WebView\'s own size).', ['frame_w', 'frame_h', 'vh', 'pushed']),
  'watch.player_error': e('lessons', '📺 Watch: the video didn\'t play (stage = error — YouTube\'s onError, code = its code; ready_timeout — no onReady within 10 s; script — the IFrame API didn\'t load).', ['code', 'stage']),
  'watch.video_mode': e('lessons', '📺 Watch (Lab app): switched the video display mode from the ⋮ menu (mode = layer — drawn into the WebView\'s hardware layer — or direct — the system\'s usual video overlay, the default).', ['mode']),
  'watch.retry': e('lessons', '📺 Watch: retried a failed transcript (file = one of his own video files).', ['file'], { server: true }),
  'watch.file_add': e('lessons', '📺 Watch: started uploading one of his own video files (docs/WATCH.md "Video files"; ext = mp4 / m4v / mov / webm / mkv, mb = its size, track = extracted / none / failed — the audio track pulled out on the device for the transcript, resumed = an unfinished upload carried on).', ['ext', 'mb', 'track', 'resumed']),
  'watch.file_upload': e('lessons', '📺 Watch: a video file finished uploading and was queued for its transcript (mb, parts = upload parts, track = its audio track came too, ext).', ['mb', 'parts', 'track', 'ext'], { server: true }),
  'watch.file_delete': e('lessons', '📺 Watch: deleted one of his video files (the file, transcript, index and suggestions; status = its transcript\'s).', ['status'], { server: true }),
  'watch.file_source': e('lessons', '📺 Watch: a video file\'s player got ready (source = stream — from the server — / local — the file picked on this phone / kept — the copy kept with ⬇ Keep on this phone).', ['source']),
  'watch.file_keep': e('lessons', '📺 Watch (Lab app): ⬇ Keep on this phone (action = start / done / failed / remove; mb = the file\'s size).', ['action', 'mb']),
  'real_voices.search': e('study', '🎧 Real voices (docs/REAL_VOICES.md): looked a word / phrase up in the real audio (where = explorer / add / card; results = matches shown; cached = from the device).', ['where', 'results', 'cached']),
  'real_voices.play': e('study', '🎧 Real voices: played a real clip (what = word / sentence / context; kind = podcast / video / upload / call; where = explorer / add / card / question / source; cached = from the device).', ['what', 'kind', 'where', 'cached']),
  'real_voices.context': e('study', '🎧 Real voices: "＋ More context" (steps = segments now on each side).', ['steps', 'kind']),
  'real_voices.open_source': e('study', '🎧 Real voices: opened a match in its podcast / video / file at that moment (kind; where = explorer / add / card; via = link — the row\'s source line / menu — the ⋯ menu / watch — a video row\'s ▶).', ['kind', 'where', 'via']),
  'real_voices.hear_around': e('study', '🎧 Real voices: "⟲ Hear around it" — the line with the one before and after, audio only (kind; where = question; segments = how many played, 1–3; cached = from the device).', ['kind', 'where', 'segments', 'cached']),
  'real_voices.row_expand': e('study', '🎧 Real voices: tapped a row\'s text to read it in full — the whole segment and its English (where = explorer / add / card).', ['where']),
  'real_voices.play_on': e('study', '🎧 Real voices: played on from the line opened in its source (kind; from = before — "▶ Play from a little before" — / here; where = source — the source page — / podcast — the Lab episode player).', ['kind', 'from', 'where']),
  'my_audio.upload': e('study', '🎧 My audio (docs/REAL_VOICES.md): a file finished uploading and was queued for transcription (mb = size, parts = upload parts).', ['mb', 'parts'], { server: true }),
  'my_audio.open': e('study', '🎧 My audio: opened a file\'s transcript (status).', ['status']),
  'my_audio.delete': e('study', '🎧 My audio: deleted a file.', []),
  'recording_cards.open': e('study', '✨ Make flashcards from a recording (docs/REAL_VOICES.md): opened the suggestions sheet (kind = video / upload / podcast; where = watch / source / my_audio / podcast; reused = the last suggestions came back at once).', ['kind', 'where', 'reused']),
  'recording_cards.add': e('study', '✨ Cards from a recording: added the ticked suggestions (cards = added, new_deck = a deck was made for them).', ['kind', 'cards', 'new_deck']),
  'recording_cards.open_source': e('study', '✨ Cards from a recording: tapped "From <recording> · 12:34 ›" on a card made from one (kind).', ['kind']),
  'real_voices.setting': e('settings', '🎧 Real voices: turned the experimental setting on or off.', ['on']),

  // ── lessons ────────────────────────────────────────────────────────────
  'lesson.start': e('lessons', 'Started a mini lesson run (mode full / revision).', ['source', 'exercises', 'mode']),
  'lesson.complete': e('lessons', 'Finished a mini lesson run, retry round included (mode full / revision; missed = scored exercises missed first time — 0 = done for good, else a revision in a week; retries = exercises asked again; rating only from apps before Oct 2026).', ['rating', 'source', 'duration_ms', 'mode', 'missed', 'scored', 'retries']),
  'lesson.replay': e('lessons', 'Opened a mini lesson outside a homework pass (from: home, lessons_page, homework, player, coach; revision = its revision; status = new / revision / done).', ['from', 'practice', 'revision', 'status']),
  'lesson.resume': e('lessons', 'A mini lesson run left half-way continued (docs/STUDY_SESSION.md "Mini lessons": saved after every exercise, across days; at = the next exercise).', ['source', 'mode', 'exercises', 'at']),
  'lesson.retry': e('lessons', 'An exercise asked again in a lesson\'s retry round (right = put right, left = retries still owed).', ['type', 'right', 'left']),
  'lesson.items_checked': e('lessons', 'Check on a per-sentence lesson exercise — judge (every sentence ✓ / ✗) or gap_choice (a word for each gap): items = sentences, right = judged / picked right.', ['exercise_type', 'items', 'right']),
  'lesson.structure_card': e('lessons', 'A grammar structure card on a mini lesson note (docs/STUDY_SESSION.md "Structure cards"; action = open | next | back | dot | swipe | play | done, source = spec (the note\'s own patterns) | parsed (read from older free text), index = the card, count = cards on the note).', ['action', 'source', 'index', 'count']),
  'lesson.structure_intro': e('lessons', '"▶ Watch the intro" on a structure card — the animated walkthrough played by the clips player (docs/STUDY_SESSION.md "Structure intro"; action = play | finish | close, source = spec | parsed, index / count = the card, scenes, duration_ms on finish).', ['action', 'source', 'index', 'count', 'scenes', 'duration_ms']),
  'lesson.start_over': e('lessons', '"Start over" on a mini lesson run that was continuing.', ['source']),
  'revision_pool.start': e('lessons', '"🔁 Today\'s revision" started — the mini lesson revisions due pooled into one mixed, time-boxed run (docs/STUDY_SESSION.md "Today\'s revision"; shared/study/revisionPool.ts): lessons / questions in it, box_min = the "Revision a day" minutes, round = today | more ("▶ Another round"), resumed = a pool run continued.', ['lessons', 'questions', 'box_min', 'round', 'resumed']),
  'revision_pool.finish': e('lessons', '"🔁 Today\'s revision" finished: each lesson\'s run recorded as its own completion — lessons, questions (scored), right_first_time = lessons now done for good, minutes = time spent, round = today | more.', ['lessons', 'questions', 'right_first_time', 'minutes', 'round']),
  'lesson.undo': e('lessons', '↺ Undo in a mini lesson run (docs/STUDY_SESSION.md "Mini lessons" → "Undo"): the last graded answer taken back; exercise_type = the exercise brought back, from = main | retry (the pass it was answered in).', ['exercise_type', 'from']),
  'lesson.row_action': e('lessons', 'An action from the long-press / ⋯ menu of a homework or mini lesson row (action = done_for_good | delete_lesson | skip_homework | skip_handwriting; kind = assignment | tutor_lesson | revision | lesson; from = home | homework | lessons_page; undo = taken back with Undo).', ['action', 'kind', 'from', 'undo']),
  'lesson.audio': e('lessons', 'How a mini lesson\'s audio played this run, sent when it closes (docs/AUDIO.md "Lesson audio prefetch"): hits = clips played straight from the device, misses = fetched when asked for, stale = late clips dropped because the learner had moved on, max_wait_ms = the longest wait, clips = clips in the lesson, prefetched = clips the player fetched as it opened.', ['source', 'hits', 'misses', 'stale', 'max_wait_ms', 'clips', 'prefetched']),
  'lesson.replay_practice': e('lessons', 'Ended a replayed mini lesson with Practice only (nothing recorded) — apps before Oct 2026.', ['exercises', 'duration_ms'], { replacedBy: 'lesson.complete' }),
  'lesson.unlock': e('lessons', 'Unlocked a locked mini lesson (docs/STUDY_SESSION.md "Unlockable lessons"; via auto = the linked audio lesson was listened to, manual = the unlock button, player = the audio player\'s "Mini lesson ready" card; kind audio_lesson / manual).', ['via', 'kind']),
  'lesson.companion_created': e('lessons', 'A companion mini lesson of an audio lesson was written (docs/AUDIO_LESSONS.md "Companion mini lesson"; unlock audio_lesson / manual, replaced = a not-yet-started one rewritten).', ['unlock', 'format', 'exercises', 'rounds', 'replaced'], { server: true }),
  'lesson.companion_request': e('lessons', 'Asked for an audio lesson\'s companion mini lesson from the app (✨ Make its mini lesson).', ['format']),
  'study.done_for_good': e('study', '"Done for good" on a finished lesson — apps before Oct 2026 (now a lesson is done for good when everything was right first time).', ['kind', 'source'], { replacedBy: 'lesson.complete' }),
  'study.bring_back': e('study', '"Bring back" a lesson that was done for good — apps before Oct 2026.', ['kind'], { replacedBy: 'lesson.replay' }),
  'lesson.grammar_start': e('lessons', 'Started the OLD fixed-phase grammar lesson.', [], { replacedBy: 'lesson.start' }),
  'lesson.editor_save': e('lessons', 'Saved a lesson in the editor.', []),
  'lesson.catalogue_try': e('lessons', 'Tried a catalogue sample lesson.', ['exercise_type']),
  'lesson.answer_check': e('lessons', 'Claude checked a self-assessed lesson answer (docs/STUDY_SESSION.md "Claude checks your answer"; verdict correct / acceptable / almost / wrong / error / offline, ms = wait, cached = server or device cache, try = 1 for the first answer; local = the answer was exactly the model answer, checked on the device with no model call).', ['verdict', 'ms', 'cached', 'local', 'exercise_type', 'input', 'try']),
  'lesson.feedback_replay': e('lessons', '▶ on a mini lesson answer screen: the exercise\'s sentence clip played again (docs/STUDY_SESSION.md "Mini lessons" → "Feedback"; exercise_type).', ['exercise_type']),
  'lesson.sentence_verdict': e('lessons', 'Claude graded a sentence_making answer (docs/STUDY_SESSION.md "Sentence making: an honest verdict"; verdict = right | needs_work | wrong, or error / offline; downgraded = the coherence guard turned a ✓ with a real issue into needs_work; upgraded = a needs_work whose only problem was punctuation became right; vetoed = a strong instant flag turned a ✓ into ≈; ms = wait; cached = server cache).', ['verdict', 'downgraded', 'upgraded', 'vetoed', 'ms', 'cached', 'input']),
  'lesson.sentence_open_coach': e('lessons', 'Open in Coach under a sentence_making check that wasn\'t right: the Coach thread seeded with THIS check (grade = needs_work | wrong; result = opened | offline | failed; try = 1 for the first answer, 2… for a 🎤 Try again).', ['grade', 'result', 'try']),
  'lesson.sentence_fix_shown': e('lessons', '✨ Show a fixed version on a sentence_making answer: his sentence minimally fixed, on tap (result = shown | offline | failed; ms = wait; cached).', ['result', 'ms', 'cached']),
  'lesson.sentence_instant_shown': e('lessons', 'A sentence_making answer showed Jev\'s instant ✓ ("✓ Looks natural" + Continue while Claude checks — docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first"); input = spoken | edited | typed; ms = from Check to the ✓.', ['input', 'ms']),
  'lesson.sentence_instant_verdict': e('lessons', 'Claude\'s verdict met a sentence_making instant ✓: claude = agreed | overturned | unchecked (no verdict came — the ✓ stood); when = on_screen (before Continue) | after_continue (overturned → the retry round) | after_finish (overturned → missed first time); ms = from Check to the verdict.', ['claude', 'when', 'ms', 'input']),
  'lesson.self_assess_dispute': e('lessons', 'Only ✗ Missed it was offered (the check said the answer was clearly wrong — shared/lesson/selfAssess.ts) and he tapped "I think I was right": step = asked | confirmed (counted as right); exercise_type.', ['exercise_type', 'step']),
  'lesson.sentence_retry': e('lessons', '🎤 Try again on a sentence_making answer — practice only, the first result counts (result = right | needs_work | wrong | offline | error; try = 1, 2, …; input = spoken | edited | typed).', ['result', 'try', 'input']),
  'lesson.say_again': e('lessons', '🎤 Say it again on a mini lesson answer screen — practice only, never scored (docs/STUDY_SESSION.md "Mini lessons" → "Feedback"; target = answer | example | fix — Claude\'s corrected sentence; result = match | sound | contains | close | wrong — the "You said" row\'s state — or failed | empty).', ['exercise_type', 'target', 'result']),
  'lesson.answer_retry': e('lessons', '🔁 Try again on a checked lesson answer (verdict = the check of the answer being retried).', ['verdict', 'exercise_type', 'try']),
  'lesson.scramble_checked': e('lessons', 'A word order built in an order the lesson didn\'t list, checked by Claude (shared/lesson/scrambleCheck.ts; docs/STUDY_SESSION.md "Claude checks your answer" → "Word order"): verdict = correct / acceptable (✓ Also right, scored right) / almost / wrong (✗ Not quite) / offline / error (the strict ✗ Not quite stands); cached = from the device or server cache (or punctuation-only, checked locally); ms = the wait.', ['verdict', 'cached', 'ms']),
  'lesson.choice_correction': e('lessons', 'A "which sentence is wrong?" choice without its own correction got one from the server (shared/lesson/choiceMistake.ts; docs/STUDY_SESSION.md "Which sentence is wrong?"): cached = from the device or server cache, unchanged = nothing was wrong with it after all.', ['cached', 'unchanged']),
  'lesson.scramble_reorder': e('lessons', 'A word order (scramble) tile rearranged by hand, not tapped (shared/lesson/scrambleOrder.ts; docs/STUDY_SESSION.md "Mini lessons" → "Word order"): how = drag / keyboard (arrow keys on a focused tile, web) / a11y (Move left / right actions, Lab); from_pool = dragged in from the pool; change = moved / inserted / removed (dragged back to the pool).', ['how', 'from_pool', 'change']),
  'lesson.answer_ask': e('lessons', '💬 Ask about this on a checked lesson answer: a question sent (turn = its number in the chat). Old app builds; replaced by lesson.exercise_ask (the exercise\'s Claude thread).', ['verdict', 'exercise_type', 'turn'], { replacedBy: 'lesson.exercise_ask' }),
  'lesson.exercise_ask': e('lessons', '💬 Ask Claude on a mini lesson exercise: the exercise\'s Claude thread opened (from = answer_check | toolbar; exercise_type; verdict of his checked answer, none without one; resumed = continued the exercise\'s recent thread).', ['from', 'exercise_type', 'verdict', 'resumed']),
  'lesson.speaking_transcribed': e('lessons', 'A free-speaking take in a mini lesson (oral_expression / speak) was transcribed for Claude\'s check (docs/STUDY_SESSION.md "Claude checks your speaking"; via = live / upload / offline / failed, live_error = why the live stream gave nothing, ms = wait after Stop, seconds = length of the take).', ['via', 'live_error', 'ms', 'seconds', 'exercise_type']),
  'lesson.conversation_audio_open': e('lessons', 'Opened the ⚙︎ Audio menu on a conversation exercise.', ['provider']),
  'lesson.conversation_audio_speed': e('lessons', 'Changed the conversation speed (Audio menu or Settings).', ['speed', 'provider', 'source']),
  'lesson.conversation_audio_voice': e('lessons', "Picked a speaker's voice in a conversation (automatic = back to the rotation).", ['provider', 'gender', 'automatic']),
  'lesson.conversation_audio_delivery': e('lessons', 'Changed the conversation delivery (natural / conversational / calm / cheerful).', ['delivery', 'provider', 'source']),
  'lesson.conversation_audio_regenerate': e('lessons', "Regenerated a conversation's audio.", ['lines', 'provider']),

  // ── coach ──────────────────────────────────────────────────────────────
  'coach.start': e('coach', 'Started a Sentence Coach conversation.', ['action']),
  'coach.quick_action': e('coach', 'Used a quick-action chip — apps before Oct 2026 (the chips are gone; ask in the chat).', ['action'], { replacedBy: 'coach.follow_up' }),
  'coach.follow_up': e('coach', 'Sent a follow-up message in the coach chat.', []),
  'coach.reply_resumed': e('coach', 'Came back to a coach conversation whose reply was still being written in the background.', []),
  'coach.reply_retry': e('coach', 'Pressed Retry on a coach reply that failed.', []),
  'coach.add_new_words': e('coach', '"➕ Add new words": added words of the sentence that were in no deck — apps before Oct 2026 (now the coach\'s words open the language explorer).', ['count', 'existing'], { replacedBy: 'explorer.add_card' }),
  'coach.sentence_card': e('coach', '"🃏 Card for this sentence": opened the add-card sheet with the whole sentence — apps before Oct 2026.', [], { replacedBy: 'explorer.add_card' }),
  'coach.practise_say': e('coach', '"🎤 Practise saying it" beside a coach answer\'s sentence: a take checked against it (result = match | sound | contains | close | wrong — the "You said" row\'s state — or failed | empty; other = it matched another version shown with it and was judged against that one; nothing is stored; surface = where else the same practise row ran — production_example = the picked example under an English → 汉字 card\'s answer, podcast_segment = 🎤 on a podcast segment; where = session | homework).', ['result', 'other', 'surface', 'where']),
  'coach.clarify_pick': e('coach', 'Translate asked "Which do you mean?" and he tapped a chip (option = reading | skip — "Just translate it"; index = the chip\'s place). An answer typed in the composer is a coach.follow_up.', ['option', 'index']),
  'coach.mistake_lesson_generate': e('coach', '"🎯 Mini lesson on this mistake": asked for a lesson on the mistake a check found (existing = the conversation already had one).', ['existing']),
  'coach.mistake_lesson_play': e('coach', 'Played a coach mistake lesson in the player (preview: nothing recorded while playing).', ['exercises', 'saved']),
  'coach.mistake_lesson_save': e('coach', '"Save to my mini lessons" on a coach mistake lesson (done = saved right after doing it, its completion recorded; missed = exercises missed first time; rating from apps before Oct 2026).', ['done', 'rating', 'missed']),
  'coach.ask_start': e('coach', '"💬 Ask Claude" on the Coach: started a chat with Claude (language = zh | en, the turn\'s answer language).', ['language']),
  'coach.ask_message': e('coach', 'Sent a message in an Ask Claude chat (language = zh | en; spoken = said with 🎤).', ['language', 'spoken']),
  'coach.ask_reply': e('coach', 'An Ask Claude reply landed while the chat was open: ms from sending to the reply on screen (first = the chat\'s first reply).', ['ms', 'first', 'language']),
  'coach.ask_tool': e('coach', 'Used a tool on an Ask Claude message (action = play | pinyin | translate | listen | listen_auto | reveal | word | listening_on | listening_off | language; role = mine | claude).', ['action', 'role']),
  'coach.ask_read_back': e('coach', '"🎤 Read it back" on one of Claude\'s messages: a take judged against it (practice only; result_bucket = all | 90 | 75 | 50 | under_50 or failed | empty; chars; wrong_words = words with a real mistake; all_right = every character right; via).', ['result_bucket', 'chars', 'wrong_words', 'all_right', 'via']),
  'coach.ask_flashcards': e('coach', '"Make flashcards from this chat": cards added (count; focus = recap words sent as the default selection).', ['count', 'focus']),
  'coach.ask_recap_start': e('coach', '📝 "N words to recap" in an Ask Claude chat\'s ⋯ menu: started the word recap pass (the readers\' one) over the words tapped / read back wrong in the chat — from = menu; words = how many.', ['from', 'words']),
  'coach.ask_recap_finish': e('coach', '📝 Ask Claude chat word recap: Done — words = in the recap, got_it_first_time, added = switched to "Add to my long-term review" (new cards in "From my chats"), bumped = "⚡ Study it today".', ['words', 'got_it_first_time', 'added', 'bumped']),
  'coach.instant_line': e('coach', 'Full Coach ✏️ Check: Jev\'s instant read shown while Claude\'s check was pending (docs/CHAT.md "Instant read on ✏️ Check"): outcome = clean | flagged (unsure shows nothing), flags = how many, ms = from the tap, cached.', ['outcome', 'flags', 'ms', 'cached']),
  'coach.mode': e('coach', 'Switched the Coach\'s mode: mode = full | quick (⚡ Quick check, beta); remembered per device.', ['mode']),
  'coach.quick_attempt': e('coach', '⚡ Quick check: one attempt read by Jev (no Claude). attempt = 1-based try; result = read | offline | failed; route = clean | flagged | unsure; passed = ✓ Natural; tone = good | amber | red; issues = issue pills shown; hints = hint levels revealed so far; meaning = an intended English was given; spoken; cached; ms.', ['attempt', 'result', 'route', 'passed', 'tone', 'issues', 'hints', 'meaning', 'spoken', 'cached', 'ms']),
  'coach.quick_help': e('coach', '⚡ Quick check: Claude\'s on-demand help — kind = hint | answer | explain | explain_anyway; level = hint level (1 where · 2 what kind · 3 the fix); attempt; result = shown | offline | failed; cached.', ['kind', 'level', 'attempt', 'result', 'cached']),
  'coach.quick_finish': e('coach', '⚡ Quick check: an attempt read ✓ Natural — attempts = tries it took, hints = hint levels used, answer_shown = Show the answer was used.', ['attempts', 'hints', 'answer_shown']),
  'coach.quick_go_further': e('coach', '⚡ Quick check: "Go further" opened the full Coach (✏️ Check) on the attempt (attempt, passed).', ['attempt', 'passed']),
  'coach.mistake_lesson_written': e('coach', 'A coach mistake lesson was written (exercises, distinct types, model rounds incl. repairs).', ['exercises', 'types', 'rounds'], { server: true }),
  'claude.thread_open': e('chat', 'Opened a Claude thread (the unified thread view; context_kind = general | card | practice | chat_message | reader | exercise; source = coach | coach_link | chats | card | link | claude_tab (the learner\'s ✦ Claude tab); resumed = continued an existing thread rather than a new one).', ['context_kind', 'source', 'resumed']),
  'claude.message_send': e('chat', 'Sent a message in a Claude thread (context_kind; intent = ask | check | explain | translate; offline = queued until a connection; chip = sent from a suggestion chip; spoken = said with 🎤).', ['context_kind', 'intent', 'offline', 'chip', 'spoken']),
  'claude.thread_action': e('chat', 'Did something to a Claude thread from its screen (action = new: started a fresh chat about the card | switch: opened an earlier one from "Earlier about 银行"; context_kind).', ['action', 'context_kind']),
  'claude.undo_card_edit': e('study', 'Undid an edit Claude made to the card in Ask Claude ("✓ Claude edited this card · Undo").', ['context_kind']),
  'claude.added_card_open': e('study', 'Tapped a word of Claude\'s "✓ Added 2 cards" line (cards Claude made in a chat) → the language explorer on it (surface = thread | card_sheet | coach; count = cards on that line).', ['surface', 'count']),
  'claude.tool_result_open': e('study', 'Tapped a line under a Claude reply to open what it made (docs/CHAT.md "Tool lines you can tap"): kind = lesson | card | cards | bumped | edited; context = the thread\'s context kind (card | general | coach | reader | exercise | chat_message …).', ['kind', 'context']),
  'nav.toast_open': e('study', 'Tapped "Open ›" on a toast to go to what just happened (docs/STUDY_SESSION.md "Open ›"): kind = added (✓ Added to <deck>) | bumped (⚡ … added to today); target = card | deck | up_next; surface = where the toast was (explorer, add_chunk, chat_flashcards, idioms…).', ['kind', 'target', 'surface']),
  'claude.reply_shown': e('chat', 'A Claude reply on screen in the thread view: first_text_ms = from sending (or the screen first seeing it pending) to its first words, done_ms = to the whole reply, via = socket (live claude_turn events) | poll (GET ?since=); intent of the message it answers.', ['first_text_ms', 'done_ms', 'via', 'intent', 'context_kind']),
  'claude.practice_start': e('chat', 'Started a role-play with Claude — a practice thread, Claude speaks first (source = chats: ✏️ → Practice a situation | card: 🎭 Roleplay this word | claude_page: the Claude page\'s New practice chat | chat_link: an old "new chat with Claude" link; preset = the situation picked (restaurant, taxi…) | custom | card; level = beginner | intermediate | advanced).', ['source', 'preset', 'level']),
  'claude.discuss_open': e('chat', 'Discuss with Claude on a chat message: the message\'s Claude thread opened as a sheet over the chat (resumed = its earlier thread continued rather than a new one).', ['resumed']),
  'claude.share_with_tutor': e('chat', 'Shared a Claude chat with the tutor or hid it (on = she can read it now; scope = thread: the thread ⋯ → Share with my tutor / Hide from my tutor | account: Settings → Chat → "Your tutor can see", visibility = card_only | all | none).', ['on', 'scope', 'visibility', 'context_kind']),
  'claude.tab_open': e('chat', 'Opened the learner\'s ✦ Claude tab (a new chat with Claude, docs/CHAT.md "The Claude tab"): listening = 🎤 started dictating at once | false = it stayed on typing (offline, no microphone; a refused permission shows as voice_input.used blocked = denied) — apps before Nov 2026 (the tab became ＋ Add; the Claude box is on the Chats tab).', ['listening'], { replacedBy: 'add.open' }),
  'add.open': e('add', 'Opened the learner\'s ＋ Add tab (docs/ADD_TAB.md).', []),
  'add.word_input': e('add', 'Looked up a word from the ＋ Add tab\'s "Add a word" card (method = photo | type | say_zh | say_en; kind = chinese: straight to the explorer | other: English / pinyin → candidate words).', ['method', 'kind']),
  'add.word_added': e('add', 'A word looked up from the ＋ Add tab became a card or joined today\'s study (via = card: + Add as card | bump: ⚡ Study it today), from the explorer opened there.', ['via']),
  'add.content_request': e('add', 'Asked for new content from a ＋ Add tab tile (kind = reader | lesson | audio | clips | picture_hunt | deck | ask; format = an audio lesson\'s dialogue | sleep | story; ok = the request was accepted; spoken = said with 🎤).', ['kind', 'format', 'ok', 'spoken']),
  'ocr.words': e('add', 'Read the Chinese on a photo for the ＋ Add tab (found_count = lines found; via = server: POST /api/ocr/words | device: the Lab app\'s on-device recognizer; ms = how long it took; ok = false when reading failed).', ['found_count', 'via', 'ms', 'ok']),
  'chats.open': e('chat', 'Opened a row of the unified Chats tab (kind = tutor | student | claude).', ['kind']),
  'chats.filter': e('chat', 'Picked a filter chip on the Chats tab (filter = all | people | claude) — apps before Nov 2026 (the chips are gone: people first, a divider, then Claude).', ['filter'], { replacedBy: 'chats.open' }),
  'chats.context_info': e('chat', 'Tapped a Claude row\'s context emoji on the Chats tab (action = show: the popover with the full text | open: its "Open card / story / lesson ›"; context_kind).', ['context_kind', 'action']),
  'chats.compose_send': e('chat', 'Sent from the Chats tab\'s bottom box to Claude — a new thread (intent = ask | check | explain | translate; offline = queued until a connection; spoken = said with 🎤; chip = one of the box\'s suggestion chips, A useful phrase / Quiz me / A short story).', ['intent', 'offline', 'spoken', 'chip']),
  'chats.compose_to_person': e('chat', 'The Chats tab\'s bottom box switched "To:" from Claude to a tutor: that chat opened with the text as its draft — apps before Nov 2026 (the box always goes to Claude; ✏️ New chat reaches a person).', ['had_text'], { replacedBy: 'chats.open' }),
  'chat.open_in_coach': e('chat', 'Opened a chat message in the Sentence Coach (menu item, the bubble chip or the How-to-say-it-better sheet).', ['source', 'action']),

  // ── decks ──────────────────────────────────────────────────────────────
  'deck.create': e('decks', 'Created a deck.', ['source']),
  'deck.generate': e('decks', 'Generate with Claude.', []),
  'deck.note_add': e('decks', 'Added a note by hand.', []),
  'deck.note_edit': e('decks', 'Edited a note.', ['where']),
  'deck.paste_list': e('decks', 'Saved a pasted word list.', ['added', 'updated', 'skipped', 'failed']),
  'deck.source_add': e('decks', '"+ Add as card" (or Add N cards) saved straight into a source deck, no deck picker (shared/decks/source-decks.ts; deck_key = readers / chats / sentences / claude / explorer / practice, surface = the sheet, count = cards, source_deck = always true).', ['deck_key', 'surface', 'count', 'source_deck', 'existing']),
  'deck.source_change': e('decks', '"Change" after a source-deck add: the just-added card(s) moved to another deck (deck_key = the source deck it left).', ['deck_key', 'surface', 'count']),
  'deck.enrich_words': e('decks', '"Write them with Claude" in Paste a list.', ['words']),
  'deck.reorder': e('decks', 'Moved a deck in the study queue.', ['how']),
  'deck.export_anki': e('decks', 'Exported to Anki.', ['kind']),
  'deck.search': e('decks', 'Searched cards on the Decks tab.', ['results', 'server']),
  'deck.share': e('decks', 'Shared / updated a deck copy for a student.', ['update']),
  'deck.check_issue_applied': e('decks', 'Applied a word check fix ("⚠ Possible issue" → Apply fix).', ['field', 'kind', 'where']),
  'deck.check_issue_dismissed': e('decks', 'Dismissed a word check issue.', ['field', 'kind', 'where']),
  'deck.check_started': e('decks', 'Started "Check for errors" on a deck.', ['words', 'scope']),
  'deck.check_applied': e('decks', 'Applied fixes from a deck check.', ['count', 'source', 'scope']),
  'card.picture_generate': e('decks', 'Asked for a generated picture on a card (🖼 Add picture / Regenerate; where = edit | hub | deck).', ['regenerate', 'where']),
  'card.picture_upload': e('decks', 'Put their own picture on a card (camera = taken with the camera, else picked from the phone).', ['camera', 'where']),
  'card.picture_remove': e('decks', 'Took the picture off a card.', ['where']),
  'card.picture_open': e('study', 'Tapped a card picture to see it big (side = front | back).', ['side', 'card_type']),
  'deck.illustrate': e('decks', 'Started "Illustrate this deck" (pictures = how many were asked for).', ['pictures']),
  'deck.illustrate_new': e('decks', 'Turned a deck\'s "Illustrate new cards" on / off.', ['on']),
  'folder.create': e('decks', 'Made a folder (decks / library lessons / readers).', ['kind', 'nested']),
  'folder.rename': e('decks', 'Renamed a folder.', ['kind']),
  'folder.delete': e('decks', 'Deleted a folder (its items go to Unfiled).', ['kind', 'items']),
  'folder.move_items': e('decks', 'Moved items into a folder (or Unfiled).', ['kind', 'count', 'unfiled']),
  'folder.move_folder': e('decks', 'Moved a folder inside another folder (or to the top level).', ['kind', 'depth']),

  // ── settings ───────────────────────────────────────────────────────────
  'settings.change': e('settings', 'Changed a setting (`setting` names it, `value` an enum).', ['setting', 'value']),
  'settings.revisit_changed': e('settings', 'Changed the "Lessons & readers" settings — revisit gaps / new lessons a day (or reset them) — apps before Oct 2026; the settings are gone (lessons revise until right first time).', ['fields', 'reset', 'new_lessons_per_day'], { replacedBy: 'lesson.complete' }),
  'settings.new_card_order': e('settings', 'Changed "Order new cards by" (Settings → New cards): which new words come first (incl. everyday words before formal ones), whether a word of known characters starts with English → Chinese, and whether new words start by ear (or reset it). Props = the switch changed and the switches after the change.', ['field', 'reset', 'new_characters_first', 'new_words_first', 'most_common_first', 'sentences_last', 'known_characters_english_first', 'everyday_first', 'new_words_by_ear']),
  'settings.analytics': e('settings', 'Turned usage data sharing on / off.', ['on']),
  'settings.day_rollover': e('settings', 'Changed "New day starts at" (Settings → Study; shared/study/studyDay.ts): hour = 0 (midnight) – 6, from = the hour before, reset = back to the default (4 am).', ['hour', 'from', 'reset']),
  'settings.listening_speed': e('settings', 'Changed "Listening speed" (Settings → Study; shared/study/listeningSpeed.ts): field = target | as_made | ramp | ramp_max; target_pct = the share of natural speech stored clips now play at (null = as made); ramp = "Speed up slowly" on; ramp_max_pct = its max.', ['field', 'target_pct', 'ramp', 'ramp_max_pct']),
  'settings.sentence_style': e('settings', 'Changed "Example sentence style" (Settings → Study; shared/study/sentenceStyle.ts): style = standard | everyday | casual, from = the style before. Applies to new example sentences only.', ['style', 'from']),
  'settings.tone_check': e('settings', 'Changed "Tone check" (Settings → Study; shared/pronunciation/toneCheck.ts): mode = fussy | normal | off, from = the mode before.', ['mode', 'from']),
  'settings.full_sync': e('settings', 'Ran a full sync by hand.', []),
  'settings.debug_report': e('settings', 'Sent a debug report by hand.', []),
  'settings.sign_out_all': e('settings', 'Signed out of all devices (Settings → Sign out of all devices; every session of the account revoked).', []),

  // ── feedback (docs/FEEDBACK.md) ─────────────────────────────────────────
  'feedback.open': e('feedback', 'Opened the Send feedback sheet (via = shake | menu | shortcut | vr | fab | settings).', ['via']),
  'feedback.sent': e('feedback', 'Sent in-app feedback (kind = feedback | bug; queued = saved offline, sent later).', ['via', 'kind', 'has_screenshot', 'queued']),
  'feedback.instant_shown': e('feedback', 'Instant feedback (docs/INSTANT_FEEDBACK.md, Jev) was shown: surface = read_sentence | sentence_making | translate | oral; outcome = clean | flagged | unsure; flags = how many; quiet = nothing was shown (a read with nothing wrong — docs/INSTANT_FEEDBACK.md "Quiet when clear"); cached; ms = the request; where = session | homework | lesson | sentence_row; better = where P(a better way) fell (lt20 | 20_35 | 35_50 | ge50); target = sentence_making\'s worst target word (correct | misused | missing); soft = the soft "A teacher might phrase it differently" line was shown (docs/INSTANT_FEEDBACK.md "Make a sentence: instant ✓ first").', ['surface', 'outcome', 'flags', 'quiet', 'cached', 'ms', 'where', 'better', 'target', 'soft']),
  'feedback.instant_better_auto': e('feedback', 'The instant-feedback line made the better version automatically (a flag / Mostly clear → the small model, no tap; surface, outcome = the route); result = ready | same | failed | offline, ms = how long it took.', ['surface', 'outcome', 'result', 'cached', 'ms', 'where']),
  'feedback.instant_better_open': e('feedback', 'Expanded the better version under an instant-feedback pill (tapped the ✨ pill or the grey line; surface, outcome).', ['surface', 'outcome', 'where']),
  'feedback.instant_coach': e('feedback', 'Opened the sentence in the Coach from an instant-feedback line (the small "Open in Coach ›" link; surface, outcome; quiet = the old 💬 Coach pill of a clean read).', ['surface', 'outcome', 'quiet', 'where']),
  'feedback.instant_practise': e('feedback', 'Said the better version aloud (▶ + 🎤 Say it in the expanded better version): result = right | close | wrong.', ['surface', 'result', 'where']),
  'feedback.pill_tap': e('feedback', 'Tapped an instant pill on a checked answer (docs/INSTANT_FEEDBACK.md "Pills Claude sees"): surface, pill = its id, state = plain | agreed | cleared | checked_again | flagged (Claude\'s word on it).', ['surface', 'pill', 'state', 'where']),
  'feedback.pill_reason': e('feedback', 'A tapped pill\'s 1–2 line reason came back: result = shown | offline | failed; cached; ms.', ['surface', 'pill', 'result', 'cached', 'ms', 'where']),

  // ── notifications ──────────────────────────────────────────────────────
  'notification.tapped': e('notifications', 'Opened the app from a notification.', ['kind']),

  // ── errors shown to the user ───────────────────────────────────────────
  'error.shown': e('errors', 'An error message was shown to the user.', ['code', 'where', 'status']),

  // ── sign-in ────────────────────────────────────────────────────────────
  'auth.signed_out_detected': e('auth', 'A request to our API answered 401 while this device thought it was signed in: the app now shows the "You\'re signed out" banner (platform = web | lab; where = which kind of request found it: sync | transcribe | ai | analytics | feedback | chat | media | profile | other). Once per signed-out spell.', ['platform', 'where']),
  'auth.session_renewed': e('auth', 'A sign-in session in use was renewed to 30 days from now (sliding sessions; days_left = what it had left).', ['days_left'], { server: true }),
  'auth.email_code': e('auth', 'Sign in with an e-mail code (Google is blocked in mainland China): step = start | verify; outcome = sent | ok | invalid_request | invalid_code | invite_only | rate_limited | network | unavailable. Never the address or the code.', ['step', 'outcome']),
  'auth.unsynced_warning': e('auth', 'Sign-out / a different account signing in found data that hasn\'t uploaded yet and asked first (reason = sign_out | switch_account; choice = sync_first | sign_out_anyway | sign_back_in | discard | cancel).', ['reason', 'choice', 'reviews', 'recordings', 'other']),
  'app.moved_banner': e('app', 'The old web address\'s "The app has moved to zh.jeromelanguage.com" banner (docs/ARCHITECTURE.md "Addresses"): action = shown | open | dismiss; synced = nothing was waiting to upload.', ['action', 'synced']),

  // ── the Spanish app (docs/SPANISH_APP.md; platform es-android) ──────────
  'es.sign_in': e('es', 'The Spanish app\'s sign-in finished: outcome = ok | not_es (the session was not a Spanish account: refused) | other_account (another account\'s ratings on the phone had not uploaded: refused) | invite_only | failed.', ['outcome']),
  'es.study_start': e('es', 'Opened the Spanish study session: due = cards due today, new_cards = of them new, mode = all | speaking (首页 → 口语卡片: the speaking cards only).', ['due', 'new_cards', 'mode']),
  'es.card_rated': e('es', 'Rated a Spanish card: rating 0–3, card_type, queue = its queue before the rating, time_ms = shown → rated.', ['rating', 'card_type', 'queue', 'time_ms']),
  'es.study_end': e('es', 'Left the Spanish study session: reviews, duration_ms, reason = done (no cards left) | back, mode = all | speaking.', ['reviews', 'duration_ms', 'reason', 'mode']),
  'es.audio_play': e('es', 'Played a Spanish card\'s clip: card_type, auto = the listening card played it by itself, result = ok | failed (offline and not on the phone, or gone).', ['card_type', 'auto', 'result']),
  'es.speaking_take': e('es', 'A take on a 口语卡片 (the Chinese → Spanish speaking card): via = live | upload | offline | failed | signed_out | silent (how its words came back; silent = nothing said, never uploaded), verdict = right | accent | close | wrong | empty | none (shared/es/answer.ts; none = no words), duration_ms, live_error = why live gave nothing (EsSoniox.errorKind enum).', ['via', 'verdict', 'duration_ms', 'live_error']),
  'es.speaking_play': e('es', 'Played a clip on a revealed 口语卡片 to compare: which = model (the card\'s es-ES clip) | mine (her own take).', ['which']),
  'es.mic_permission': e('es', 'Answered the Spanish app\'s microphone prompt (granted).', ['granted']),
  'es.debug_report': e('es', 'Sent a debug report from the Spanish app\'s Settings (ok = the server took it).', ['ok']),
  'es.sign_out': e('es', 'Signed out of the Spanish app: unsynced = ratings not uploaded yet (they stay on the phone).', ['unsynced']),
  'es.roleplay_start': e('es', 'Started a 情景对话 voice role-play: scenario = its id (custom = 自定义), level = A2 | B1, result = ok | offline | failed.', ['scenario', 'level', 'result']),
  'es.roleplay_turn': e('es', 'Said one line in a 情景对话 role-play: n = her turn number, result = ok | empty (nothing heard) | offline | failed, wait_ms = she let go of the mic → Claude\'s line playing (or shown), voiced = the line came with its voice and it played, via = live | upload (how her speech was transcribed).', ['n', 'result', 'wait_ms', 'voiced', 'via']),
  'es.roleplay_end': e('es', 'Ended a 情景对话 role-play with 结束: turns = her lines, corrections = items in the summary, duration_ms, result = ok | offline | failed.', ['turns', 'corrections', 'duration_ms', 'result']),
  'es.roleplay_card_added': e('es', 'Tapped "＋ 加成口语卡片" on a role-play correction (ok = the note was made).', ['ok']),
  'es.shadow_start': e('es', 'Opened 跟读 (shadowing): sentences = in this sitting (from her own cards).', ['sentences']),
  'es.shadow_take': e('es', 'A 跟读 take (she repeated a sentence): via = live | upload | offline | failed | signed_out | silent, verdict = right | accent | close | wrong | empty | none (shared/es/answer.ts against the sentence), duration_ms, speed = 0.75 | 1.', ['via', 'verdict', 'duration_ms', 'speed']),
  'es.shadow_play': e('es', 'Played on 跟读: which = model (the sentence\'s clip) | mine (her take) | both (the clip, then her take), speed = 0.75 | 1.', ['which', 'speed']),
  'es.shadow_rated': e('es', 'Rated herself on a 跟读 sentence: rating = ok (跟上了) | again (还要练).', ['rating']),
  'es.shadow_end': e('es', 'Left 跟读: practised = sentences rated, duration_ms.', ['practised', 'duration_ms']),
  'es.drill_start': e('es', 'Started a 动词变位 drill set: set = its id, mode = speech (transcribed) | self (she says whether she said it right: offline), timer = seconds per prompt (0 = none).', ['set', 'mode', 'timer']),
  'es.drill_answer': e('es', 'Answered a 动词变位 prompt: set, tense, result = right | verb_ok | other_form | wrong | empty (shared/es/drills.ts) | self_right | self_wrong | timeout, ms = prompt shown → answered, mode = speech | self.', ['set', 'tense', 'result', 'ms', 'mode']),
  'es.drill_end': e('es', 'Left a 动词变位 drill set: set, answered, right, best_streak (in a row), duration_ms, done = every prompt answered.', ['set', 'answered', 'right', 'best_streak', 'duration_ms', 'done']),
  'es.drill_overruled': e('es', 'Tapped 其实我说对了 on a 动词变位 result (the recogniser got it wrong; it counts as right): set, tense.', ['set', 'tense']),
  'es.account_created': e('es', 'A Spanish-app account was created at sign-in (invited = an es invite admitted it; false = ADMIN_EMAIL).', ['invited'], { server: true }),
  'es.note_created': e('es', 'A Spanish note was created through POST /api/es/notes (filled = Claude wrote the empty fields).', ['filled'], { server: true }),
  'es.cards_added': e('es', 'Her own Claude added Spanish cards in bulk (MCP es_add_cards → POST /api/es/notes/batch): count = notes created, skipped = duplicates left out, failed = refused by the card standard.', ['count', 'skipped', 'failed'], { server: true }),
  'es.deck_created': e('es', 'Her own Claude made a Spanish deck (MCP es_create_deck / es_add_cards deck_name → POST /api/es/decks).', [], { server: true }),
  'es.study_today_set': e('es', 'Her own Claude put Spanish cards first in today\'s study (MCP es_study_today → POST /api/es/study-today; kind = review | speaking, count = notes added, already = already first).', ['kind', 'count', 'already'], { server: true }),
  'es.capture_saved': e('es', '「我没说出口的话」: noted something she couldn\'t say (source = typed | spoken; offline = kept on the phone to upload later). Never the text.', ['source', 'offline']),
  'es.capture_used': e('es', '「我没说出口的话」: ✓ 用上了 — she used a captured sentence in real life (days = study days since she noted it).', ['days']),
  'es.capture_play': e('es', '「我没说出口的话」: ▶ the Spanish version of a capture (result = ok | failed).', ['result']),
  'es.capture_created': e('es', '「我没说出口的话」: a capture reached the server (POST /api/es/captures; source = typed | spoken).', ['source'], { server: true }),
  'es.capture_processed': e('es', '「我没说出口的话」: the es-jobs capture job finished (outcome = ready | failed; attempts = job runs).', ['outcome', 'attempts'], { server: true }),
  'es.monologue_take': e('es', '一分钟独白: a monologue take ended (duration_ms; via = live | upload | offline | none — how its words came; result = sent | queued (offline: kept on the phone to send later) | too_short | silent | failed).', ['duration_ms', 'via', 'result']),
  'es.monologue_feedback': e('es', '一分钟独白: the feedback came back (result = ok | failed | offline; corrections = items; wpm = words per minute, pauses = pauses ≥ 0.7 s — the computed fluency, -1 when unknown).', ['result', 'corrections', 'wpm', 'pauses']),
  'es.monologue_play': e('es', '一分钟独白: ▶ one of her own recordings (which = latest | past; result = ok | failed).', ['which', 'result']),
  'es.monologue_card_added': e('es', '一分钟独白: tapped "＋ 加成口语卡片" on a correction (ok = the note was made).', ['ok']),
  'es.errors_view': e('es', '我的常见错误: opened the screen (total = her counted mistakes; types = kinds with at least one).', ['total', 'types']),
  'es.errors_review': e('es', '我的常见错误: "专项练习" for one kind (tag = shared/es/errors.ts tag; cards = speaking cards in the practice; result = ok | empty | offline | failed).', ['tag', 'cards', 'result']),
  'es.monologue_analyzed': e('es', '一分钟独白: a monologue was analysed on the server (outcome = ready | failed; corrections; transcribed = the server transcribed the recording because the phone had no text).', ['outcome', 'corrections', 'transcribed'], { server: true }),

  // ── server (written by the worker) ─────────────────────────────────────
  'server.sentence_practice_events': e('server', 'Example-sentence practice events stored (🎤 attempts, hide / show again; docs/STUDY_SESSION.md "Sentence practice history").', ['count'], { server: true }),
  'server.audio_lesson_feedback': e('server', 'Audio-lesson feedback events stored ("Too hard", back / next a section; docs/AUDIO_LESSONS.md "Feedback while listening").', ['count'], { server: true }),
  'server.in_person_created': e('server', '🤝 An in-person game was made (activity_kind; record).', ['activity_kind', 'record'], { server: true }),
  'server.in_person_audio_kept': e('server', '🤝 An in-person game’s recording was stored (bytes).', ['bytes'], { server: true }),
  'server.conversation_audio_kept': e('server', 'A conversation recorded with "🎙 Keep the audio" was stored (bytes).', ['bytes'], { server: true }),
  'server.conversation_saved': e('server', 'A conversation-helper session was saved for the first time (kind = table | call; words; minutes).', ['kind', 'words', 'minutes'], { server: true }),
  'server.sentence_topup': e('server', 'A sentence top-up job added example sentences to a word\'s set: reason (fresh | few | known | listen | production), added = sentences stored, structured = how many use one of the learner\'s lesson structures, want = simple when it asked for simple ones (Listen in context short of them).', ['reason', 'added', 'structured', 'want'], { server: true }),
  'server.content_created': e('server', 'A deck / notes / lesson / reader was created through the API.', ['kind', 'count', 'via'], { server: true }),
  'server.audio_lesson_built': e('server', 'An audio lesson finished rendering.', ['format', 'minutes', 'clips', 'lesson_clips', 'say_points'], { server: true }),
  'server.podcast_transcribed': e('server', 'A podcast episode finished transcribing, or failed (docs/PODCASTS.md; stage = where it failed).', ['ok', 'stage', 'minutes', 'segments'], { server: true }),
  'server.podcast_feed_fetched': e('server', "A podcast app fetched a user's private audio-lesson feed.", ['items'], { server: true }),
  'server.user_audio_transcribed': e('server', '🎧 My audio: an uploaded file\'s transcript was finished, or failed (stage = where it failed, minutes, segments).', ['ok', 'stage', 'minutes', 'segments'], { server: true }),
  'server.recording_cards_started': e('server', '✨ Cards from a recording: a new suggestions job (kind, lines = transcript lines, fresh = asked again).', ['kind', 'lines', 'fresh'], { server: true }),
  'server.recording_cards_ready': e('server', '✨ Cards from a recording: the suggestions were made, or failed (ok; words / phrases / names suggested; candidates = deterministic new words; ms).', ['kind', 'ok', 'words', 'phrases', 'names', 'candidates', 'ms'], { server: true }),
  'server.recording_cards_added': e('server', '✨ Cards from a recording: notes made from the ticked suggestions (cards, failed, new_deck).', ['kind', 'cards', 'failed', 'new_deck'], { server: true }),
  'server.real_voices_indexed': e('server', '🎧 Real voices: a source\'s words were indexed (kind = podcast / video / upload / call; segments, terms = index rows; clip = an MP3 frame table was built; ms = time taken).', ['kind', 'segments', 'terms', 'clip', 'ms'], { server: true }),
  'server.watch_transcribed': e('server', '📺 Watch: a video\'s transcript was finished, or failed (docs/WATCH.md; stage = where it failed, chunks = windows read, skipped = windows given up on).', ['ok', 'stage', 'minutes', 'lines', 'chunks', 'skipped'], { server: true }),
  'server.homework_assigned': e('server', 'Homework assignments were written for a student.', ['kind', 'mode', 'count'], { server: true }),
  'server.homework_self_assigned': e('server', 'A learner set himself homework on his own lesson / reader / deck (POST /api/me/homework — the app\'s "📌 Add to my homework" or the MCP add_to_my_homework / create_custom_lesson as_homework).', ['kind', 'mode', 'count'], { server: true }),
  'server.pill_review': e('server', 'A Claude check reviewed the instant pills the learner saw (docs/INSTANT_FEEDBACK.md): surface; agreed / disagreed = how many pills; vetoed = strong flags that turned a ✓ into ≈ (Claude agreed, or never answered); checked_again = strong flags Claude overruled under a ✓; unreviewed = strong flags it never answered.', ['surface', 'agreed', 'disagreed', 'vetoed', 'checked_again', 'unreviewed', 'cached'], { server: true }),
  'server.pill_reason': e('server', 'One tapped pill\'s reason (POST /api/instant-feedback/explain): surface, pill, cached, ms, claude = agree | disagree | none (Claude\'s word on the pill, when the app sent it).', ['surface', 'pill', 'cached', 'ms', 'claude'], { server: true }),
  'server.you_said_english': e('server', 'One "You said" English request (POST /api/you-said/english): outcome = shown | failed | rate_limited; cached (a sentence translated before); alternative (a second reading came with it); ms.', ['outcome', 'cached', 'alternative', 'ms'], { server: true }),
  'server.coach_quick_help': e('server', 'One ⚡ Quick check help (POST /api/coach/quick-help): cached, ok = Claude found nothing to change, pills = how many the app sent, ms.', ['cached', 'ok', 'pills', 'ms'], { server: true }),
  'server.sentence_check': e('server', 'One sentence_making check (POST /api/lessons/sentence-feedback): cached (the check came from the cache), ms = the whole request, jev_ms = the wait for the server\'s own instant read (capped at 1 s), check_ms = the check itself (Claude, or the cache), jev = clean | flagged | unsure | none | late (the read missed its 1 s budget).', ['cached', 'ms', 'jev_ms', 'check_ms', 'jev'], { server: true }),
  'server.answer_check_skipped': e('server', 'A lesson answer check asked with skip_if_quiet (a card\'s sentence row, docs/STUDY_SESSION.md "Instant read first") was answered by the instant read alone — Claude never called: surface; reason = quiet (the read found nothing wrong); cached = the read came from the cache.', ['surface', 'reason', 'cached'], { server: true }),
  'server.instant_feedback': e('server', 'One instant-feedback request (POST /api/instant-feedback, docs/INSTANT_FEEDBACK.md): surface, outcome = clean | flagged | unsure | none, flags = how many, cached, ms, reason = unavailable | failed when there was no result.', ['surface', 'outcome', 'flags', 'cached', 'ms', 'reason', 'route'], { server: true }),
  'server.ai_call': e('server', 'One model call: model, tokens and an estimated cost.', ['provider', 'model', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'cost_usd', 'status', 'route'], { server: true }),
  'server.mc_generated': e('server', 'A card asked for multiple-choice options and the server generated them (services/multiple-choice.ts): via = card, ms, ok = stored (false = the model call failed).', ['via', 'ms', 'ok'], { server: true }),
  'server.mc_prefetch': e('server', 'The sync asked for multiple-choice options ahead of study: asked = notes sent, queued = notes without options put on card-check-queue.', ['asked', 'queued'], { server: true }),
  'server.claude_turn': e('server', 'One Claude chat reply (surface = ask, coach, coach_ask or discuss): model_tier sonnet, opus or haiku, total_ms of the whole agent loop, first_token_ms when streamed (Claude threads), inline = a thread reply started in the request that asked (false = the watchdog / a retry on coach-reply-queue; absent for the synchronous routes), model rounds, input tokens (uncached incl. cache writes), cache reads / writes.', ['surface', 'model_tier', 'first_token_ms', 'inline', 'total_ms', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'rounds', 'route'], { server: true }),
  'server.claude_memory': e('server', "Claude memory (docs/CHAT.md \"Claude threads\" → \"Memory\"): one background model call — kind = summary (a thread's rolling summary after a reply) or digest (the learner's notes + recent-chats index, daily or after 5 new summaries); tokens and how long it took.", ['kind', 'input_tokens', 'output_tokens', 'ms', 'route'], { server: true }),
  'server.push_sent': e('server', 'A push notification was sent.', ['channel', 'kind', 'ok'], { server: true }),
  'server.email_sent': e('server', 'An e-mail was sent.', ['kind', 'ok'], { server: true }),
  'server.word_tags_batch': e('server', 'One batch of the AI word tags (transitivity + register + Everyday speech) was run: batch_size = notes in it, notes tagged, tags shown (not low confidence, or Everyday speech), everyday = notes called Everyday speech, tokens, estimated cost; via = create | edit | backfill.', ['batch_size', 'tagged', 'shown', 'everyday', 'input_tokens', 'output_tokens', 'cost_usd', 'via'], { server: true }),
  'server.word_tags_backfill': e('server', "Untagged (or outdated-version) notes were queued for the AI word tags (via = sync — the hourly background fill — or api — POST /api/notes/word-tags/backfill / MCP).", ['queued', 'via'], { server: true }),
  'server.explanations_rewritten': e('server', 'Card explanations (fun_facts) were rewritten in plain reference style: count = notes changed, skipped = notes left as they were (the rewrite still read as a performance, or the call failed); via = job (POST /api/me/notes/rewrite-explanations) | polish (one repair round on an AI-written card).', ['count', 'skipped', 'via'], { server: true }),
  'server.prepared_activities': e('server', 'In-call activities were prepared for a student\'s next lesson (trigger = lesson | nightly | manual; count written, refused after repair, model rounds, tokens, ms).', ['trigger', 'count', 'refused', 'rounds', 'input_tokens', 'output_tokens', 'ms'], { server: true }),
  'server.game_feedback': e('server', '🎲 Game feedback: the after-the-call job wrote a call’s feedback (items = how many; ok = the model answered; ms). Never the words.', ['items', 'ok', 'ms'], { server: true }),
  'server.recording_check': e('server', 'A pronunciation recording was checked (transcript + Azure score).', ['scored', 'match', 'note', 'audio_ms'], { server: true }),
  'server.pronunciation_assess': e('server', 'A live tone check of a spoken answer (POST /api/pronunciation/assess; services/pronunciation/live-assess.ts): result = scored | over_budget | busy | unsupported_audio | too_long | too_short | not_configured | failed | rate_limited; audio_ms = audio sent to Azure (the F0 monthly budget); ms = the Azure call; chars_n = reference characters.', ['result', 'audio_ms', 'ms', 'chars_n'], { server: true }),
  'server.coach_auto_detect': e('server', 'A coach conversation started WITHOUT an action (old clients).', [], { server: true, replacedBy: 'coach.start' }),
  'server.study_session_api': e('server', 'POST /api/study/sessions — kept only for old clients.', [], { server: true, replacedBy: 'study.session_start' }),
} as const satisfies Record<string, AnalyticsEventDef>;

export type AnalyticsEventName = keyof typeof ANALYTICS_EVENTS;

export const ANALYTICS_EVENT_NAMES = Object.keys(ANALYTICS_EVENTS) as AnalyticsEventName[];

export function isAnalyticsEvent(name: unknown): name is AnalyticsEventName {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(ANALYTICS_EVENTS, name);
}

/** Events a client may send (server events are refused from clients). */
export function isClientEvent(name: unknown): name is AnalyticsEventName {
  return isAnalyticsEvent(name) && !(ANALYTICS_EVENTS[name] as AnalyticsEventDef).server;
}

/**
 * Screens that were replaced by a newer one: an old screen still being visited
 * is "old path still in use". Keys and values are route patterns (screenName()).
 */
export const SCREEN_REPLACED_BY: Readonly<Record<string, string>> = {
  '/search': '/decks',
};

/** Where each app runs. `android-hybrid` is the Capacitor shell, `lab` the native app, `desktop` the Electron app (desktop/), `es-android` the Spanish app (android-lab/es-app/). */
export const ANALYTICS_PLATFORMS = ['web', 'pwa', 'android-hybrid', 'lab', 'desktop', 'es-android'] as const;
export type AnalyticsPlatform = (typeof ANALYTICS_PLATFORMS)[number];

/** off = nothing recorded; basic = no screen views / no per-card events; verbose = everything. */
export const ANALYTICS_LEVELS = ['off', 'basic', 'verbose'] as const;
export type AnalyticsLevel = (typeof ANALYTICS_LEVELS)[number];

/** High-volume events dropped at the `basic` level. */
export const VERBOSE_ONLY_EVENTS: readonly AnalyticsEventName[] = [
  'app.screen_view',
  'study.card_rated',
  'study.sentence_reveal',
  'homework.pass_item',
  'reader.word_tap',
  'explorer.push',
  'reader.audio_block',
  'chat.listening_play',
  'study.listen_context',
  'study.listen_context_shown',
];

export function parseAnalyticsLevel(raw: unknown): AnalyticsLevel {
  return typeof raw === 'string' && (ANALYTICS_LEVELS as readonly string[]).includes(raw.trim().toLowerCase())
    ? (raw.trim().toLowerCase() as AnalyticsLevel)
    : 'verbose';
}

export function eventAllowedAtLevel(name: string, level: AnalyticsLevel): boolean {
  if (level === 'off') return false;
  if (level === 'basic') return !(VERBOSE_ONLY_EVENTS as readonly string[]).includes(name);
  return true;
}

/** Days a usage event is kept (the worker's daily cron prunes older rows). */
export const USAGE_RETENTION_DAYS = 180;
