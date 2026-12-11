package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.spec.JsJson
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/*
 * Port of shared/call-activities/scenario.ts (+ the scenario types): 🎬 scenario games (生活场景 · 旅游场景).
 * One situation as an information gap; every round is DATA (`ScenarioRound`: the student's secret card, the
 * tutor's secret console, both forms' fields). The student (a) notes what the tutor tells him, the tutor (b)
 * what he tells her; ✓ Check (`reveal`, either player) marks every field right / wrong / missing. Round r
 * deals one of the spec's rounds not yet played in the session (seeded from session id, r, deal), options
 * shuffled from the same seed. Parity-tested (parity/fixtures/call-activities.ts → CallActivitiesParityTest);
 * ScenarioPacks.kt (the data) is generated.
 */

/** `ScenarioOption`. */
@Serializable
data class ScenarioOption(val id: String = "", val hanzi: String = "", val pinyin: String = "", val english: String = "") {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `ScenarioLine`: a line of the card / the console ([icon] one emoji, optional). */
@Serializable
data class ScenarioLine(val hanzi: String = "", val pinyin: String = "", val english: String = "", val icon: String? = null) {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `ScenarioField`: [by] a = the student's notes, b = the tutor's; [answer] a string or a list of option ids (as the TS). */
@Serializable
data class ScenarioField(
    val id: String = "",
    val by: String = "",
    val label: ActivityWord = ActivityWord(),
    /** choice | multi | number | time. */
    val type: String = "",
    val options: List<ScenarioOption>? = null,
    val answer: JsonElement = JsonPrimitive(""),
    val unit: ActivityWord? = null,
    val digits: Boolean? = null,
)

/** `ScenarioRound`: one variant. */
@Serializable
data class ScenarioRound(
    val id: String = "",
    val title: ActivityWord = ActivityWord(),
    val card: List<ScenarioLine> = emptyList(),
    val console: List<ScenarioLine> = emptyList(),
    val fields: List<ScenarioField> = emptyList(),
)

/** `{ a, b }` of words: the roles, the setup lines. */
@Serializable
data class ScenarioPair(val a: ActivityWord = ActivityWord(), val b: ActivityWord = ActivityWord()) {
    fun of(role: String): ActivityWord = if (role == "a") a else b
}

/** `ScenarioSpec.phrases`. */
@Serializable
data class ScenarioPhrases(val a: List<ActivityWord> = emptyList(), val b: List<ActivityWord> = emptyList()) {
    fun of(role: String): List<ActivityWord> = if (role == "a") a else b
}

/** `ScenarioDeal`: which of the spec's rounds, with its options in the dealt order. */
@Serializable
data class ScenarioDeal(val index: Int = 0, val round: ScenarioRound = ScenarioRound())

/** `ScenarioFieldCheck`. */
@Serializable
data class ScenarioFieldCheck(val field: String = "", val by: String = "", val verdict: String = "", val want: ActivityWord = ActivityWord(), val got: ActivityWord? = null)

/** `ActivitySummary.scenario`. */
@Serializable
data class ScenarioSummary(
    val category: String = "",
    val rounds: Int = 0,
    @SerialName("fields_right") val fieldsRight: Int = 0,
    @SerialName("fields_total") val fieldsTotal: Int = 0,
    val stars: Int = 0,
    val missed: List<String> = emptyList(),
)

/** `scenarioTally`. */
data class ScenarioTally(val right: Int, val total: Int, val stars: Int, val rounds: Int)

/** Port of scenario.ts. Pure. */
object Scenarios {
    /** `SCENARIO_MAX_TEXT`. */
    const val MAX_TEXT = 20
    /** `SCENARIO_MAX_ID`. */
    const val MAX_ID = 40

    const val RIGHT = "right"
    const val MISSING = "missing"
    const val WRONG = "wrong"

    /** `GAME_CATEGORIES`. */
    val CATEGORIES = listOf("social", "food", "shopping", "transport", "home", "health", "services", "school_work", "seasons", "travel", "drills")

    data class CategoryInfo(val icon: String, val zh: String, val name: String)

