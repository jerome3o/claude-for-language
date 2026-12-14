package dev.jeromeswannack.chineselearning.lab.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.IOException

/** The sentence sync page by page (SentencePaging.kt, the web's `syncSentenceSets`). */
class SentencePagingTest {
    private fun row(id: String, note: String) = SentenceDto(id = id, note_id = note, position = 0, hanzi = "我去银行。")

    @Test fun followsNextAndKeepsTheFirstPagesServerTime() = runBlocking {
        val pages = mapOf<String?, SentencesPageDto>(
            null to SentencesPageDto(listOf(row("a", "n1")), listOf("n1"), "2026-12-14T10:00:00.000Z", next = "n1"),
            "n1" to SentencesPageDto(listOf(row("b", "n2"), row("c", "n2")), listOf("n2"), "2026-12-14T10:00:05.000Z", next = null),
        )
        val asked = mutableListOf<String?>()
        val applied = mutableListOf<Pair<List<String>, Boolean>>()
        val r = SentencePaging.pull(
            fetch = { after -> asked += after; pages.getValue(after) },
            apply = { page, first -> applied += page.sentences.map { it.id } to first },
        )
        assertEquals(listOf(null, "n1"), asked)
        assertEquals(listOf(listOf("a") to true, listOf("b", "c") to false), applied)
        assertEquals(3, r.rows)
        assertEquals("2026-12-14T10:00:00.000Z", r.cursor)
    }

    @Test fun anOldServerWithoutNextIsOnePage() = runBlocking {
        val r = SentencePaging.pull(fetch = { SentencesPageDto(listOf(row("a", "n1")), null, "t1") }, apply = { _, _ -> })
        assertEquals(1, r.rows)
        assertEquals("t1", r.cursor)
    }

    @Test fun aFailedPageThrowsSoTheOldCursorStays() {
        var n = 0
        assertThrows(IOException::class.java) {
            runBlocking {
                SentencePaging.pull(
                    fetch = { if (n++ == 0) SentencesPageDto(emptyList(), listOf("n1"), "t1", next = "n1") else throw IOException("offline") },
                    apply = { _, _ -> },
                )
            }
        }
    }

    @Test fun aRepeatedNextStops() = runBlocking {
        var calls = 0
        val r = SentencePaging.pull(fetch = { calls++; SentencesPageDto(emptyList(), emptyList(), "t1", next = "n1") }, apply = { _, _ -> })
        assertEquals(2, calls)
        assertEquals("t1", r.cursor)
    }
}
