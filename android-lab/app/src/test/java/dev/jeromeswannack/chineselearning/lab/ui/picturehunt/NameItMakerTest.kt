package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import dev.jeromeswannack.chineselearning.lab.data.api.NameItEnvelopeDto
import dev.jeromeswannack.chineselearning.lab.data.api.NameItShareDto
import dev.jeromeswannack.chineselearning.lab.data.api.PublishNameItBody
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** 🌍 Name It — which state the maker's page is in, and what goes over the wire (docs/NAME_IT.md). */
class NameItMakerTest {
    private val hunt = SampleHunt.hunt("k", "kitchen", "ready").copy(objects = SampleHunt.objects)
    private fun ui(status: String?, url: String? = null) = NameItMakerUi(hunt = hunt, shareLoaded = true, share = status?.let { NameItShareDto(status = it, url = url) })

    @Test fun stages() {
        assertEquals(NameItStage.LOADING, NameItMakerUi().stage)
        assertEquals(NameItStage.LOADING, NameItMakerUi(hunt = hunt).stage)
        assertEquals(NameItStage.FAILED, NameItMakerUi(problem = "no").stage)
        assertEquals(NameItStage.FINDING, ui(null).copy(hunt = hunt.copy(status = "generating")).stage)
        assertEquals(NameItStage.HUNT_ERROR, ui(null).copy(hunt = hunt.copy(status = "error")).stage)
        // Nothing made yet, a failed try and a link turned off all start from checking the things again.
        for (s in listOf(null, "error", "off")) assertEquals("$s", NameItStage.REVIEW, ui(s).stage)
        assertEquals(NameItStage.MAKING, ui("making").stage)
        assertEquals(NameItStage.LIVE, ui("ready", "https://x.test/name-it/a").stage)
    }

    @Test fun whatIsTakenOutStaysOut() {
        val s = ui(null).copy(out = setOf("o1", "o4"))
        assertEquals(listOf("o2", "o3", "o5", "o6", "o7"), s.kept.map { it.id })
    }

    @Test fun theYesIsAlwaysSent() {
        assertEquals("""{"object_ids":["o1"],"public":true}""", Json { encodeDefaults = false }.encodeToString(PublishNameItBody.serializer(), PublishNameItBody(listOf("o1"))))
    }

    @Test fun readsTheServersAnswer() {
        val json = Json { ignoreUnknownKeys = true }
        val g = json.decodeFromString(NameItEnvelopeDto.serializer(), """{"game":{"hunt_id":"k","status":"ready","progress":null,"error":null,"url":"https://x.test/name-it/a","object_count":11,"left_out":1,"kept_ids":["o1"],"published_at":"2026-01-01 00:00:00"}}""").game!!
        assertEquals(listOf("ready", "https://x.test/name-it/a", "11", "1"), listOf(g.status, g.url, "${g.object_count}", "${g.left_out}"))
        assertNull(json.decodeFromString(NameItEnvelopeDto.serializer(), """{"game":null}""").game)
    }

    @Test fun theListSaysWhatIsPublic() {
        assertEquals("7 objects · not played yet · 🌍 public", pictureHuntStatusLine(hunt.copy(game = "ready")))
        assertEquals("7 objects · not played yet", pictureHuntStatusLine(hunt.copy(game = "off")))
    }
}