    /** `GAME_CATEGORY_INFO`. */
    val CATEGORY_INFO: Map<String, CategoryInfo> = linkedMapOf(
        "social" to CategoryInfo("👋", "基本交际", "Meeting people"),
        "food" to CategoryInfo("🍜", "吃饭", "Eating & drinking"),
        "shopping" to CategoryInfo("🛍", "购物", "Shopping & paying"),
        "transport" to CategoryInfo("🚇", "交通", "Getting around"),
        "home" to CategoryInfo("🏠", "住", "Home & housing"),
        "health" to CategoryInfo("🩺", "健康", "Health"),
        "services" to CategoryInfo("🏦", "办事", "Errands & services"),
        "school_work" to CategoryInfo("🎓", "学校和工作", "School & work"),
        "seasons" to CategoryInfo("🏮", "天气和节日", "Weather & festivals"),
        "travel" to CategoryInfo("✈️", "旅游", "A trip to China"),
        "drills" to CategoryInfo("🔢", "练习", "Word & number games"),
    )

    /** `SCENARIO_REASON`. */
    val REASON: Map<String, String> = linkedMapOf(MISSING to "not filled in", WRONG to "not what was said")

    /** `starsFor`: ★★★ all right, ★★ ≥ 70 %, ★ ≥ 40 %, else 0. */
    fun starsFor(right: Int, total: Int): Int {
        if (total <= 0) return 0
        if (right >= total) return 3
        val share = right.toDouble() / total
        if (share >= 0.7) return 2
        if (share >= 0.4) return 1
        return 0
    }

    // ------------------------------------------------------------------ the deal

    /** A seeded uint32 stream: FNV-1a of [key], then xorshift32 (the engine's shuffle). */
    private class Stream(key: String) {
        private var x: Int = CallActivities.hash32(key).toInt().let { if (it == 0) 1 else it }

        fun next(): Long {
            x = x xor (x shl 13)
            x = x xor (x ushr 17)
            x = x xor (x shl 5)
            return x.toLong() and 0xFFFFFFFFL
        }
    }

    private fun <T> shuffle(items: List<T>, key: String): List<T> {
        val out = items.toMutableList()
        val s = Stream(key)
        for (i in out.size - 1 downTo 1) {
            val j = (s.next() % (i + 1)).toInt()
            val t = out[i]
            out[i] = out[j]
            out[j] = t
        }
        return out
    }

    /** `scenarioDeal`. */
    fun deal(spec: ActivitySpec, sessionId: String, round: Int, deal: Int = 0, used: List<String> = emptyList()): ScenarioDeal? {
        val all = spec.scenarioRounds.orEmpty()
        if (all.isEmpty()) return null
        var pool = all.indices.filter { all[it].id !in used }
        if (pool.isEmpty()) pool = all.indices.toList()
        val key = "$sessionId:$round:$deal"
        val index = pool[(Stream("$key:scenario").next() % pool.size).toInt()]
        return ScenarioDeal(index, shuffled(all[index], key))
    }

    private fun shuffled(r: ScenarioRound, key: String): ScenarioRound = r.copy(
        fields = r.fields.map { f ->
            val o = f.options
            if (o != null && o.size > 1 && (f.type == "choice" || f.type == "multi")) f.copy(options = shuffle(o, "$key:${f.id}")) else f
        },
    )

    /** `scenarioUsed`: the round ids the results played (checked or skipped), except round [except]'s. */
    fun used(results: List<ActivityRoundResult>, except: Int = -1): List<String> {
        val out = ArrayList<String>()
        for (r in results) {
            val v = r.variant
            if (r.round != except && !v.isNullOrEmpty() && v !in out) out += v
        }
        return out
    }

    /** `scenarioDealOf`: while playing, among the unplayed rounds; once checked, the round its result recorded. */
    fun dealOf(s: ActivitySession): ScenarioDeal? {
        if (s.spec.kind != ActivityKinds.SCENARIO) return null
        val spec = s.spec
        val key = "${s.sessionId}:${s.round}:${s.data.deal ?: 0}"
        if (s.phase == ActivityPhases.REVEAL) {
            val v = s.results.firstOrNull { it.round == s.round }?.variant
            val rounds = spec.scenarioRounds.orEmpty()
            val index = if (!v.isNullOrEmpty()) rounds.indexOfFirst { it.id == v } else -1
            if (index >= 0) return ScenarioDeal(index, shuffled(rounds[index], key))
        }
        return deal(spec, s.sessionId, s.round, s.data.deal ?: 0, used(s.results))
    }

