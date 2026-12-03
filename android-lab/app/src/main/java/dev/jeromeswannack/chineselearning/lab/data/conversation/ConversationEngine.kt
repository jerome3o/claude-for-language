package dev.jeromeswannack.chineselearning.lab.data.conversation

import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.Known
import dev.jeromeswannack.chineselearning.lab.core.WordFrequency
import dev.jeromeswannack.chineselearning.lab.core.cards.WordTags
import dev.jeromeswannack.chineselearning.lab.core.chinese.Segmenter
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationPopups
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSpeech
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationStruggle
import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupCandidate
import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupReason
import dev.jeromeswannack.chineselearning.lab.core.conversation.PopupState
import dev.jeromeswannack.chineselearning.lab.core.conversation.ConversationSearching
import dev.jeromeswannack.chineselearning.lab.core.conversation.SearchingState
import dev.jeromeswannack.chineselearning.lab.core.conversation.SpeakerRole
import dev.jeromeswannack.chineselearning.lab.core.conversation.StruggleFire
import dev.jeromeswannack.chineselearning.lab.core.conversation.StruggleState
import dev.jeromeswannack.chineselearning.lab.core.conversation.WordFacts
import dev.jeromeswannack.chineselearning.lab.core.conversation.WordStatus
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationLineDto
import dev.jeromeswannack.chineselearning.lab.data.api.ConversationWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.FindWordRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.FoundWordDto
import dev.jeromeswannack.chineselearning.lab.data.api.SearchingAnswerDto
import dev.jeromeswannack.chineselearning.lab.data.api.SearchingRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.StruggleAnswerDto
import dev.jeromeswannack.chineselearning.lab.data.api.StruggleLineDto
import dev.jeromeswannack.chineselearning.lab.data.api.StruggleRequestDto
import dev.jeromeswannack.chineselearning.lab.data.api.StruggleTriggerDto
import dev.jeromeswannack.chineselearning.lab.data.chars.CharDict
import dev.jeromeswannack.chineselearning.lab.data.chars.WordDict
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.UUID

/** What the device knows (web services/conversation/device.ts): word lists, his own cards, the dictionaries. */
class ConversationLexicon(
    val segment: (String) -> List<String>,
    val facts: (String) -> WordFacts,
    val describe: suspend (String) -> Pair<String, String>,
) {
    companion object {
        suspend fun load(app: LabApp): ConversationLexicon = withContext(Dispatchers.IO) {
            val dao = app.repo.dao
            val decks = dao.decks().map { it.id }.toHashSet()
            val notes = dao.allNotes().filter { it.deckId in decks }
            val cards = dao.cards()
            val statuses = ConversationPopups.statusIndex(notes.map { it.id to it.hanzi }, cards.map { Triple(it.noteId, it.queue, it.stability) })
            val dict = Segmenter.shipped
            val ranks = WordFrequency.shipped?.words ?: emptyMap()
            val tags = runCatching { WordTags.shipped }.getOrNull()
            val words = WordDict.of(app)
            val chars = CharDict.of(app)
            ConversationLexicon(
                segment = { text -> if (dict == null) emptyList() else Segmenter.texts(text, dict) },
                facts = { w -> ConversationPopups.facts(w, statuses, ranks, { dict?.costs?.containsKey(it) == true }, { WordTags.hskLevel(tags, it) }) },
                describe = { w ->
                    val fallback = Segmenter.autoPinyin(w).replace(" ", "")
                    if (w.codePointCount(0, w.length) == 1) {
                        when (val c = chars.lookup(w)) {
                            is CharDict.Lookup.Ok -> (c.record.readings.firstOrNull()?.pinyin ?: fallback) to c.record.meaning
                            else -> fallback to ""
                        }
                    } else when (val r = words.lookup(w)) {
                        is WordDict.Lookup.Ok -> r.record.pinyin to r.record.english
                        else -> fallback to ""
                    }
                },
            )
        }
    }
}

/** A word on screen (web ShownPopup). */
data class ShownPopup(
    val id: String,
    val hanzi: String,
    val pinyin: String,
    val english: String,
    val reason: PopupReason,
    val why: String,
    val sentence: String,
    val status: WordStatus,
    val repeats: Int,
    val at: Long,
)

