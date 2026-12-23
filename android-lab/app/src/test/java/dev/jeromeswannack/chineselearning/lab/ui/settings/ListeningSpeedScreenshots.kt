package dev.jeromeswannack.chineselearning.lab.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.core.ListeningSpeed
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test
import kotlin.test.assertEquals

/** Settings → Listening & voices → "Listening speed" (ListeningSpeedSettings.kt; core ListeningSpeed) + what a change saves. */
class ListeningSpeedScreenshots : LabScreenshotTest() {
    @Test fun asMade() = shoot("listening-speed-01-as-made") {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ListeningSpeedSettingsView(ListeningSpeed.DEFAULT, "2026-12-11") { _, _ -> }
        }
    }

    @Test fun speedingUp() = shoot("listening-speed-02-speed-up") {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ListeningSpeedSettingsView(ListeningSpeed.Setting(0.6, true, 0.85, "2026-11-20"), "2026-12-11") { _, _ -> }
        }
    }

    @Test fun aChangeKeepsWhatHeHearsAndRestartsTheCount() {
        val s = ListeningSpeed.Setting(0.6, true, 0.85, "2026-11-01")
        assertEquals(0.66, ListeningSpeed.effectiveTarget(s, "2026-12-11"))
        assertEquals(ListeningSpeed.Setting(0.66, false, 0.85, null), ListeningSpeed.change(s, "2026-12-11", ListeningSpeed.Change(ramp = false)))
        assertEquals(ListeningSpeed.Setting(0.6, true, 0.85, "2026-12-11"), ListeningSpeed.change(ListeningSpeed.DEFAULT, "2026-12-11", ListeningSpeed.Change(ramp = true)))
        // A stored clip at 0.6 plays 1.1× for 66 %; a newer 0.8 clip 0.83×; a recording as it is.
        assertEquals(1.1, ListeningSpeed.playbackRate("generated/n1_ab.mp3", 0.66))
        assertEquals(0.83, ListeningSpeed.playbackRate("generated/n1_ab-r80.mp3", 0.66))
        assertEquals(1.0, ListeningSpeed.playbackRate("recordings/n1/r1.webm", 0.66))
    }
}