    // ------------------------------------------------------------------ the forms

    fun field(round: ScenarioRound, id: String): ScenarioField? = round.fields.firstOrNull { it.id == id }

    private fun content(e: JsonElement): String = when (e) {
        is JsonPrimitive -> e.content
        is JsonNull -> "null"
        else -> e.toString()
    }

    /** `scenarioAnswerIds`. */
    fun answerIds(f: ScenarioField): List<String> = when (val a = f.answer) {
        is JsonArray -> a.map(::content)
        else -> {
            val v = content(a)
            if (f.type == "multi") v.split(",").filter { it != "" } else listOf(v)
        }
    }

    private val NUMBER_RE = Regex("^-?[0-9]+(\\.[0-9]+)?$")
    private val DIGITS_RE = Regex("^[0-9]+$")
    private val TIME_RE = Regex("^([0-9]{1,2})[:：]([0-9]{2})$")

    /** `normTime`: "9:05" → "09:05"; null when it isn't a time of day. */
    fun normTime(v: String): String? {
        val m = TIME_RE.find(JsJson.trim(v)) ?: return null
        val h = m.groupValues[1].toInt()
        val min = m.groupValues[2].toInt()
        if (h > 23 || min > 59) return null
        return "${h.toString().padStart(2, '0')}:${m.groupValues[2]}"
    }

    /** `normNumber`. */
    fun normNumber(v: String): Double? {
        val t = JsJson.trim(v)
        if (!NUMBER_RE.matches(t)) return null
        val n = t.toDoubleOrNull() ?: return null
        return if (n.isFinite()) n else null
    }

    /** `scenarioSetValue` ([raw] null = not a string → refused). */
    fun setValue(f: ScenarioField, raw: String?): String? {
        if (raw == null) return null
        if (raw == "") return ""
        if (raw.length > MAX_TEXT) return null
        val opts = f.options.orEmpty()
        return when (f.type) {
            "choice" -> if (opts.any { it.id == raw }) raw else null
            "multi" -> {
                val ids = raw.split(",")
                if (ids.any { id -> opts.none { it.id == id } }) null else opts.map { it.id }.filter { it in ids }.joinToString(",")
            }
            "number" -> if (f.digits == true) (if (DIGITS_RE.matches(raw)) raw else null) else if (NUMBER_RE.matches(raw)) raw else null
            "time" -> normTime(raw)
            else -> null
        }
    }

    /** `scenarioIsRight`. */
    fun isRight(f: ScenarioField, value: String): Boolean {
        if (value == "") return false
        val want = answerIds(f)
        return when (f.type) {
            "choice" -> value == want.firstOrNull()
            "multi" -> {
                val got = value.split(",").filter { it != "" }
                got.size == want.size && want.all { it in got }
            }
            "number" -> {
                if (f.digits == true) JsJson.trim(value) == JsJson.trim(want.firstOrNull() ?: "")
                else {
                    val a = normNumber(value)
                    val b = normNumber(want.firstOrNull() ?: "")
                    // JS ===: -0 equals 0.
                    a != null && b != null && (a + 0.0).compareTo(b + 0.0) == 0
                }
            }
            "time" -> {
                val a = normTime(value)
                a != null && a == normTime(want.firstOrNull() ?: "")
            }
            else -> false
        }
    }

    /** `scenarioValueWords`: a value in all three parts; null when empty. */
    fun valueWords(f: ScenarioField, ids0: List<String>): ActivityWord? {
        if (ids0.isEmpty()) return null
        return when (f.type) {
            "choice", "multi" -> {
                val ws = ids0.map { id -> f.options.orEmpty().firstOrNull { it.id == id }?.word ?: ActivityWord(id, id, id) }
                ActivityWord(ws.joinToString("、") { it.hanzi }, ws.joinToString(", ") { it.pinyin }, ws.joinToString(", ") { it.english })
            }
            "number" -> {
                val v = ids0[0]
                val u = f.unit
                if (u != null) ActivityWord("$v${u.hanzi}", "$v ${u.pinyin}", "$v ${u.english}") else ActivityWord(v, v, v)
            }
            else -> {
                val t = normTime(ids0[0]) ?: ids0[0]
                ActivityWord(t, t, t)
            }
        }
    }