/** One run of the word search, for `conversation.word_search` (enums / counts only; web WordSearchEvent). */
data class WordSearchEvent(val trigger: String, val jev: String, val routed: Boolean, val found: Boolean, val source: String, val outcome: String, val ms: Long) {
    fun props(where: String): Map<String, Any> = mapOf(
        "where" to where, "trigger" to trigger, "jev" to jev, "routed" to routed, "found" to found, "source" to source, "outcome" to outcome, "ms" to ms,
    )
}

/**
 * Port of frontend/src/services/conversation/helper.ts — the conversation helper's engine: utterances
 * in, pop-ups and the session's word list out. The rules are core's (ConversationPopups / Struggle /
 * Searching): an explicit word ask is answered at once ([findWord]); his other lines go to Jev at an
 * interval or after a struggle signal ([searching]), a router into the same word search.
 */
class ConversationEngine(
    private val lexicon: ConversationLexicon,
    private val scope: CoroutineScope,
    private val checkStruggle: suspend (StruggleRequestDto) -> StruggleAnswerDto,
    private val online: () -> Boolean,
    private val findWord: (suspend (FindWordRequestDto) -> FoundWordDto)? = null,
    private val searching: (suspend (SearchingRequestDto) -> SearchingAnswerDto)? = null,
    private val onWordSearch: (WordSearchEvent) -> Unit = {},
    private val onPopup: (ShownPopup) -> Unit,
    private val onPopupUpdate: (ShownPopup) -> Unit = {},
    private val onLine: (SpeakerRole, String, String?) -> Unit = { _, _, _ -> },
    private val onCalibrated: (String) -> Unit = {},
    private val onStruggleCheck: (kind: String, show: Boolean, outcome: String, ms: Long) -> Unit = { _, _, _, _ -> },
    var me: String? = null,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val lock = Any()
    var popups: PopupState = ConversationPopups.EMPTY
        private set
    private var struggle: StruggleState = ConversationStruggle.EMPTY
    private var searchState: SearchingState = ConversationSearching.EMPTY
    val lines = ArrayList<ConversationStruggle.Line>()
    /** Each line's place in the kept recording (ms; -1 unknown), in step with [lines]. */
    private val spans = ArrayList<LongArray>()
    /** "🎙 Keep the audio": the lines carry their times in the recording (the listener's sample clock). */
    @Volatile var recording = false
    val words = ArrayList<ConversationWordDto>()
    val speakersSeen = ArrayList<String>()
    private var calibration: MutableList<ConversationSpeech.Utterance>? = null
    private var calibrationStarted = 0L
    private val whys = HashMap<String, String>()

    val calibrating: Boolean get() = calibration != null

    fun startCalibration() {
        calibration = ArrayList()
        calibrationStarted = now()
    }

    fun finishCalibration(): String {
        val heard = calibration ?: emptyList()
        calibration = null
        val picked = ConversationSpeech.pickMe(heard)
        if (picked != null) me = picked
        val result = if (picked != null) "found" else "none"
        onCalibrated(result)
        return result
    }

    fun hear(u: ConversationSpeech.Utterance) {
        val fires = ArrayList<Pair<StruggleFire, String>>()
        var jevCheck = false
        synchronized(lock) {
            val at = now()
            u.speaker?.let { if (it !in speakersSeen) speakersSeen += it }
            calibration?.let { cal ->
                cal += u
                if (u.text.codePointCount(0, u.text.length) >= 4 || at - calibrationStarted >= CALIBRATION_MAX_MS) finishCalibration()
                return
            }
            val role = ConversationSpeech.role(u.speaker, me)
            lines += ConversationStruggle.Line(role, u.text, at)
            spans += longArrayOf(u.startMs, u.endMs)
            if (lines.size > 4000) {
                lines.subList(0, lines.size - 4000).clear()
                spans.subList(0, spans.size - 4000).clear()
            }
            onLine(role, u.text, u.speaker)
            popups = ConversationPopups.hear(popups, u.text, role, at, lexicon.segment(u.text), lexicon.facts)
            val asks = if (role == SpeakerRole.THEM) emptyList() else ConversationStruggle.detectAsks(u.text)
            if (role == SpeakerRole.THEM || (role == SpeakerRole.UNKNOWN && asks.isEmpty())) struggle = ConversationStruggle.themSpoke(struggle, at)
            val before = lines.subList(0, lines.size - 1).toList()
            var explicitAsk = false
            for (a in asks) {
                val explicit = findWord != null && ConversationStruggle.isExplicitAsk(a, before, at)
                explicitAsk = explicitAsk || explicit
                val (s, f) = ConversationStruggle.ask(struggle, a, at, explicit)
                struggle = s
                if (f != null) fires += f to u.text
            }
            // "Is he searching for a word?" — his lines, at an interval or after a struggle signal (Jev, a router).
            if (role != SpeakerRole.THEM && searching != null) {
                val (st, check) = ConversationSearching.noteMyLine(searchState, u.text, at, explicitAsk)
                searchState = st
                jevCheck = check != null
            }
        }
        for ((f, sentence) in fires) scope.launch {
            if (f.explicit && (f.kind == "how_say" || f.kind == "what_means")) runFindWord(f.kind, f.target, sentence, "ask", "none", now())
            else runCheck(f, sentence)
        }
        if (jevCheck) scope.launch { runSearching(u.text) }
        tick()
    }

    /** One Jev question about his last lines; a routed answer goes on to the word search (web runSearching). */
    private suspend fun runSearching(sentence: String) {
        val started = now()
        val ask = searching ?: return
        if (!online()) return
        val answer: SearchingAnswerDto? = try {
            val ctx = synchronized(lock) { ConversationSearching.context(lines.toList(), now()) }
            ask(SearchingRequestDto(ctx.map { StruggleLineDto(it.role.wire, it.text) }))
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            null
        }
        val outcome = answer?.outcome?.takeIf { it == "yes" || it == "partly" || it == "no" }
        val proceed = synchronized(lock) {
            val (st, go) = ConversationSearching.route(searchState, outcome, answer?.p_yes ?: 0.0, now())
            searchState = st
            go
        }
        val jev = outcome ?: "failed"
        if (!proceed) {
            onWordSearch(WordSearchEvent("jev", jev, false, false, "none", if (answer != null) "ok" else "failed", now() - started))
            return
        }
        runFindWord("searching", ConversationSearching.englishHint(sentence), sentence, "jev", jev, started)
    }

    /** The word he is looking for (an explicit ask, or a Jev-routed search) → a pop-up at once (web runFindWord). */
    private suspend fun runFindWord(kind: String, target: String?, sentence: String, trigger: String, jev: String, started: Long) {
        fun report(found: Boolean, source: String, outcome: String) =
            onWordSearch(WordSearchEvent(trigger, jev, trigger == "jev", found, source, outcome, now() - started))
        val find = findWord
        if (!online() || find == null) return report(false, "none", "offline")
        try {
            val ctx = synchronized(lock) { ConversationStruggle.context(lines.toList(), now()) }
            val word = find(FindWordRequestDto(StruggleTriggerDto(kind, target), ctx.map { StruggleLineDto(it.role.wire, it.text) }))
            report(word.found, if (word.found) word.source else "none", "ok")
            if (!word.found || word.hanzi.isBlank()) return
            synchronized(lock) {
                popups = ConversationPopups.addStruggle(
                    popups,
                    PopupCandidate(word.hanzi, sentence, if (trigger == "jev") PopupReason.SEARCHING else PopupReason.ASKED, lexicon.facts(word.hanzi).status, SpeakerRole.ME, now(), 1, true, word.pinyin, word.english),
                )
                whys[word.hanzi] = ConversationSearching.wordFoundWhy(kind, target, word.hanzi, word.pinyin, word.english)
            }
            tick()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            report(false, "none", "failed")
        }
    }

    private suspend fun runCheck(fire: StruggleFire, sentence: String) {
        val started = now()
        if (!online()) {
            onStruggleCheck(fire.kind, false, "offline", 0)
            return
        }
        try {
            val lineList = synchronized(lock) { ConversationStruggle.context(lines.toList(), now()) }
            val answer = checkStruggle(StruggleRequestDto(StruggleTriggerDto(fire.kind, fire.target), lineList.map { StruggleLineDto(it.role.wire, it.text) }))
            onStruggleCheck(fire.kind, answer.show, "ok", now() - started)
            if (!answer.show || answer.hanzi.isBlank()) return
            val englishAsk = fire.kind == "english_word" || (fire.kind == "how_say" && fire.target?.any { it in 'a'..'z' || it in 'A'..'Z' } == true)
            synchronized(lock) {
                popups = ConversationPopups.addStruggle(
                    popups,
                    PopupCandidate(answer.hanzi, sentence, if (englishAsk) PopupReason.ENGLISH_WORD else PopupReason.ASKED, lexicon.facts(answer.hanzi).status, SpeakerRole.ME, now(), 1, true, answer.pinyin, answer.english),
                )
                whys[answer.hanzi] = answer.why
            }
            tick()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            onStruggleCheck(fire.kind, false, "failed", now() - started)
        }
    }

    /** Show the next pop-up if it is time (call every second). */
    fun tick(): ShownPopup? {
        val shown: ShownPopup
        val c: PopupCandidate
        synchronized(lock) {
            val (s, p) = ConversationPopups.next(popups, now())
            popups = s
            c = p ?: return null
            shown = ShownPopup(UUID.randomUUID().toString(), c.hanzi, c.pinyin, c.english, c.reason, whys[c.hanzi] ?: "", c.sentence, c.status, c.repeats, now())
            words += ConversationWordDto(shown.id, c.hanzi, c.pinyin, c.english, c.sentence, c.role.wire, c.reason.wire, Js.toIsoString(shown.at))
        }
        onPopup(shown)
        if (c.pinyin.isEmpty() || c.english.isEmpty()) scope.launch {
            val (py, en) = runCatching { lexicon.describe(c.hanzi) }.getOrDefault("" to "")
            val pinyin = c.pinyin.ifEmpty { py }
            val english = c.english.ifEmpty { en }
            if (pinyin == c.pinyin && english == c.english) return@launch
            synchronized(lock) {
                val i = words.indexOfFirst { it.id == shown.id }
                if (i >= 0) words[i] = words[i].copy(pinyin = pinyin, english = english)
            }
            onPopupUpdate(shown.copy(pinyin = pinyin, english = english))
        }
        return shown
    }

    /** The conversation ended: words heard but never shown go on the list too (web collectLeftovers). */
    suspend fun collectLeftovers(waitMs: Long = 2_000) {
        val left = synchronized(lock) { ConversationPopups.leftovers(popups).filter { c -> words.none { it.hanzi == c.hanzi } } }
        if (left.isEmpty()) return
        val described = withTimeoutOrNull(waitMs) { left.map { c -> scope.async { runCatching { lexicon.describe(c.hanzi) }.getOrDefault("" to "") } }.awaitAll() }
        synchronized(lock) {
            left.forEachIndexed { i, c ->
                words += ConversationWordDto(
                    UUID.randomUUID().toString(), c.hanzi, c.pinyin.ifEmpty { described?.getOrNull(i)?.first ?: "" }, c.english.ifEmpty { described?.getOrNull(i)?.second ?: "" },
                    c.sentence, c.role.wire, c.reason.wire, Js.toIsoString(c.heardAt),
                )
            }
            popups = popups.copy(queue = emptyList(), missed = emptyList(), popped = popups.popped + left.map { it.hanzi })
        }
    }

    fun removeWord(id: String) = synchronized(lock) { words.removeAll { it.id == id } }

    fun wordsSnapshot(): List<ConversationWordDto> = synchronized(lock) { words.toList() }

    fun transcript(): List<ConversationLineDto> = synchronized(lock) {
        lines.mapIndexed { i, l ->
            val span = spans.getOrNull(i)
            val timed = recording && span != null && span[0] >= 0 && span[1] > span[0]
            ConversationLineDto(l.role.wire, l.text, Js.toIsoString(l.at), start_ms = if (timed) span!![0] else null, end_ms = if (timed) span!![1] else null)
        }
    }

    companion object {
        const val CALIBRATION_MAX_MS = 10_000L
    }
}

/** A spelling's notes on this device (for ⚡ / Up next afterwards). */
suspend fun notesForWord(app: LabApp, hanzi: String): List<String> = withContext(Dispatchers.IO) {
    val key = Known.noteKey(hanzi)
    val decks = app.repo.dao.decks().map { it.id }.toHashSet()
    app.repo.dao.allNotes().filter { it.deckId in decks && Known.noteKey(it.hanzi) == key }.map { it.id }
}
