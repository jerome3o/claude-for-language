package dev.jeromeswannack.chineselearning.lab.core.tones

import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/**
 * 🎧 Tone ear reproduces shared/tones exactly (parity/fixtures/tones.ts): the same syllables and tones, the same tone
 * mates and near pairs, the same distractors, the same confusion lines and the same rounds — question for question,
 * choice for choice — for every mode and seed. A change to the TypeScript without the Kotlin turns this red.
 */
class ToneEarParityTest {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true; explicitNulls = true }

    private val data: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "tones.json").readText()).jsonObject
    }

    private fun notes(e: JsonElement): List<ToneNote> = json.decodeFromJsonElement(ListSerializer(ToneNote.serializer()), e)
    private fun results(e: JsonElement): List<ToneResult> = json.decodeFromJsonElement(ListSerializer(ToneResult.serializer()), e)
    private fun questions(e: JsonElement): List<ToneQuestion> = json.decodeFromJsonElement(ListSerializer(ToneQuestion.serializer()), e)
    private val sets: List<ToneSentenceSet> by lazy { json.decodeFromJsonElement(ListSerializer(ToneSentenceSet.serializer()), data["sets"]!!) }

    /** Kotlin's value as JSON (field names match the TS shapes) against the TypeScript's. */
    private fun <T> same(expected: JsonElement, actual: T, ser: kotlinx.serialization.KSerializer<T>, what: String) {
        assertEquals(expected, json.encodeToJsonElement(ser, actual), what)
    }

    private val groupsSer = ListSerializer(ToneGroup.serializer())

    @Test
    fun wordsLinesAndSwaps() {
        for (w in data["words"]!!.jsonArray.map { it.jsonObject }) {
            val p = w["pinyin"]!!.jsonPrimitive.content
            val word = ToneEar.toneWord(p)
            assertEquals(w["word"]!!, if (word == null) JsonNull else json.encodeToJsonElement(ToneWord.serializer(), word), "toneWord($p)")
            assertEquals(w["line"]!!.jsonPrimitive.content, ToneEar.line(p), "toneLine($p)")
            assertEquals(w["swaps"]!!.jsonArray.map { it.jsonPrimitive.content }, ToneEar.swaps(p), "toneSwaps($p)")
            assertEquals(w["swaps5"]!!.jsonArray.map { it.jsonPrimitive.content }, ToneEar.swaps(p, 5), "toneSwaps($p, 5)")
        }
        for (m in data["marks"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(m["marked"]!!.jsonPrimitive.content, ToneEar.markTone(m["base"]!!.jsonPrimitive.content, m["tone"]!!.jsonPrimitive.int))
        }
        for (r in data["rhymes"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(r["rhyme"]!!.jsonPrimitive.content, ToneEar.rhyme(r["s"]!!.jsonPrimitive.content))
        }
        for (p in data["pinyins"]!!.jsonArray.map { it.jsonObject }) {
            val s = p["s"]!!.jsonArray.map { it.jsonPrimitive.content }
            val t = p["t"]!!.jsonArray.map { it.jsonPrimitive.int }
            assertEquals(p["out"]!!.jsonPrimitive.content, ToneEar.tonePinyin(s, t, p["like"]!!.jsonPrimitive.content))
        }
    }

    @Test
    fun matesAndNearPairs() {
        val g = data["groups"]!!.jsonObject
        for (name in listOf("real", "all")) {
            val n = notes(data["notes"]!!.jsonObject[name]!!)
            val exp = g[name]!!.jsonObject
            same(exp["mates"]!!, ToneEar.mates(n), groupsSer, "toneMates($name)")
            same(exp["near"]!!, ToneEar.near(n), groupsSer, "nearTones($name)")
            assertEquals(exp["eligible"]!!.jsonArray.map { it.jsonPrimitive.content }, ToneEar.eligible(n).map { it.noteId }, "toneEligible($name)")
        }
        val all = notes(data["notes"]!!.jsonObject["all"]!!)
        assertEquals(g["keys"]!!.jsonArray.map { it.jsonPrimitive.content }, ToneEar.mates(all).map { ToneEar.groupKey(it.members) })
    }

    @Test
    fun confusion() {
        for (c in data["confusions"]!!.jsonArray.map { it.jsonObject }) {
            val pairs = c["results"]!!.jsonArray.map { it.jsonObject["answer"]!!.jsonPrimitive.content to it.jsonObject["picked"]!!.jsonPrimitive.content }
            val m = ToneEar.confusion(pairs)
            assertEquals(c["matrix"]!!.jsonArray.map { row -> row.jsonArray.map { it.jsonPrimitive.int } }, m)
            same(c["lines"]!!, ToneEar.confusionLines(m), ListSerializer(ToneConfusionLine.serializer()), "lines")
            same(c["lines5"]!!, ToneEar.confusionLines(m, 5), ListSerializer(ToneConfusionLine.serializer()), "lines5")
            val acc = ToneEar.accuracy(m).map { a -> if (a == null) JsonNull else json.encodeToJsonElement(ToneToneAccuracy.serializer(), a) }
            assertEquals(c["accuracy"]!!, JsonArray(acc))
            assertEquals(c["weak"]!!.jsonArray.map { it.jsonPrimitive.int }, ToneEar.weakTones(m))
        }
    }

    @Test
    fun rounds() {
        val vocabs = mapOf(
            "real" to notes(data["notes"]!!.jsonObject["real"]!!),
            "all" to notes(data["notes"]!!.jsonObject["all"]!!),
        ).toMutableMap()
        vocabs["few"] = vocabs.getValue("real").filter { it.id in setOf("r12", "r25", "r43", "r50") }
        vocabs["none"] = emptyList()
        for (s in data["poolSummaries"]!!.jsonArray.map { it.jsonObject }) {
            val n = vocabs.getValue(s["vocab"]!!.jsonPrimitive.content)
            val p = ToneEar.pools(n, sets)
            same(s["pools"]!!, p, TonePools.serializer(), "pools ${s["vocab"]}")
            same(s["availability"]!!, ToneEar.availability(p), ToneAvailability.serializer(), "availability ${s["vocab"]}")
        }
        var count = 0
        for (r in data["rounds"]!!.jsonArray.map { it.jsonObject }) {
            val n = vocabs.getValue(r["vocab"]!!.jsonPrimitive.content)
            val mode = r["mode"]!!.jsonPrimitive.content
            val seed = r["seed"]!!.jsonPrimitive.int
            val history = results(r["history"]!!)
            val size = if (seed == 99) 45 else ToneEar.ROUND_SIZE
            val qs = ToneEar.buildRound(n, sets, history, mode, seed, size)
            same(r["questions"]!!, qs, ListSerializer(ToneQuestion.serializer()), "round ${r["vocab"]} $mode $seed history=${history.size}")
            assertEquals(r["effective"]!!.jsonPrimitive.content, ToneEar.effectiveMode(mode, ToneEar.availability(ToneEar.pools(n, sets))))
            count++
        }
        assertEquals(data["rounds"]!!.jsonArray.size, count)
    }

    @Test
    fun missesRetriesScoresResults() {
        val m = data["misses"]!!.jsonObject
        val scores = ToneEar.missScores(results(m["history"]!!))
        val mapSer = MapSerializer(String.serializer(), Int.serializer())
        assertEquals(m["notes"]!!.jsonObject, json.encodeToJsonElement(mapSer, scores.notes))
        assertEquals(m["groups"]!!.jsonObject, json.encodeToJsonElement(mapSer, scores.groups))

        val retry = data["retry"]!!.jsonObject
        var qs = questions(retry["base"]!!)
        for (step in retry["steps"]!!.jsonArray.map { it.jsonObject }) {
            qs = ToneEar.withRetry(qs, step["at"]!!.jsonPrimitive.int)
            assertEquals(step["ids"]!!.jsonArray.map { it.jsonPrimitive.content }, qs.map { it.id })
            same(step["last"]!!, qs, ListSerializer(ToneQuestion.serializer()), "retry at ${step["at"]}")
        }

        val res = data["results"]!!.jsonObject
        val base = questions(res["base"]!!)
        val picks = res["picks"]!!.jsonArray.map { if (it is JsonNull) null else it.jsonPrimitive.int }
        val made = base.mapIndexed { i, q -> picks[i]?.let { p -> json.encodeToJsonElement(ToneResult.serializer(), ToneEar.resultOf(q, p, 1000L + i, "res$i")) } ?: JsonNull }
        assertEquals(res["results"]!!, JsonArray(made))
        same(res["missed"]!!, ToneEar.missedPairs(base, picks), ListSerializer(ToneMissedPair.serializer()), "missed pairs")

        for (s in data["scores"]!!.jsonArray.map { it.jsonObject }) {
            val rights = s["rights"]!!.jsonArray.map { it.jsonPrimitive.boolean }
            same(s["score"]!!, ToneEar.score(rights), ToneScore.serializer(), "score")
            assertEquals(s["pct"]!!.jsonPrimitive.int, ToneEar.accuracyPercent(ToneEar.score(rights)))
        }
        for (b in data["bests"]!!.jsonArray.map { it.jsonObject }) {
            val prev = b["prev"]!!.let { if (it is JsonNull) null else json.decodeFromJsonElement(ToneScore.serializer(), it) }
            val cur = json.decodeFromJsonElement(ToneScore.serializer(), b["cur"]!!)
            assertEquals(b["best"]!!.jsonPrimitive.boolean, ToneEar.isNewBest(prev, cur))
        }
    }

    @Test
    fun answersToUpload() {
        val a = data["answers"]!!.jsonObject
        val real = notes(data["notes"]!!.jsonObject["real"]!!)
        val all = notes(data["notes"]!!.jsonObject["all"]!!)
        val longOrNull = { e: JsonElement? -> if (e == null || e is JsonNull) null else e.jsonPrimitive.content.toLong() }
        val intOrNull = { e: JsonElement? -> if (e == null || e is JsonNull) null else e.jsonPrimitive.int }
        for (x in a["of"]!!.jsonArray.map { it.jsonObject }) {
            val q = json.decodeFromJsonElement(ToneQuestion.serializer(), x["q"]!!)
            val c = x["ctx"]!!.jsonObject
            val ctx = ToneAnswerContext(
                id = c["id"]!!.jsonPrimitive.content,
                at = c["at"]!!.jsonPrimitive.content.toLong(),
                mode = c["mode"]!!.jsonPrimitive.content,
                roundId = c["roundId"]!!.jsonPrimitive.content,
                seed = c["seed"]!!.jsonPrimitive.int,
                client = c["client"]!!.jsonPrimitive.content,
                replays = c["replays"]!!.jsonPrimitive.int,
                slow = c["slow"]!!.jsonPrimitive.boolean,
                ms = longOrNull(c["ms"]),
                tzOffsetMin = intOrNull(c["tzOffsetMin"]),
            )
            val vocab = if (ctx.roundId == "round1") all else real
            same(x["answer"]!!, ToneEarAnswers.answerOf(q, x["picked"]!!.jsonPrimitive.int, ctx, vocab), ToneEarAnswer.serializer(), "answerOf ${ctx.id}")
        }
        for (x in a["legacy"]!!.jsonArray.map { it.jsonObject }) {
            val r = json.decodeFromJsonElement(ToneResult.serializer(), x["result"]!!)
            assertEquals(x["id"]!!.jsonPrimitive.content, ToneEarAnswers.legacyAnswerId(r), "legacyAnswerId ${r.id}")
            same(x["answer"]!!, ToneEarAnswers.legacyAnswer(r, all, "lab"), ToneEarAnswer.serializer(), "legacyAnswer ${r.id}")
        }
        for (x in a["picked"]!!.jsonArray.map { it.jsonObject }) {
            val str = { k: String -> x[k]!!.let { if (it is JsonNull) null else it.jsonPrimitive.content } }
            val got = ToneEarAnswers.pickedNote(x["right"]!!.jsonPrimitive.boolean, str("answerNoteId"), str("pickedNoteId"), str("pickedPinyin")!!, str("groupKey"), real)
            assertEquals(str("note"), got?.id, "pickedNote $x")
        }
        for (x in a["same"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(x["same"]!!.jsonPrimitive.boolean, ToneEarAnswers.sameToneWord(x["a"]!!.jsonPrimitive.content, x["b"]!!.jsonPrimitive.content), "same $x")
        }
        for (x in a["hashes"]!!.jsonArray.map { it.jsonObject }) {
            assertEquals(x["hash"]!!.jsonPrimitive.content, ToneEarAnswers.contentHash(x["s"]!!.jsonPrimitive.content))
        }
    }
}