    /** `scenarioValueWords` for a form value (a string). */
    fun valueWords(f: ScenarioField, value: String): ActivityWord? =
        valueWords(f, if (f.type == "multi") value.split(",").filter { it != "" } else if (value == "") emptyList() else listOf(value))

    private fun formGet(form: Map<String, String>?, id: String): String = form?.get(id) ?: ""

    /** `scenarioChecks`. */
    fun checks(round: ScenarioRound, form: Map<String, String>?): List<ScenarioFieldCheck> = round.fields.map { f ->
        val value = formGet(form, f.id)
        val verdict = if (value == "") MISSING else if (isRight(f, value)) RIGHT else WRONG
        ScenarioFieldCheck(f.id, f.by, verdict, valueWords(f, answerIds(f)) ?: ActivityWord(), valueWords(f, value))
    }

    /** `scenarioDetail`. */
    fun detail(round: ScenarioRound, checks: List<ScenarioFieldCheck>): List<String> = checks.map { c ->
        val label = field(round, c.field)?.label?.hanzi ?: c.field
        when (c.verdict) {
            RIGHT -> "$label ✓ ${c.got?.hanzi ?: ""}"
            MISSING -> "$label ✗ not filled in — ${c.want.hanzi}"
            else -> "$label ✗ ${c.got?.hanzi ?: "—"} — should be ${c.want.hanzi}"
        }
    }

    /** `scenarioFilled`: (filled, total) of one side's form. */
    fun filled(round: ScenarioRound, form: Map<String, String>?, by: String): Pair<Int, Int> {
        val fields = round.fields.filter { it.by == by }
        return fields.count { formGet(form, it.id) != "" } to fields.size
    }

    /** `scenarioTally`. */
    fun tally(results: List<ActivityRoundResult>): ScenarioTally {
        var right = 0
        var total = 0
        var stars = 0
        var rounds = 0
        for (r in results) {
            if (r.skipped == true || r.itemsTotal == null) continue
            right += r.itemsRight ?: 0
            total += r.itemsTotal
            stars += starsFor(r.itemsRight ?: 0, r.itemsTotal)
            rounds++
        }
        return ScenarioTally(right, total, stars, rounds)
    }

    /** `scenarioSummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): ScenarioSummary {
        val t = tally(results)
        val missed = ArrayList<String>()
        for (r in results) {
            if (r.skipped == true) continue
            for (l in r.detail.orEmpty()) {
                val i = l.indexOf(" ✗")
                if (i > 0 && l.substring(0, i) !in missed) missed += l.substring(0, i)
            }
        }
        return ScenarioSummary(spec.category ?: "", t.rounds, t.right, t.total, t.stars, missed)
    }

    /** `scenarioRoundLine`. */
    fun roundLine(spec: ActivitySpec, r: ActivityRoundResult): String {
        val v = spec.scenarioRounds.orEmpty().firstOrNull { it.id == r.variant }
        val title = if (v != null) "${v.title.hanzi} ${v.title.english}" else "Round ${r.round + 1}"
        val stars = starsFor(r.itemsRight ?: 0, r.itemsTotal ?: 0)
        return "$title: ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} right ${"★".repeat(stars)}${"☆".repeat(3 - stars)}"
    }

