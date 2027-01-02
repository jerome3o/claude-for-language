package dev.jeromeswannack.chineselearning.lab.core

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** Who speaks in a scene: [name] is English ("Receptionist"), [voice] "female" | "male". */
@Serializable
data class SceneSpeaker(val name: String = "", val voice: String? = null)

/** One line; [speaker] = 0 | 1, its place in [ContextScene.speakers]. */
@Serializable
data class SceneLine(val speaker: Int = 0, val hanzi: String = "", val pinyin: String = "", val english: String = "")

/** One of a note's scenes as a device gets it (`GET /api/me/context-scenes`). */
@Serializable
data class ContextScene(
    @SerialName("note_id") val noteId: String,
    /** The note's hanzi the scene was written for: once the card's text was edited, the scene no longer fits. */
    val word: String,
    /** One short English line that sets the scene, shown before the answer. */
    val situation: String = "",
    val speakers: List<SceneSpeaker> = emptyList(),
    val lines: List<SceneLine> = emptyList(),
    /** The picture (an R2 key, public); null while it is being drawn or when it couldn't be. */
    @SerialName("image_key") val imageKey: String? = null,
    /** [ContextScenes.sceneId]; the phone's copies from before there were several a note have none: each is its note's first. */
    val id: String = noteId,
)

/**
 * 💬 Context mode on listening cards — port of shared/context-scene (docs/STUDY_SESSION.md "Context mode"), parity-tested
 * by parity/fixtures/context-scene.ts: an audio → hanzi card shows a picture of a situation and plays a short conversation
 * in which its word is said. The checks the server runs on what the model wrote (`sceneProblems`) stay on the server.
 */
object ContextScenes {
    const val MIN_LINES = 3
    const val MAX_LINES = 6
    const val LINE_MAX_HAN = 20
    const val DAYS_AHEAD = 5
    /** `SCENE_LINE_STEPS`: a line on the answer side opens one tap at a time (Chinese, pinyin, English); one more closes it. */
    const val LINE_STEPS = 3

    /** `SCENE_WAIT_MS`: a new listening card steps aside this long at most for its conversation, counted from the ask. */
    const val WAIT_MS = 4 * 60_000L
    /** `SCENE_POLL_MS`: while one is awaited the phone looks for it this often. */
    const val POLL_MS = 15_000L
    /** `SCENE_ASK_MAX` / `SCENE_ASK_BATCH`: the most notes one session asks for at a time, and per request. */
    const val ASK_MAX = 40
    const val ASK_BATCH = 20

    /** `SCENES_PER_CARD`: a card gets this many, one at a time, a different one each day it comes up. */
    const val PER_CARD = 3

    /** `sceneId`: the n-th scene of a note (1 …); the first has the note's own id. */
    fun sceneId(noteId: String, n: Int): String = if (n <= 1) noteId else "$noteId~$n"

    fun sceneIds(noteId: String): List<String> = (1..PER_CARD).map { sceneId(noteId, it) }

    /** `readSceneId(…).noteId`. */
    fun noteIdOf(id: String): String {
        val at = id.lastIndexOf('~')
        val n = if (at < 0) null else id.substring(at + 1).toIntOrNull()
        return if (n != null && n > 1) id.substring(0, at) else id
    }

    /**
     * `sceneOrder`: a card's scenes (given first to last) in the order to offer them; the first one usable is played.
     * [shown] = the study day each was last played on this phone: today's again, else one not heard yet (the newest first),
     * else the one heard longest ago.
     */
    fun order(scenes: List<ContextScene>, shown: Map<String, String>, today: String): List<ContextScene> {
        val (now, others) = scenes.partition { shown[it.id] == today }
        val (heard, unheard) = others.partition { !shown[it.id].isNullOrEmpty() }
        return now + unheard.reversed() + heard.sortedBy { shown.getValue(it.id) }
    }

    data class Asks(val ask: List<String>, val wait: List<String>)

    /**
     * `scenesToAsk`: which notes of the session's cards to ask a conversation for ([have] = the notes that have one here),
     * the new cards first, and which of them wait for it (their NEW / REVIEW cards come after everything else, like a
     * fresh word's, [FreshCards]). Only a NEW listening card waits.
     */
    fun <C> toAsk(cards: List<C>, have: Set<String>, noteId: (C) -> String, cardType: (C) -> String, queue: (C) -> Int): Asks {
        val without = cards.filter { cardType(it) == CardTypes.AUDIO_TO_HANZI && noteId(it) !in have }
        val wait = without.filter { queue(it) == CardQueue.NEW }.map(noteId).distinct().take(ASK_MAX)
        return Asks((wait + without.map(noteId)).distinct().take(ASK_MAX), wait)
    }

