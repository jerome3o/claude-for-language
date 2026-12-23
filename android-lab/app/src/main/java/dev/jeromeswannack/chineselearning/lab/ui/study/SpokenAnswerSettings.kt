package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.ui.kit.ToggleRow
import dev.jeromeswannack.chineselearning.lab.ui.settings.SettingsSection

/**
 * Settings → Cards & answers → "Skip the review — submit spoken answers as soon as I stop" (the web's
 * `SpokenAnswerSection` in SettingsPage.tsx; stateless for screenshots). Off by default. Plus
 * "Word tags on the answer" (on by default; StudyPrefs.wordTagsOn) and "Shimmer new characters"
 * (on by default; StudyPrefs.newCharShimmerOn).
 */
@Composable
fun SpokenAnswerSection(
    /** null = that switch is not shown (each of the others has its own place in Settings). */
    on: Boolean?,
    /** Settings → Cards & answers → "Word tags on the answer" (the web's `WordTagsSetting`); null = not shown. */
    wordTagsOn: Boolean? = null,
    onWordTagsChange: (Boolean) -> Unit = {},
    /** Settings → Cards & answers → "Show pictures on cards" (the web's `CardPicturesSetting`); null = not shown. */
    picturesOn: Boolean? = null,
    onPicturesChange: (Boolean) -> Unit = {},
    /** Settings → Cards & answers → "Shimmer new characters" (the web's `NewCharShimmerSetting`); null = not shown. */
    newCharShimmerOn: Boolean? = null,
    onNewCharShimmerChange: (Boolean) -> Unit = {},
    /** Settings → Cards & answers → "Hard mode" (the web's `HardModeSetting`): "off" | "red" | "all"; null = not shown. */
    hardMode: String? = null,
    onHardModeChange: (String) -> Unit = {},
    /** Settings → Cards & answers → "Sentences by ear in Hard mode" (the web's `SentencesByEarSetting`; on by default); null = not shown. */
    sentencesByEar: Boolean? = null,
    onSentencesByEarChange: (Boolean) -> Unit = {},
    /** Settings → Lessons & homework → "Hard mode in homework" (the web's `PassHardModeSetting`; default "all"); null = not shown. */
    passHardMode: String? = null,
    onPassHardModeChange: (String) -> Unit = {},
    onChange: (Boolean) -> Unit,
) {
    SpokenAnswerCard(
        on?.let {
            if (it) "On the typing cards, 🎤 checks what you said as soon as you stop."
            else "On the typing cards, 🎤 shows what you said first — Retry, Edit or Submit it."
        },
    ) {
        if (on != null) ToggleRow("🎤", SKIP_REVIEW_LABEL, on, onChange = onChange)
        if (hardMode != null) HardModeChoices(hardMode, onHardModeChange)
        if (sentencesByEar != null) {
            ToggleRow(
                "👂",
                dev.jeromeswannack.chineselearning.lab.core.SentenceRound.BY_EAR_TITLE,
                sentencesByEar,
                desc = dev.jeromeswannack.chineselearning.lab.core.SentenceRound.BY_EAR_HINT,
                onChange = onSentencesByEarChange,
            )
        }
        if (passHardMode != null) PassHardModeChoices(passHardMode, onPassHardModeChange)
        if (wordTagsOn != null) {
            ToggleRow(
                "🏷",
                WORD_TAGS_LABEL,
                wordTagsOn,
                desc = if (wordTagsOn) WORD_TAGS_ON_DESC else WORD_TAGS_OFF_DESC,
                onChange = onWordTagsChange,
            )
        }
        if (picturesOn != null) {
            ToggleRow(
                "🖼",
                PICTURES_LABEL,
                picturesOn,
                desc = if (picturesOn) PICTURES_ON_DESC else PICTURES_OFF_DESC,
                onChange = onPicturesChange,
            )
        }
        if (newCharShimmerOn != null) {
            ToggleRow(
                "✨",
                NEW_CHAR_SHIMMER_LABEL,
                newCharShimmerOn,
                desc = if (newCharShimmerOn) NEW_CHAR_SHIMMER_ON_DESC else NEW_CHAR_SHIMMER_OFF_DESC,
                onChange = onNewCharShimmerChange,
            )
        }
    }
}