    /** `stepScenario`. */
    fun step(s: ActivitySession, action: ActivityAction, actor: String): ActivitySession? {
        val d = s.data
        val form = d.form.orEmpty()
        return when (action) {
            is ActivityAction.ScenarioSet -> {
                if (s.phase != ActivityPhases.PLAY || action.field.length > MAX_ID) return null
                val dl = dealOf(s) ?: return null
                val f = field(dl.round, action.field) ?: return null
                if (s.roles.of(f.by) != actor || (f.by != "a" && f.by != "b")) return null
                val v = setValue(f, action.value) ?: return null
                val has = f.id in form
                if (if (v == "") !has else has && form[f.id] == v) return null
                val next = LinkedHashMap<String, String>()
                for ((k, x) in form) if (k != f.id) next[k] = x
                if (v != "") next[f.id] = v
                s.copy(data = d.copy(form = next))
            }
            ActivityAction.Reveal -> {
                if (s.phase != ActivityPhases.PLAY) return null
                val dl = dealOf(s) ?: return null
                val cs = checks(dl.round, form)
                val right = cs.count { it.verdict == RIGHT }
                val result = ActivityRoundResult(
                    round = s.round, correct = right == cs.size, answer = "$right/${cs.size}", detail = detail(dl.round, cs),
                    by = actor, itemsRight = right, itemsTotal = cs.size, variant = dl.round.id,
                )
                s.copy(
                    phase = ActivityPhases.REVEAL,
                    data = d.copy(wrong = cs.filter { it.verdict != RIGHT }.map { it.field }),
                    results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round },
                )
            }
            else -> null
        }
    }

    // ------------------------------------------------------------------ validation

    private val ID_RE = Regex("^[a-z0-9_]{1,30}$")
    private val SPEC_ID_RE = Regex("^sc-[a-z0-9-]{1,60}$")
    private val STRICT_TIME_RE = Regex("^([01][0-9]|2[0-3]):[0-5][0-9]$")
    private val HANZI_SYMBOLS = Regex("[/\\\\|()\\[\\]{}（）【】〔〕／｜_]|…|\\.\\.\\.|。。。")
    private val TONE_NUMBER = Regex("(?:^|[^A-Za-z0-9ü])[A-Za-zü]?[a-zü]+[1-5](?![0-9A-Za-z])")
    private val LEVELS = listOf("beginner", "elementary", "intermediate", "advanced")

    private fun answerString(e: JsonElement): String = when (e) {
        is JsonArray -> e.joinToString(",") { content(it) }
        else -> content(e)
    }

