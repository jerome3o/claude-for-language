package dev.jeromeswannack.chineselearning.lab.core.calls.noise

/**
 * Port of shared/calls/noise/mode.ts — 🎧 noise cancellation for my own microphone in a video call
 * (docs/VIDEO_CALLS.md "Noise cancellation"): [STANDARD] is what the phone and WebRTC do by themselves, [STRONG]
 * adds a small neural network on this phone ([NoiseCanceller]). Only what the OTHER person hears goes through it.
 * Parity-tested (parity/fixtures/calls-noise.ts → CallsNoiseParityTest).
 */
enum class NoiseMode(val wire: String, val label: String, val hint: String) {
    STANDARD("standard", "Standard", "Light clean-up that is always on."),
    STRONG(
        "strong", "Strong",
        "Turns down fans, traffic and general background noise. It can’t remove other people talking near you: there a headset helps more, and Standard may even be clearer.",
    );

    companion object {
        val DEFAULT = STANDARD
        const val TITLE = "Noise cancellation"
        const val SCOPE_NOTE = "Changes only what the other person hears. Your recording and transcript stay as they are."

        /** A remembered value — anything unknown is Standard. */
        fun of(stored: String?): NoiseMode = if (stored == STRONG.wire) STRONG else DEFAULT
    }
}

/** Why Strong isn't running although it was chosen (the mic goes on with Standard). */
enum class NoiseFallback(val wire: String) {
    LOAD("load"), SUSPENDED("suspended"), SLOW("slow"), CRASHED("crashed"), UNSUPPORTED("unsupported");

    val note: String
        get() = when (this) {
            LOAD -> "Strong noise cancellation couldn’t start, so your mic is on Standard. Everyone can still hear you."
            SLOW -> "This device is too busy for strong noise cancellation, so your mic is on Standard."
            UNSUPPORTED -> "Strong noise cancellation doesn’t work here, so your mic is on Standard."
            SUSPENDED, CRASHED -> "Strong noise cancellation stopped, so your mic is on Standard. Everyone can still hear you."
        }
}

/** [wanted] = chosen, [active] = what the other person hears now, [starting] = Strong is on its way. */
data class NoiseStatus(
    val wanted: NoiseMode = NoiseMode.STANDARD,
    val active: NoiseMode = NoiseMode.STANDARD,
    val starting: Boolean = false,
    val fallback: NoiseFallback? = null,
) {
    /** The connection-log line for what the other person hears now (null while Strong is still starting). */
    fun logLine(): String? = when {
        starting -> null
        fallback != null -> "noise cancellation: standard (strong fell back: ${fallback.wire})"
        else -> "noise cancellation: ${active.wire}"
    }
}
