package dev.jeromeswannack.chineselearning.es.ui.roleplay

import dev.jeromeswannack.chineselearning.es.audio.EsSoniox
import org.junit.Assert.assertEquals
import org.junit.Test

/** The low-confidence spans 情景对话 sends with a turn (so the summary never "corrects" what may be misheard). */
class EsSonioxUnsureTest {
    private fun tok(text: String, conf: Double, final: Boolean = true) = """{"text":"$text","confidence":$conf,"is_final":$final}"""

    @Test fun consecutiveLowConfidenceFinalTokensAreOneSpan() {
        var t = EsSoniox.Transcript()
        t = EsSoniox.apply(t, """{"tokens":[${tok("Quiero", 0.98)},${tok(" pedir", 0.95)},${tok(" un", 0.41)}]}""")
        t = EsSoniox.apply(t, """{"tokens":[${tok(" cita", 0.52)},${tok(" con", 0.97)},${tok(" el", 0.3, final = false)}]}""")
        t = EsSoniox.apply(t, """{"tokens":[${tok(" médico", 0.9)},${tok(".", 0.2)},${tok(" Gracias", 0.55)}]}""")
        assertEquals("Quiero pedir un cita con médico. Gracias", t.text)
        // Not-final tokens and punctuation never count; a confident token ends a span.
        assertEquals(listOf("un cita", "Gracias"), t.unsure)
    }

    @Test fun noConfidenceNoSpans() {
        val t = EsSoniox.apply(EsSoniox.Transcript(), """{"tokens":[{"text":"Hola","is_final":true}]}""")
        assertEquals(emptyList<String>(), t.unsure)
    }
}
