package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import dev.jeromeswannack.chineselearning.lab.data.api.NameItEnvelopeDto
import dev.jeromeswannack.chineselearning.lab.data.api.NameItShareDto
import dev.jeromeswannack.chineselearning.lab.data.api.NewPictureHuntBody
import dev.jeromeswannack.chineselearning.lab.data.api.PictureHuntEnvelopeDto
import dev.jeromeswannack.chineselearning.lab.data.api.PublishNameItBody
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** 🌍 Name It — which state the maker's page is in, and what goes over the wire (docs/NAME_IT.md). */
class NameItMakerTest {
    private val hunt = SampleHunt.hunt("k", "kitchen", "ready").copy(objects = SampleHunt.objects)
    private fun ui(status: String?, url: String? = null) = NameItMakerUi(hunt = hunt, shareLoaded = true, share = status?.let { NameItShareDto(status = it, url = url) })

    private val link = "https://x.test/name-it/a"

    @Test fun stages() {
        assertEquals(NameItStage.LOADING, NameItMakerUi().stage)
        assertEquals(NameItStage.LOADING, NameItMakerUi(hunt = hunt).stage)
        assertEquals(NameItStage.FAILED, NameItMakerUi(problem = "no").stage)
        // No game yet, or its link turned off: one button, whatever the picture is doing.
        for (s in listOf("ready", "generating", "error")) assertEquals(s, NameItStage.OFFER, ui(null).copy(hunt = hunt.copy(status = s)).stage)
        assertEquals(NameItStage.OFFER, ui("off").stage)
        // The link is there from the first moment, while the things are still being found, and through a failure.
        assertEquals(NameItStage.MAKING, ui("making", link).copy(hunt = hunt.copy(status = "generating", objects = null)).stage)
        assertEquals(NameItStage.ERROR, ui("error", link).copy(hunt = hunt.copy(status = "error", objects = null)).stage)
        assertEquals(NameItStage.LIVE, ui("ready", link).stage)
    }

    @Test fun asksAgainOnlyWhileSomethingIsBeingMade() {
        assertEquals(listOf(true, false, false, false), listOf("making", "ready", "error", "off").map { ui(it, link).moving })
        assertEquals(true, ui(null).copy(hunt = hunt.copy(status = "generating")).moving)
    }

    @Test fun whatIsTakenOutStaysOut() {
        val s = ui("ready", link).let { it.copy(out = setOf("o1", "o4"), share = it.share!!.copy(unnamed_ids = listOf("o7"))) }
        assertEquals(listOf("o2", "o3", "o5", "o6"), s.kept.map { it.id })
    }

    @Test fun theYesIsAlwaysSent() {
        assertEquals("""{"public":true}""", Json { encodeDefaults = false }.encodeToString(PublishNameItBody.serializer(), PublishNameItBody()))
        assertEquals("""{"prompt":"a park","public":true}""", Json.encodeToString(NewPictureHuntBody.serializer(), NewPictureHuntBody("a park", asGame = true)))
        assertEquals("""{"prompt":"a park"}""", Json.encodeToString(NewPictureHuntBody.serializer(), NewPictureHuntBody("a park")))
    }

    @Test fun theUploadsAnswerHasTheLink() {
        val made = Json { ignoreUnknownKeys = true }.decodeFromString(PictureHuntEnvelopeDto.serializer(), """{"hunt":{"id":"k","status":"generating"},"game":{"hunt_id":"k","status":"making","url":"https://x.test/name-it/a","kept_ids":[],"unnamed_ids":[]}}""")
        assertEquals(NameItStage.MAKING, NameItMakerUi(hunt = made.hunt, share = made.game, shareLoaded = true).stage)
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