    /** `CONTEXT_MODE_COPY`. */
    object Copy {
        const val CHIP = "Context"
        const val TITLE = "Context mode"
        const val HINT = "Listening cards play a short conversation with a picture, so you hear the word where people say it."
        const val ON = "Context mode is on"
        const val OFF = "Context mode is off"
        const val PLAY = "▶ Play the conversation"
        const val AGAIN = "↻ Play again"
        const val STOP = "■ Stop"
        const val WORD = "▶ The word"
        const val WORD_LINE = "The word is in this line"
        const val MISSING = "No conversation for this word yet. One is on its way."
        const val MISSING_OFFLINE = "No conversation for this word on this phone yet."
        const val ANSWER = "The conversation"
        const val SHOW_ALL = "Show all"
        const val HIDE_ALL = "Hide all"
        /** What the next tap on a line of the answer brings, by how much of it is open ([LINE_STEPS]). */
        const val TAP_HANZI = "Tap to reveal"
        const val TAP_PINYIN = "Tap for pinyin"
        const val TAP_ENGLISH = "Tap for English"

        /** By their web names, for the parity test. */
        val ALL: Map<String, String> = mapOf(
            "chip" to CHIP, "title" to TITLE, "hint" to HINT, "on" to ON, "off" to OFF, "play" to PLAY, "again" to AGAIN, "stop" to STOP,
            "word" to WORD, "wordLine" to WORD_LINE, "missing" to MISSING, "missingOffline" to MISSING_OFFLINE, "answer" to ANSWER,
            "showAll" to SHOW_ALL, "hideAll" to HIDE_ALL, "tapHanzi" to TAP_HANZI, "tapPinyin" to TAP_PINYIN, "tapEnglish" to TAP_ENGLISH,
        )
    }

    private const val CLOSING = "。！？!?，,；;、"

    /** `sceneWordOf`: the card's text as it is looked for inside a line (a sentence card loses its closing punctuation). */
    fun wordOf(hanzi: String): String =
        NoteSearch.jsTrim(hanzi).trimEnd { it in CLOSING || NoteSearch.isJsWhitespace(it) }

    /** `sceneWordLines`: the lines the word is said in (indexes). */
    fun wordLines(lines: List<SceneLine>, word: String): List<Int> {
        val w = wordOf(word)
        if (w.isEmpty()) return emptyList()
        return lines.indices.filter { w in lines[it].hanzi }
    }

    /** A piece of a line: [start] = where it begins (UTF-16), [word] = it is the card's word. */
    data class Part(val text: String, val start: Int, val word: Boolean)

    /** `sceneLineParts`: a line cut at the card's word, for marking it on the answer side. */
    fun lineParts(hanzi: String, word: String): List<Part> {
        val w = wordOf(word)
        if (w.isEmpty()) return if (hanzi.isEmpty()) emptyList() else listOf(Part(hanzi, 0, false))
        val out = ArrayList<Part>()
        var from = 0
        while (true) {
            val at = hanzi.indexOf(w, from)
            if (at < 0) break
            if (at > from) out += Part(hanzi.substring(from, at), from, false)
            out += Part(w, at, true)
            from = at + w.length
        }
        if (from < hanzi.length) out += Part(hanzi.substring(from), from, false)
        return out
    }

    /** `sceneFits`: does this scene still belong to the card (its text wasn't edited since)? */
    fun fits(scene: ContextScene?, hanzi: String): Boolean =
        scene != null && wordOf(scene.word) == wordOf(hanzi) && wordLines(scene.lines, hanzi).isNotEmpty()

    /** `sceneConversation`: the scene as a mini lesson's conversation — its voices, speed and clips are resolved exactly like one. */
    fun conversation(scene: ContextScene): ConversationExercise = ConversationExercise(
        situation = scene.situation,
        speakers = scene.speakers.map { ConversationSpeaker(it.name, it.voice) },
        lines = scene.lines.map { ConversationLine(it.speaker, it.hanzi, it.pinyin, it.english) },
        questions = emptyList(),
    )

    /** One flag per code point of [hanzi]: true where the card's word is (the answer side's marks). */
    fun wordMarks(hanzi: String, word: String): List<Boolean> =
        lineParts(hanzi, word).flatMap { p -> List(p.text.codePointCount(0, p.text.length)) { p.word } }
}
