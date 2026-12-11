package dev.jeromeswannack.chineselearning.es.ui.shadow

import dev.jeromeswannack.chineselearning.lab.core.CardQueue
import dev.jeromeswannack.chineselearning.lab.core.es.EsShadow
import dev.jeromeswannack.chineselearning.lab.data.CardEntity
import dev.jeromeswannack.chineselearning.lab.data.NoteEntity
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** 跟读: her notes → sentences (studied = a card past new, newest first), and the phone's ratings. */
class ShadowTest {
    private fun note(id: String, created: String, sentence: String?, audio: String? = "/api/audio/generated/${id}_s.mp3") = NoteEntity(
        id = id, deckId = "d", hanzi = "la farmacia", pinyin = "", english = "药店", audioUrl = "/api/audio/generated/$id.mp3",
        funFacts = null, context = null, sentenceClue = sentence, sentenceCluePinyin = null, sentenceClueTranslation = "例句",
        sentenceClueAudioUrl = audio, alternatives = null, createdAt = created,
    )

    @Test fun notesBecomeSentencesNewestFirst() {
        val notes = listOf(
            note("a", "2026-12-01 10:00:00", "¿Dónde está la farmacia?"),
            note("b", "2026-12-08 10:00:00", "Me duele la garganta desde ayer."),
            note("c", "2026-12-05 10:00:00", "Hola.", audio = null),
        )
        val cards = listOf(
            CardEntity("a1", "a", "d", "hanzi_to_meaning", queue = CardQueue.REVIEW),
            CardEntity("b1", "b", "d", "hanzi_to_meaning", queue = CardQueue.NEW),
        )
        val shadowNotes = shadowNotes(notes, cards)
        assertEquals(listOf("b", "c", "a"), shadowNotes.map { it.id })
        assertEquals(listOf(false, false, true), shadowNotes.map { it.studied })
        val items = EsShadow.items(shadowNotes)
        assertEquals(listOf("b:s", "a:s"), items.map { it.key })
        // Studied sentences come first in a sitting.
        assertEquals(listOf("a:s", "b:s"), EsShadow.order(items, emptyMap(), 0).map { it.key })
    }

    @Test fun theStoreKeepsRatingsSpeedAndText() {
        val dir = Files.createTempDirectory("es-shadow").toFile()
        val store = ShadowStore(dir)
        assertEquals(1f, store.state().speed)
        store.rate("a:s", again = true, nowMs = 5)
        store.rate("a:s", again = false, nowMs = 9)
        store.setSpeed(0.75f)
        store.setShowText(false)
        val again = ShadowStore(dir).state()
        assertEquals(EsShadow.Record(9, false, 2), again.records["a:s"])
        assertEquals(0.75f, again.speed)
        assertFalse(again.showText)
        store.clear()
        assertTrue(ShadowStore(dir).state().records.isEmpty())
    }

    @Test fun aBrokenFileIsAFreshStart() {
        val dir = Files.createTempDirectory("es-shadow").toFile()
        java.io.File(dir, "es-shadow.json").writeText("{not json")
        assertEquals(ShadowStore.State(), ShadowStore(dir).state())
    }
}
