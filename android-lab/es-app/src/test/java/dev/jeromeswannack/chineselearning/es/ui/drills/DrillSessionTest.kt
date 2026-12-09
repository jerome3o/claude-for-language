package dev.jeromeswannack.chineselearning.es.ui.drills

import dev.jeromeswannack.chineselearning.es.audio.EsTranscript
import dev.jeromeswannack.chineselearning.lab.core.es.EsDrills
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** 动词变位: the run's state (streak, best, 再练错的, 其实我说对了), a take → a result, the phone's scores. */
class DrillSessionTest {
    private val set = EsDrills.set("pasado")!!
    private fun item(id: String) = EsDrills.SETS.flatMap { it.items }.first { it.id == id }

    @Test fun theSetsComeFromTheSharedData() {
        assertEquals(listOf("pasado", "indefinido", "imperfecto", "presente", "subjuntivo"), EsDrills.SETS.map { it.id })
        assertTrue(EsDrills.SETS.last().advanced)
        assertEquals("Ayer fui al supermercado.", EsDrills.sentence(item("pasado-1")))
    }

    @Test fun streakBestAndMissed() {
        val s = DrillSession(set, seed = 7)
        assertEquals(set.items.size, s.items.size)
        assertEquals(set.items.toSet(), s.items.toSet())
        val results = listOf(DrillResult.RIGHT, DrillResult.VERB_OK, DrillResult.SELF_RIGHT, DrillResult.OTHER_FORM, DrillResult.RIGHT, DrillResult.TIMEOUT)
        val seen = ArrayList<EsDrills.DrillItem>()
        for (r in results) {
            seen += s.current!!
            assertNotNull(s.answer(r))
            assertNull(s.answer(DrillResult.RIGHT), "one answer a prompt")
            s.next()
        }
        assertEquals(0, s.streak)
        assertEquals(3, s.best)
        assertEquals(4, s.right)
        assertEquals(listOf(seen[3], seen[5]), s.missed())
        assertFalse(s.done)
    }

    @Test fun nextWaitsForAnAnswerAndTheRunEnds() {
        val s = DrillSession(set, set.items.take(2), seed = 1)
        val first = s.current
        s.next()
        assertEquals(first, s.current, "no skipping an unanswered prompt")
        s.answer(DrillResult.WRONG); s.next()
        s.answer(DrillResult.RIGHT); s.next()
        assertTrue(s.done)
        assertNull(s.current)
        assertNull(s.answer(DrillResult.RIGHT))
        assertEquals(1, s.missed().size)
    }

    @Test fun overruleTurnsAWrongAnswerIntoARightOne() {
        val s = DrillSession(set, seed = 3)
        s.answer(DrillResult.RIGHT); s.next()
        s.answer(DrillResult.OTHER_FORM)
        assertEquals(0, s.streak)
        assertEquals(DrillResult.SELF_RIGHT, s.overrule()?.result)
        assertEquals(2, s.streak)
        assertNull(s.overrule(), "already right")
        assertTrue(s.missed().isEmpty())
    }

    @Test fun aTakeBecomesAResult() {
        val fui = item("pasado-1")
        assertEquals(DrillResult.RIGHT, drillOutcome(EsTranscript.Text("ayer fui al supermercado", "live"), fui, false)?.first)
        val other = drillOutcome(EsTranscript.Text("ayer iba al supermercado", "live"), fui, false)!!
        assertEquals(DrillResult.OTHER_FORM, other.first)
        assertEquals("你说的「iba」是 过去未完成时 · 我/他", drillResultUi(fui, other.first, other.second).saidAs)
        assertEquals(DrillResult.EMPTY, drillOutcome(EsTranscript.Silent, fui, false)?.first)
        assertEquals(DrillResult.TIMEOUT, drillOutcome(EsTranscript.Silent, fui, true)?.first)
        assertEquals(DrillResult.VERB_OK, drillOutcome(EsTranscript.Text("yo fui ayer", "upload"), fui, true)?.first)
        assertNull(drillOutcome(EsTranscript.Offline, fui, false))
        assertNull(drillOutcome(EsTranscript.Failed, fui, false))
        assertNull(drillOutcome(EsTranscript.SignedOut, fui, false))
        // A reflexive verb without its pronoun: not quite, and the card names the pronoun.
        val noMe = drillOutcome(EsTranscript.Text("ayer levanté a las siete", "live"), item("pasado-15"), false)!!
        assertEquals(DrillResult.NO_PRONOUN, noMe.first)
        assertFalse(noMe.first.ok)
        assertEquals("me", drillResultUi(item("pasado-15"), noMe.first, noMe.second).missing)
        // "de" is never named a form of dar.
        val de = drillOutcome(EsTranscript.Text("ayer me regalo de mi madre", "live"), item("indefinido-14"), false)!!
        assertEquals(DrillResult.WRONG, de.first)
        assertNull(drillResultUi(item("indefinido-14"), de.first, de.second).saidAs)
        // The contrast set hides the tense (choosing it is the exercise); the others show it.
        assertTrue(EsDrills.set("pasado")!!.hideTense)
        assertTrue(EsDrills.SETS.drop(1).none { it.hideTense })
        val ui = drillResultUi(item("pasado-15"), DrillResult.RIGHT, null)
        assertEquals("Ayer me levanté a las siete.", ui.answer)
        assertEquals("me levanté", ui.form)
        assertEquals("要说的是「me levanté」（简单过去时 · 我）", ui.wanted)
    }

    @Test fun theStoreKeepsScoresAndTheTimer() {
        val dir = Files.createTempDirectory("es-drills").toFile()
        val store = DrillStore(dir)
        assertEquals(DrillStore.DEFAULT_TIMER, store.state().timerSeconds)
        store.finished("pasado", right = 15, total = 22, best = 6, nowMs = 10)
        store.finished("pasado", right = 20, total = 22, best = 4, nowMs = 20)
        store.finished("presente", right = 0, total = 0, best = 0)
        store.setTimer(6)
        val again = DrillStore(dir).state()
        assertEquals(DrillStore.SetStats(best = 6, lastRight = 20, lastTotal = 22, lastAt = 20, runs = 2), again.sets["pasado"])
        assertNull(again.sets["presente"])
        assertEquals(6, again.timerSeconds)
        store.clear()
        assertEquals(DrillStore.State(), DrillStore(dir).state())
    }
}
