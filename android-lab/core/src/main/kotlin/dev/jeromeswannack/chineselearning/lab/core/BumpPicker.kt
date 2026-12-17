package dev.jeromeswannack.chineselearning.lab.core

/**
 * "Hold ⚡ to choose the card" — port of shared/decks/bump-picker.ts (parity-tested by
 * parity/fixtures/bump-picker.ts → BumpPickerParityTest; docs/STUDY_SESSION.md).
 *
 * Jerome, Nov 2026, on the homework pass for 哪有哪有: a TAP on ⚡ keeps bumping the listening card
 * (core StudyToday), a LONG PRESS opens a picker of the word's card types — what each trains, its state on
 * the phone, multi-select — and saving makes a CARD-LEVEL bump of exactly the ticked types (adding / removing
 * types of a word already bumped; nothing ticked takes it out of today).
 */
object BumpPicker {
    /** The picker's order: production first (what he will SAY), then listening, then reading. */
    val ORDER = listOf(CardTypes.MEANING_TO_HANZI, CardTypes.AUDIO_TO_HANZI, CardTypes.HANZI_TO_MEANING)

    /** Port of BUMP_PICKER_TYPES: each type's name and "what it trains". */
    val TYPES: Map<String, Pair<String, String>> = mapOf(
        CardTypes.MEANING_TO_HANZI to ("English → 中文" to "Say it — production"),
        CardTypes.AUDIO_TO_HANZI to ("Audio → 中文" to "Understand it — listening"),
        CardTypes.HANZI_TO_MEANING to ("汉字 → meaning" to "Read it — recognition"),
    )

    fun title(cardType: String): String = TYPES[cardType]?.first ?: cardType

    data class Row(
        val cardType: String,
        /** null = the word has no card of this type (or isn't on the phone yet). */
        val cardId: String?,
        val title: String,
        val trains: String,
        val state: String,
        val inToday: Boolean,
        val checked: Boolean,
        val disabled: Boolean,
    )

    private const val NEW_LINE = "Not started"

    private fun missingLine(cardType: String): String =
        if (cardType == CardTypes.AUDIO_TO_HANZI) "No audio for this word" else "No card of this type"

    /**
     * Port of bumpPickerRows(). [cards] empty = not on the phone yet (three NEW cards); [inToday] = the card types in
     * today's pocket (null = not bumped); [tapTypes] = what a tap would bump (null = the whole note).
     */
    fun rows(
        cards: List<SiblingStatus.Card>,
        inToday: List<String>?,
        tapTypes: List<String>?,
        cutoffMs: Long,
        today: String,
        holds: Map<String, CardHold> = emptyMap(),
    ): List<Row> {
        val onDevice = cards.isNotEmpty()
        val todaySet = inToday.orEmpty().toSet()
        val base = ORDER.map { type ->
            val (title, trains) = TYPES.getValue(type)
            val card = cards.filter { it.cardType == type }.minByOrNull { it.id }
            when {
                !onDevice -> Row(type, null, title, trains, NEW_LINE, inToday = false, checked = false, disabled = false)
                card == null -> Row(type, null, title, trains, missingLine(type), inToday = false, checked = false, disabled = true)
                else -> {
                    val tile = SiblingStatus.tile(card, SiblingStatus.Context(cutoffMs, today, holds, emptySet(), true))
                    val held = tile.status == SiblingStatus.SUSPENDED || tile.status == SiblingStatus.SNOOZED
                    Row(type, card.id, title, trains, tile.line, inToday = type in todaySet, checked = false, disabled = held)
                }
            }
        }
        val ticks = defaults(base, inToday, tapTypes).toSet()
        return base.map { it.copy(checked = it.cardType in ticks) }
    }

    /** Port of bumpPickerDefaults(): the pocket's types, else the tap's (whole = every usable type); never a disabled row. */
    fun defaults(rows: List<Row>, inToday: List<String>?, tapTypes: List<String>?): List<String> {
        val usable = rows.filter { !it.disabled }.map { it.cardType }
        val want = inToday ?: tapTypes ?: usable
        return Bumps.BUMP_CARD_TYPE_ORDER.filter { it in want && it in usable }
    }

