package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.LessonAnswers
import dev.jeromeswannack.chineselearning.lab.core.NoteSearch
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/twenty.ts (+ the types of ❓ Twenty questions, 猜猜我是谁): the answerer (b) has a
 * secret and taps 是 / 不是 / 不一定 for each yes / no question the guesser (a) asks aloud; a typed guess that is wrong
 * costs a question; ★ by how few questions it took (the round's `items_right` is its stars, of 3). Parity-tested
 * against the TS (parity/fixtures/call-activities.ts → CallActivitiesParityTest); the packs are generated into
 * NewGames.kt.
 */

/** `TwentySecret`: one secret (a round). [group] person | animal | thing | place. */
@Serializable
data class TwentySecret(
    val id: String = "",
    val emoji: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    val group: String = "",
    /** Other hanzi a typed guess may be. */
    val also: List<String>? = null,
    val facts: List<ActivityWord> = emptyList(),
) {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `ActivitySummary.twenty`. */
@Serializable
data class TwentySummary(
    val rounds: Int = 0,
    val won: Int = 0,
    val questions: Int = 0,
    val secrets: List<String> = emptyList(),
)

object Twenty {
    /** `TWENTY_REPLIES`. */
    val REPLIES = listOf("yes", "no", "maybe")
    const val MAX_GUESS = 20
    const val MAX_GUESSES = 25

    data class Text(val zh: String, val pinyin: String, val en: String, val emoji: String = "")

    /** `TWENTY_REPLY_TEXT`. */
    val REPLY_TEXT: Map<String, Text> = linkedMapOf(
        "yes" to Text("是", "shì", "Yes"),
        "no" to Text("不是", "bú shì", "No"),
        "maybe" to Text("不一定", "bù yídìng", "Sort of / it depends"),
    )

    /** `TWENTY_GROUP_TEXT`. */
    val GROUP_TEXT: Map<String, Text> = linkedMapOf(
        "person" to Text("是一个人", "shì yí gè rén", "It’s a person", "🧑"),
        "animal" to Text("是一种动物", "shì yì zhǒng dòngwù", "It’s an animal", "🐾"),
        "thing" to Text("是一个东西", "shì yí gè dōngxi", "It’s a thing", "📦"),
        "place" to Text("是一个地方", "shì yí gè dìfang", "It’s a place", "📍"),
    )

    fun isReply(v: String?): Boolean = v == "yes" || v == "no" || v == "maybe"

    /** `twentyPick`: a seeded pick among the secrets no result has played (all once every one has been). */
    fun pick(spec: ActivitySpec, sessionId: String, round: Int, v: Int, results: List<ActivityRoundResult>): Int {
        val secrets = spec.secrets.orEmpty()
        if (secrets.isEmpty()) return -1
        val used = results.mapNotNull { it.variant?.takeIf { x -> x.isNotEmpty() } }
        var pool = secrets.indices.filter { secrets[it].id !in used }
        if (pool.isEmpty()) pool = secrets.indices.toList()
        return CallActivities.seededShuffle(pool, "$sessionId:$round:$v:twenty")[0]
    }

    /** `twentySecretOf`: the secret on screen. */
    fun secretOf(s: ActivitySession): TwentySecret? {
        if (s.spec.kind != ActivityKinds.TWENTY) return null
        return s.spec.secrets.orEmpty().getOrNull(s.data.spot ?: -1)
    }

    /** `twentySecretOfResult`: the secret a result played (its variant). */
    fun secretOfResult(spec: ActivitySpec, r: ActivityRoundResult): TwentySecret? = spec.secrets.orEmpty().firstOrNull { it.id == r.variant }

    /** `twentyUsed`: replies + wrong guesses. */
    fun used(d: ActivityRoundData): Int = d.replies.orEmpty().size + d.guesses.orEmpty().size

    /** `twentyStars`. */
    fun stars(questions: Int, guessed: Boolean): Int = when {
        !guessed -> 0
        questions <= 10 -> 3
        questions <= 15 -> 2
        else -> 1
    }

    /** `twentyQuestionsOf`: the questions a guessed result took (0 when not guessed). */
    fun questionsOf(r: ActivityRoundResult?): Int {
        if (r == null || r.skipped == true || r.correct != true) return 0
        val n = r.answer?.toIntOrNull() ?: return 0
        return if (n > 0) n else 0
    }

    private fun finish(s: ActivitySession, secret: TwentySecret, guessed: Boolean, questions: Int, guesses: List<String>): ActivitySession {
        val d = s.data
        val replies = d.replies.orEmpty()
        fun count(r: String) = replies.count { it == r }
        val detail = arrayListOf(
            "The secret: ${secret.emoji} ${secret.hanzi} (${secret.pinyin}, ${secret.english})",
            "${replies.size} question${if (replies.size == 1) "" else "s"} answered — 是 ${count("yes")} · 不是 ${count("no")} · 不一定 ${count("maybe")}",
        )
        if (guesses.isNotEmpty()) detail += "Wrong guesses: ${guesses.joinToString("、")}"
        val result = ActivityRoundResult(
            round = s.round, correct = guessed, answer = if (guessed) questions.toString() else "lost", detail = detail, by = s.roles.a,
            itemsRight = stars(questions, guessed), itemsTotal = 3, variant = secret.id,
        )
        return s.copy(phase = ActivityPhases.REVEAL, data = d.copy(guesses = guesses), results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round })
    }

    /** `stepTwenty`. */
    fun step(s: ActivitySession, action: ActivityAction): ActivitySession? {
        if (s.phase != ActivityPhases.PLAY) return null
        val secret = secretOf(s) ?: return null
        val d = s.data
        val max = s.spec.maxQuestions ?: 0
        val used = used(d)
        val guesses = d.guesses.orEmpty()
        return when (action) {
            is ActivityAction.TwentyReply -> if (!isReply(action.reply) || used >= max) null else s.copy(data = d.copy(replies = d.replies.orEmpty() + action.reply!!))
            ActivityAction.TwentyUndo -> {
                val replies = d.replies.orEmpty()
                if (replies.isEmpty()) null else s.copy(data = d.copy(replies = replies.dropLast(1)))
            }
            ActivityAction.TwentyGot -> if (used >= max + 1) null else finish(s, secret, true, used + 1, guesses)
            is ActivityAction.TwentyGuess -> {
                val raw = action.text ?: return null
                val text = NoteSearch.jsTrim(raw)
                if (text.isEmpty() || text.codePointCount(0, text.length) > MAX_GUESS || used > max || guesses.size >= MAX_GUESSES) return null
                if (LessonAnswers.isHanziCorrect(text, secret.hanzi, secret.also.orEmpty())) return finish(s, secret, true, used + 1, guesses)
                val next = guesses + text
                if (used + 1 > max) finish(s, secret, false, 0, next) else s.copy(data = d.copy(guesses = next))
            }
            ActivityAction.TwentyGiveUp -> finish(s, secret, false, 0, guesses)
            else -> null
        }
    }

    /** `twentyRoundLine`. */
    fun roundLine(spec: ActivitySpec, r: ActivityRoundResult): String {
        val secret = secretOfResult(spec, r)
        val name = secret?.let { "${it.emoji} ${it.hanzi} (${it.english})" } ?: "Round ${r.round + 1}"
        val n = questionsOf(r)
        return if (r.correct == true) "$name: guessed in $n question${if (n == 1) "" else "s"} ✓" else "$name: not guessed ✗"
    }

    /** `twentySummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): TwentySummary {
        var rounds = 0
        var won = 0
        var questions = 0
        val secrets = ArrayList<String>()
        for (r in results) {
            if (r.skipped == true) continue
            rounds++
            val secret = secretOfResult(spec, r)
            if (r.correct == true) {
                won++
                questions += questionsOf(r)
            }
            if (secret != null) secrets += "${secret.hanzi} ${if (r.correct == true) "✓" else "✗"}"
        }
        return TwentySummary(rounds, won, questions, secrets)
    }

    private val ID = Regex("[a-z0-9_]{1,30}")
    private val GROUPS = listOf("person", "animal", "thing", "place")

    /** `validateTwentySpec`. */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        if (spec.emoji.isNullOrEmpty()) p += "twenty needs an emoji"
        val max = spec.maxQuestions
        if (max == null || max < 5 || max > 30) p += "max_questions must be a whole number 5–30"
        val secrets = spec.secrets.orEmpty()
        if (secrets.size < 3) p += "twenty needs at least 3 secrets"
        val ids = HashSet<String>()
        secrets.forEachIndexed { i, t ->
            val where = "secret ${i + 1}"
            if (!ID.matches(t.id) || t.id in ids) p += "$where: id \"${t.id}\" is bad or repeated"
            ids += t.id
            if (t.emoji.isEmpty()) p += "$where: needs an emoji"
            if (t.group !in GROUPS) p += "$where: unknown group ${t.group}"
            p += PackWords.problems(t.word, where)
            if (t.facts.size < 2 || t.facts.size > 4) p += "$where: needs 2–4 facts"
            t.facts.forEachIndexed { k, w -> p += PackWords.problems(w, "$where fact ${k + 1}") }
            for (a in t.also.orEmpty()) if (a.isEmpty() || a == t.hanzi) p += "$where: an empty or repeated \"also\""
        }
        if (secrets.map { it.hanzi }.toSet().size != secrets.size) p += "twenty: a secret twice"
        val patterns = spec.patterns.orEmpty()
        if (patterns.size < 4) p += "twenty needs at least 4 question patterns"
        patterns.forEachIndexed { k, w -> p += PackWords.problems(w, "pattern ${k + 1}") }
        return p
    }
}
