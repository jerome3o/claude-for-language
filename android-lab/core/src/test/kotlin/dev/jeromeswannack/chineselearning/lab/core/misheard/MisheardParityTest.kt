package dev.jeromeswannack.chineselearning.lab.core.misheard

import kotlinx.serialization.KSerializer
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * 👂 Things you misheard reproduces shared/misheard exactly (parity/fixtures/misheard.ts): the same problems, the same
 * marked characters, the same "sounds the same", the same stats and the same rounds, question for question.
 */
class MisheardParityTest {
    private val json = Json { encodeDefaults = true; explicitNulls = true }
    private val data: JsonObject by lazy {
        val dir = System.getProperty("parity.dir") ?: fail("parity.dir not set — run through Gradle")
        Json.parseToJsonElement(File(dir, "misheard.json").readText()).jsonObject
    }

    private fun rows(key: String) = data.getValue(key).jsonArray.map { it.jsonObject }
    private fun JsonObject.str(key: String) = getValue(key).jsonPrimitive.contentOrNull
    private fun <T> same(expected: JsonElement, actual: T, ser: KSerializer<T>, what: String) = assertEquals(expected, json.encodeToJsonElement(ser, actual), what)

    @Test
    fun constants() {
        val c = data.getValue("constants").jsonObject
        assertEquals(c.getValue("speed").jsonPrimitive.double, Misheard.SPEED)
        assertEquals(
            listOf("maxChars", "test", "round", "gotIt", "kept", "takesReady", "takesHeard").map { c.getValue(it).jsonPrimitive.int },
            listOf(Misheard.MAX_CHARS, Misheard.TEST_SIZE, Misheard.ROUND_SIZE, Misheard.GOT_IT, Misheard.ANSWERS_KEPT, Misheard.TAKES_READY, Misheard.TAKES_HEARD_KEPT),
        )
    }

    @Test
    fun problemsAndMarkedCharacters() {
        for (t in rows("texts")) {
            val said = t.str("said")!!
            val heard = t.str("heard")!!
            assertEquals(t.str("problem"), Misheard.problem(said, heard), "problem($said, $heard)")
            same(t.getValue("parts"), Misheard.parts(said, heard), MisheardPartsPair.serializer(), "parts($said, $heard)")
        }
    }

    @Test
    fun soundsTheSame() {
        for (p in rows("pinyin")) assertEquals(p.getValue("same").jsonPrimitive.boolean, Misheard.sameSound(p.str("a")!!, p.str("b")!!), "sameSound(${p.str("a")}, ${p.str("b")})")
    }

    @Test
    fun statsAndRounds() {
        val rounds = rows("rounds")
        assertTrue(rounds.size >= 300)
        rounds.forEachIndexed { k, r ->
            val pairs = json.decodeFromJsonElement(ListSerializer(MisheardPair.serializer()), r.getValue("pairs"))
            val answers = json.decodeFromJsonElement(ListSerializer(MisheardAnswer.serializer()), r.getValue("answers"))
            // The shapes are the API's: what is read is written back as it was.
            same(r.getValue("pairs"), pairs, ListSerializer(MisheardPair.serializer()), "pairs $k")
            same(r.getValue("answers"), answers, ListSerializer(MisheardAnswer.serializer()), "answers $k")
            same(r.getValue("stats"), Misheard.stats(answers), MapSerializer(String.serializer(), MisheardStats.serializer()), "stats $k")
            val round = Misheard.buildRound(pairs, answers, r.getValue("seed").jsonPrimitive.int, r.getValue("size").jsonPrimitive.int)
            same(r.getValue("round"), round, ListSerializer(MisheardQuestion.serializer()), "round $k")
        }
    }

    @Test
    fun theRecordingAQuestionPlays() {
        rows("takes").forEachIndexed { k, t ->
            val list = json.decodeFromJsonElement(ListSerializer(MisheardTake.serializer()), t.getValue("list"))
            assertEquals(t.str("pick"), Misheard.pickTake(list, t.str("last"))?.id, "take $k")
        }
    }

    @Test
    fun thePairAlreadyKept() {
        val kept = json.decodeFromJsonElement(ListSerializer(MisheardPair.serializer()), data.getValue("kept"))
        for (f in rows("find")) assertEquals(f.str("id"), Misheard.findPair(kept, f.str("said")!!, f.str("heard")!!)?.id, "findPair(${f.str("said")}, ${f.str("heard")})")
    }
}