@Composable
private fun SpokenAnswerCard(desc: String?, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    if (desc != null) SettingsSection("Spoken answers", desc, content = content)
    else dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard(content = content)
}

const val SKIP_REVIEW_LABEL = "Submit as soon as I stop"
const val WORD_TAGS_LABEL = "Word tags on the answer"
const val WORD_TAGS_ON_DESC = "Small tags under the meaning: noun / verb, polite / colloquial, measure word, HSK level. Tap one to see what it means."
const val WORD_TAGS_OFF_DESC = "Off — the answer shows just the word, pinyin and meaning."
const val PICTURES_LABEL = "Show pictures on cards"
const val PICTURES_ON_DESC = "A card’s picture shows with the English when you write the Chinese, and on the answer side of the other cards — never where it would give the answer away."
const val PICTURES_OFF_DESC = "Off — cards show no pictures."
const val NEW_CHAR_SHIMMER_LABEL = "Shimmer new characters"
const val NEW_CHAR_SHIMMER_ON_DESC = "A character you have never studied before shimmers softly on the card, so you can see it is new."
const val NEW_CHAR_SHIMMER_OFF_DESC = "Off — new characters look like every other character."

/**
 * One of the study card's switches (per device, StudyPrefs, like the web's localStorage ones), by its id in core
 * `AppMenu.SETTINGS`: spoken-answers, hard-mode, sentences-by-ear, homework-hard-mode, word-tags, card-pictures,
 * new-characters.
 */
@Composable
fun SpokenAnswerSettings(app: LabApp, id: String) {
    val prefs = remember { StudyPrefs.get(app) }
    var on by remember { mutableStateOf(prefs.spokenSkipReview) }
    val tagsOn by prefs.wordTagsOn.collectAsState()
    val picturesOn by prefs.picturesOn.collectAsState()
    val shimmerOn by prefs.newCharShimmerOn.collectAsState()
    val hardMode by prefs.hardMode.collectAsState()
    val passHardMode by prefs.passHardMode.collectAsState()
    val byEar by prefs.sentencesByEar.collectAsState()
    fun changed(setting: String, value: String) = app.analytics.track("settings.change", mapOf("setting" to setting, "value" to value))
    fun onOff(on: Boolean) = if (on) "on" else "off"
    SpokenAnswerSection(
        on.takeIf { id == "spoken-answers" },
        sentencesByEar = byEar.takeIf { id == "sentences-by-ear" },
        onSentencesByEarChange = { next ->
            prefs.setSentencesByEar(next)
            changed("sentences_by_ear", onOff(next))
        },
        passHardMode = passHardMode.takeIf { id == "homework-hard-mode" },
        onPassHardModeChange = { next ->
            prefs.setPassHardMode(next)
            changed("pass_hard_mode", next)
            app.analytics.track("homework.pass_hard_mode", mapOf("mode" to next, "where" to "settings"))
        },
        hardMode = hardMode.takeIf { id == "hard-mode" },
        onHardModeChange = { next ->
            prefs.setHardMode(next)
            changed("hard_mode", next)
            app.analytics.track("study.hard_mode", mapOf("action" to "set", "mode" to next, "where" to "settings"))
        },
        wordTagsOn = tagsOn.takeIf { id == "word-tags" },
        onWordTagsChange = { next ->
            prefs.setWordTagsOn(next)
            changed("word_tags", onOff(next))
        },
        picturesOn = picturesOn.takeIf { id == "card-pictures" },
        onPicturesChange = { next ->
            prefs.setPicturesOn(next)
            changed("card_pictures", onOff(next))
        },
        newCharShimmerOn = shimmerOn.takeIf { id == "new-characters" },
        onNewCharShimmerChange = { next ->
            prefs.setNewCharShimmerOn(next)
            changed("new_char_shimmer", onOff(next))
        },
    ) { next ->
        on = next
        prefs.spokenSkipReview = next
        changed("spoken_auto_submit", onOff(next))
    }
}
