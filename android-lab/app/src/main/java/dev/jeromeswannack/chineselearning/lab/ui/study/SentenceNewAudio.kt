package dev.jeromeswannack.chineselearning.lab.ui.study

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import dev.jeromeswannack.chineselearning.lab.core.SentenceHistory
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.isOffline
import kotlinx.coroutines.launch

/**
 * 🔁 New audio in a sentence's long-press menu (docs/AUDIO.md "New audio on one sentence"; the web's
 * components/study/useSentenceNewAudio.ts): the sentence's clip remade now by the first stored-clip provider, then
 * played. One sentence at a time; "Making new audio…" in the sheet; busy / failed / the hourly cap → a line in the
 * sheet; offline → "Needs a connection", nothing asked.
 */
sealed interface NewAudioResult {
    /** analytics `outcome` (ids / enums only). */
    val outcome: String
    data class Ready(val key: String) : NewAudioResult { override val outcome = "ready" }
    data object Busy : NewAudioResult { override val outcome = "busy" }
    data object Offline : NewAudioResult { override val outcome = "offline" }
    data class Limited(val message: String) : NewAudioResult { override val outcome = "limited" }
    data object Failed : NewAudioResult { override val outcome = "failed" }

    companion object {
        /** What a failed ask means: 503 busy, 429 the hourly cap (the server's words), no connection, else failed. */
        fun of(e: Throwable): NewAudioResult = when {
            e is HttpException && e.code == 503 -> Busy
            e is HttpException && e.code == 429 -> Limited(serverError(e.body) ?: "")
            e.isOffline() -> Offline
            else -> Failed
        }

        /** The sheet's line for a result that isn't Ready (null = none: the offline line or the hint shows). */
        fun message(r: NewAudioResult): String? = when (r) {
            Busy -> SentenceHistory.NEW_AUDIO_BUSY
            is Limited -> r.message.ifBlank { SentenceHistory.NEW_AUDIO_FAILED }
            Failed -> SentenceHistory.NEW_AUDIO_FAILED
            else -> null
        }

        private fun serverError(body: String?): String? = body?.let {
            runCatching { kotlinx.serialization.json.Json.parseToJsonElement(it) }.getOrNull()
        }?.let { (it as? kotlinx.serialization.json.JsonObject)?.get("error") }
            ?.let { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
    }
}

/** The sheet's 🔁 New audio row for one sentence. */
data class NewAudioControl(
    val making: Boolean,
    val offline: Boolean,
    val error: String?,
    val onNewAudio: () -> Unit,
    /** "🔁 New audio", or "· another voice" with a voice pool of 2+ (core SentenceHistory.newAudioLabel). */
    val label: String = SentenceHistory.NEW_AUDIO,
)

/** One remake at a time for a list / the round; [remake] null = no server side here (no action shown). */
class SentenceNewAudioState internal constructor(
    private val control: (rowId: String) -> NewAudioControl?,
    val reset: () -> Unit,
) {
    fun controlFor(rowId: String?): NewAudioControl? = rowId?.let(control)
}

@Composable
fun rememberSentenceNewAudio(
    /** [SentenceActions.newAudio] (it tracks the outcome); null = no action. */
    remake: (suspend (sentenceId: String, where: String) -> NewAudioResult)?,
    online: Boolean,
    where: String,
    /** The action's label (core SentenceHistory.newAudioLabel of the account's voice pool). */
    label: String = SentenceHistory.NEW_AUDIO,
    onReady: (sentenceId: String, key: String) -> Unit,
): SentenceNewAudioState {
    val scope = rememberCoroutineScope()
    var making by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<Pair<String, String?>?>(null) }
    val ready by rememberUpdatedState(onReady)
    val ask by rememberUpdatedState(remake)
    val isOnline by rememberUpdatedState(online)
    return SentenceNewAudioState(
        control = control@{ id ->
            val run = ask ?: return@control null
            NewAudioControl(
                making = making == id,
                offline = !isOnline,
                error = error?.takeIf { it.first == id }?.second,
                label = label,
                onNewAudio = start@{
                    if (making != null || !isOnline) return@start
                    making = id
                    error = null
                    scope.launch {
                        val r = try { run(id, where) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { NewAudioResult.of(e) }
                        making = null
                        if (r is NewAudioResult.Ready) ready(id, r.key) else error = id to NewAudioResult.message(r)
                    }
                },
            )
        },
        reset = { if (making == null) error = null },
    )
}