    const val NONE = "none"
    const val CLEAR = "clear"
    const val SET = "set"

    /** Port of BumpPickerChange: [action] none | clear | set (+ the card types for set). */
    data class Change(val action: String, val cardTypes: List<String>? = null)

    /** Port of bumpPickerChange(). */
    fun change(inToday: List<String>?, picked: List<String>): Change {
        val want = Bumps.normalizeBumpCardTypes(picked) ?: return if (inToday != null) Change(CLEAR) else Change(NONE)
        val have = Bumps.normalizeBumpCardTypes(inToday.orEmpty())
        if (inToday != null && have == want) return Change(NONE)
        return Change(SET, want)
    }

    /** Port of bumpPickerButtonLabel(). */
    fun buttonLabel(inToday: List<String>?, picked: List<String>): String {
        val c = change(inToday, picked)
        return when (c.action) {
            CLEAR -> "Take it out of today"
            NONE -> if (inToday != null) "Done" else "Choose a card"
            else -> {
                val types = c.cardTypes!!
                "⚡ Study ${if (types.size == 1) title(types[0]) else "${types.size} cards"} today"
            }
        }
    }

    /** Port of bumpPickerSavedMessage(). */
    fun savedMessage(picked: List<String>, setHanzi: List<String>, set: Int, cleared: Int): String {
        if (set > 0) {
            val types = Bumps.normalizeBumpCardTypes(picked).orEmpty()
            val what = if (types.size == 1) (if (types[0] == CardTypes.AUDIO_TO_HANZI) "Listening card" else title(types[0])) else "${types.size} cards"
            val named = setHanzi.filter { it.isNotEmpty() }
            val whose = if (set == 1 && named.size == 1) named[0] else "$set words"
            return "⚡ $what of $whose added to today"
        }
        if (cleared > 0) return if (cleared == 1) "Taken out of today" else "$cleared words taken out of today"
        return ""
    }

    /** Port of bumpPickerHeading(). */
    fun heading(hanzi: String, words: Int = 1): String =
        if (words > 1) "Study $words words today" else if (hanzi.isNotEmpty()) "Study $hanzi today" else "Study it today"

    /** Port of bumpedTypesLabel(): an ON ⚡ from the pocket's card types. */
    fun bumpedLabel(cardTypes: List<String>?): String {
        val types = Bumps.normalizeBumpCardTypes(cardTypes) ?: return "⚡ Today ✓"
        if (types.size == 1) return if (types[0] == CardTypes.AUDIO_TO_HANZI) "⚡ Listening card today ✓" else "⚡ ${title(types[0])} today ✓"
        return "⚡ ${types.size} cards today ✓"
    }

    /** Port of bumpedTypesHint(). */
    fun bumpedHint(cardTypes: List<String>?, noteCardTypes: List<String>, started: Boolean): String {
        val types = Bumps.normalizeBumpCardTypes(cardTypes)
        if (started || types == null) return ""
        val have = noteCardTypes.ifEmpty { Bumps.BUMP_CARD_TYPE_ORDER }
        val left = have.count { it !in types }
        return when (left) {
            0 -> ""
            1 -> "Its other card comes later, with your daily new cards."
            else -> "Its other cards come later, with your daily new cards."
        }
    }

    const val HOLD_HINT = "Hold ⚡ to choose the card"
    const val HOLD_HINT_SESSIONS = 5

    /** Port of showBumpHoldHint(). */
    fun showHoldHint(sessionsShown: Int, opened: Boolean): Boolean = !opened && sessionsShown < HOLD_HINT_SESSIONS

    /** Port of BUMP_PICKER_VIAS (the analytics `via`). */
    val VIAS = listOf("long_press", "right_click", "keyboard", "sheet")

    /** Port of bumpTypesProp(). */
    fun typesProp(cardTypes: List<String>?): String = Bumps.normalizeBumpCardTypes(cardTypes)?.joinToString("/") ?: "whole"
}