    /** `scenarioSpecProblems` (empty = fine). */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        fun word(x: ActivityWord?, where: String) {
            if (x == null) {
                p += "$where: missing"
                return
            }
            if (JsJson.trim(x.hanzi) == "") p += "$where: needs hanzi"
            if (JsJson.trim(x.pinyin) == "") p += "$where: needs pinyin"
            if (JsJson.trim(x.english) == "") p += "$where: needs english"
            if (HANZI_SYMBOLS.containsMatchIn(x.hanzi)) p += "$where: hanzi \"${x.hanzi}\" has a symbol the card standard forbids (/ ( ) [ ] | … _)"
            if (TONE_NUMBER.containsMatchIn(x.pinyin)) p += "$where: pinyin \"${x.pinyin}\" uses tone numbers"
        }
        if (!SPEC_ID_RE.matches(spec.id)) p += "id \"${spec.id}\" must look like sc-<slug>"
        if (spec.kind != ActivityKinds.SCENARIO) p += "kind must be scenario"
        for ((k, v) in listOf("title" to spec.title, "title_zh" to (spec.titleZh ?: ""), "topic" to spec.topic, "summary" to spec.summary)) {
            if (JsJson.trim(v) == "") p += "needs $k"
        }
        if (spec.level !in LEVELS) p += "unknown level ${spec.level}"
        if (spec.tutorRole != "b") p += "tutor_role must be b"
        if (JsJson.trim(spec.emoji ?: "") == "") p += "needs an emoji"
        if (spec.category !in CATEGORIES) p += "unknown category ${spec.category}"
        val travel = spec.category == "travel"
        val step = spec.travelStep
        if (travel && !(step != null && step in 1..14)) p += "travel needs travel_step 1–14"
        if (!travel && step != null) p += "travel_step is only for category travel"
        word(spec.roles?.a, "roles.a")
        word(spec.roles?.b, "roles.b")
        spec.roles?.let { if (spec.roleNames.a != it.a.english) p += "role_names.a must be roles.a.english" }
        spec.roles?.let { if (spec.roleNames.b != it.b.english) p += "role_names.b must be roles.b.english" }
        word(spec.setup?.a, "setup.a")
        word(spec.setup?.b, "setup.b")
        for (side in listOf("a", "b")) {
            val ph = spec.scenarioPhrases?.of(side).orEmpty()
            if (ph.size < 4 || ph.size > 8) p += "phrases.$side: needs 4–8 (has ${ph.size})"
            ph.forEachIndexed { i, x -> word(x, "phrases.$side[$i]") }
        }
        val rounds = spec.scenarioRounds.orEmpty()
        if (rounds.size < 4 || rounds.size > 6) p += "needs 4–6 rounds (has ${rounds.size})"
        val roundIds = HashSet<String>()
        rounds.forEachIndexed { ri, r ->
            val at = "round ${r.id.ifEmpty { (ri + 1).toString() }}"
            if (!ID_RE.matches(r.id)) p += "$at: id must be [a-z0-9_]{1,30}"
            if (r.id in roundIds) p += "$at: id repeated"
            roundIds += r.id
            word(r.title, "$at title")
            if (r.card.size < 2 || r.card.size > 6) p += "$at: card needs 2–6 lines (has ${r.card.size})"
            if (r.console.size < 2 || r.console.size > 8) p += "$at: console needs 2–8 lines (has ${r.console.size})"
            r.card.forEachIndexed { i, l -> word(l.word, "$at card[$i]") }
            r.console.forEachIndexed { i, l -> word(l.word, "$at console[$i]") }
            val fields = r.fields
            if (fields.size < 2 || fields.size > 6) p += "$at: needs 2–6 fields (has ${fields.size})"
            if (fields.none { it.by == "a" }) p += "$at: needs a field by a (the student)"
            if (fields.none { it.by == "b" }) p += "$at: needs a field by b (the tutor)"
            val fieldIds = HashSet<String>()
            for (f in fields) {
                val fa = "$at field ${f.id}"
                if (!ID_RE.matches(f.id)) p += "$fa: id must be [a-z0-9_]{1,30}"
                if (f.id in fieldIds) p += "$fa: id repeated"
                fieldIds += f.id
                if (f.by != "a" && f.by != "b") p += "$fa: by must be a or b"
                word(f.label, "$fa label")
                f.unit?.let { word(it, "$fa unit") }
                val opts = f.options.orEmpty()
                val a = f.answer
                when (f.type) {
                    "choice", "multi" -> {
                        if (opts.size < 3 || opts.size > 6) p += "$fa: needs 3–6 options (has ${opts.size})"
                        val oids = HashSet<String>()
                        for (o in opts) {
                            if (!ID_RE.matches(o.id)) p += "$fa: option id \"${o.id}\" must be [a-z0-9_]{1,30}"
                            if (o.id in oids) p += "$fa: option id ${o.id} repeated"
                            oids += o.id
                            word(o.word, "$fa option ${o.id}")
                        }
                        if (f.type == "choice" && !(a is JsonPrimitive && a.isString && a.content in oids)) p += "$fa: answer must be one of its option ids"
                        if (f.type == "multi") {
                            if (a !is JsonArray || a.isEmpty()) p += "$fa: a multi answer is a non-empty list of option ids"
                            else {
                                val xs = a.map(::content)
                                if (xs.toSet().size != xs.size) p += "$fa: answer repeats an id"
                                for (x in xs) if (x !in oids) p += "$fa: answer $x is not an option"
                            }
                        }
                    }
                    "number" -> {
                        if (opts.isNotEmpty()) p += "$fa: a number field has no options"
                        val ok = a is JsonPrimitive && a.isString && (if (f.digits == true) DIGITS_RE else NUMBER_RE).matches(a.content)
                        if (!ok) p += "$fa: answer \"${answerString(a)}\" must be ${if (f.digits == true) "digits" else "a number"}"
                        else if (a.let { (it as JsonPrimitive).content.length } > MAX_TEXT) p += "$fa: answer too long"
                    }
                    "time" -> {
                        if (opts.isNotEmpty()) p += "$fa: a time field has no options"
                        if (!(a is JsonPrimitive && a.isString && STRICT_TIME_RE.matches(a.content))) p += "$fa: answer \"${answerString(a)}\" must be HH:MM"
                    }
                    else -> p += "$fa: unknown type ${f.type}"
                }
                if (f.digits != null && f.type != "number") p += "$fa: digits is only for number fields"
            }
        }
        return p
    }
}
