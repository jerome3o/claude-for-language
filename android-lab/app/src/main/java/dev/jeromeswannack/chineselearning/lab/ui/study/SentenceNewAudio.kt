package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.ClipChoice
import dev.jeromeswannack.chineselearning.lab.core.SentenceHistory
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.AudioChoicesDto
import dev.jeromeswannack.chineselearning.lab.data.api.AudioPreviewDto
import dev.jeromeswannack.chineselearning.lab.data.api.isOffline

/**
 * 🔁 New audio in a sentence's long-press menu (docs/AUDIO.md "Pick the voice and speed"; the web's
 * components/study/useSentenceNewAudio.ts): the button opens the voice + speed picker ([SentenceAudioPickerSheet]) for
 * one sentence; once a take is used, the caller gets the new clip to play (and closes the sheet). Offline → the
 * button is off, "Needs a connection", nothing asked.
 */

/** What a picker step came to (the web's `SentencePickOutcome`); analytics `outcome` = [outcome]. */
sealed interface PickOutcome<out T> {
    val outcome: String
    data class Ready<T>(val value: T) : PickOutcome<T> { override val outcome = "ready" }
    data object Busy : PickOutcome<Nothing> { override val outcome = "busy" }
    data object Offline : PickOutcome<Nothing> { override val outcome = "offline" }
    data class Limited(val message: String) : PickOutcome<Nothing> { override val outcome = "limited" }
    data object Gone : PickOutcome<Nothing> { override val outcome = "gone" }
    data object Changed : PickOutcome<Nothing> { override val outcome = "changed" }
    data object Failed : PickOutcome<Nothing> { override val outcome = "failed" }

    companion object {
        /** 503 busy, 429 the hourly cap (the server's words), 404 gone, 409 changed, no connection, else failed. */
        fun of(e: Throwable): PickOutcome<Nothing> = when {
            e is HttpException && e.code == 503 -> Busy
            e is HttpException && e.code == 429 -> Limited(serverError(e.body) ?: "")
            e is HttpException && e.code == 404 -> Gone
            e is HttpException && e.code == 409 -> Changed
            e.isOffline() -> Offline
            else -> Failed
        }

        /** The panel's line for an outcome that isn't Ready. */
        fun message(r: PickOutcome<*>): String? = when (r) {
            Busy -> SentenceHistory.NEW_AUDIO_BUSY
            is Limited -> r.message.ifBlank { SentenceHistory.NEW_AUDIO_FAILED }
            Offline -> SentenceHistory.NEW_AUDIO_OFFLINE
            Gone -> ClipChoice.GONE
            Changed -> ClipChoice.CHANGED
            Failed -> SentenceHistory.NEW_AUDIO_FAILED
            else -> null
        }

        private fun serverError(body: String?): String? = body?.let {
            runCatching { kotlinx.serialization.json.Json.parseToJsonElement(it) }.getOrNull()
        }?.let { (it as? kotlinx.serialization.json.JsonObject)?.get("error") }
            ?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
    }
}

/** What the picker needs from the screen: the network steps, the device's row update and playback. */
interface SentencePickOps {
    suspend fun choices(sentenceId: String): AudioChoicesDto
    suspend fun preview(sentenceId: String, voice: String, speed: Double, discard: String?): AudioPreviewDto
    /** ✓ Use this: the take becomes the sentence's clip (on the device's rows + in the audio cache); returns its key. */
    suspend fun use(sentenceId: String, key: String): String
    /** A take not used: thrown away (best effort, fire and forget). */
    fun discard(sentenceId: String, key: String)
    fun play(key: String)
    fun stop()
    /** "Listening speed" now, as a whole percentage (null = "As made"): the panel says it plays at it. */
    fun listeningTargetPct(): Long?
}

/** The picker of one sentence, when open (it takes the sheet over). */
data class PickerArgs(
    val sentenceId: String,
    val ops: SentencePickOps,
    val where: String,
    val onUsed: (key: String) -> Unit,
    val onBack: () -> Unit,
)

/** The sheet's 🔁 New audio row for one sentence. */
data class NewAudioControl(
    val making: Boolean,
    val offline: Boolean,
    val error: String?,
    val onNewAudio: () -> Unit,
    val label: String = SentenceHistory.NEW_AUDIO,
    val picker: PickerArgs? = null,
)

/** One picker at a time for a list / the round; [ops] null = no server side here (no action shown). */
class SentenceNewAudioState internal constructor(
    private val control: (rowId: String) -> NewAudioControl?,
    val reset: () -> Unit,
) {
    fun controlFor(rowId: String?): NewAudioControl? = rowId?.let(control)
}

@Composable
fun rememberSentenceNewAudio(
    ops: SentencePickOps?,
    online: Boolean,
    where: String,
    onReady: (sentenceId: String, key: String) -> Unit,
): SentenceNewAudioState {
    var picking by remember { mutableStateOf<String?>(null) }
    val ready by rememberUpdatedState(onReady)
    val current by rememberUpdatedState(ops)
    val isOnline by rememberUpdatedState(online)
    return SentenceNewAudioState(
        control = control@{ id ->
            val o = current ?: return@control null
            NewAudioControl(
                making = false,
                offline = !isOnline,
                error = null,
                onNewAudio = { if (isOnline) picking = id },
                picker = if (picking == id) PickerArgs(id, o, where, onUsed = { key -> picking = null; ready(id, key) }, onBack = { picking = null }) else null,
            )
        },
        reset = { picking = null },
    )
}
