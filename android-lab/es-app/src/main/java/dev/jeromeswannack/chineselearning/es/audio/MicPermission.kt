package dev.jeromeswannack.chineselearning.es.audio

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberUpdatedState

/**
 * Asks for the microphone (RECORD_AUDIO) — the returned function shows the system prompt; [onResult] gets
 * whether it was granted. Check [EsRecorder.hasPermission] first: when already granted, just start.
 */
@Composable
fun rememberMicPermission(onResult: (granted: Boolean) -> Unit): () -> Unit {
    val callback = rememberUpdatedState(onResult)
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> callback.value(granted) }
    return { runCatching { launcher.launch(EsRecorder.PERMISSION) }.onFailure { callback.value(false) } }
}
