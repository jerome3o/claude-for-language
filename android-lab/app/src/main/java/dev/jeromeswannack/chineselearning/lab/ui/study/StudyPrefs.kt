package dev.jeromeswannack.chineselearning.lab.ui.study

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * The study card's own per-device settings (the web keeps these in localStorage):
 * the forced-offline override (services/offlineMode.ts `manualOfflineMode`) and whether the
 * first-card explainer has been dismissed (`firstCardExplainerSeen`), whether a spoken answer
 * skips the review step (`spokenSkipReview`) whether the answer shows word tags (`wordTagsOn`)
 * and whether never-seen characters shimmer (`newCharShimmerOn`).
 */
class StudyPrefs private constructor(context: Context) {
    private val sp = context.getSharedPreferences("lab_study", Context.MODE_PRIVATE)
    private val _forcedOffline = MutableStateFlow(sp.getBoolean(FORCED_OFFLINE, false))

    /** Forced offline: audio from the cache or the device voice, AI features off. */
    val forcedOffline: StateFlow<Boolean> = _forcedOffline

    fun setForcedOffline(on: Boolean) {
        sp.edit().putBoolean(FORCED_OFFLINE, on).apply()
        _forcedOffline.value = on
    }

    var explainerSeen: Boolean
        get() = sp.getBoolean(EXPLAINER_SEEN, false)
        set(v) = sp.edit().putBoolean(EXPLAINER_SEEN, v).apply()

    /**
     * Settings → Cards & answers → "Skip the review — submit spoken answers as soon as I stop" (OFF by default; the
     * web's services/spokenAnswerPrefs.ts): on, the 🎤 on a typing card checks what was said at once;
     * off, the transcript waits on the review step (🔁 Retry · ✏️ Edit · ✓ Submit).
     *
     * Stored under the old "Submit spoken answers automatically" key (same meaning: true = checked at
     * once). It was only ever written when someone flipped the switch, so a phone that never touched
     * it has no value and gets the new default (the review); a choice made on purpose is kept.
     */
    var spokenSkipReview: Boolean
        get() = sp.getBoolean(SPOKEN_AUTO_SUBMIT, false)
        set(v) = sp.edit().putBoolean(SPOKEN_AUTO_SUBMIT, v).apply()

    private val _wordTagsOn = MutableStateFlow(sp.getBoolean(WORD_TAGS_ON, true))

    /**
     * Settings → Cards & answers → "Word tags on the answer" (ON by default; the web's
     * services/wordTags.ts `readWordTagsOn`): the small pills under the meaning.
     */
    val wordTagsOn: StateFlow<Boolean> = _wordTagsOn

    fun setWordTagsOn(on: Boolean) {
        sp.edit().putBoolean(WORD_TAGS_ON, on).apply()
        _wordTagsOn.value = on
    }

    private val _picturesOn = MutableStateFlow(sp.getBoolean(PICTURES_ON, true))

    /**
     * Settings → Cards & answers → "Show pictures on cards" (ON by default; the web's services/noteImages.ts
     * `cardPicturesEnabled`): a note's picture with the English on meaning → hanzi, and on the
     * answer side of the other cards (core cards/NoteImage.kt).
     */
    val picturesOn: StateFlow<Boolean> = _picturesOn

    fun setPicturesOn(on: Boolean) {
        sp.edit().putBoolean(PICTURES_ON, on).apply()
        _picturesOn.value = on
    }

    private val _newCharShimmerOn = MutableStateFlow(sp.getBoolean(NEW_CHAR_SHIMMER_ON, true))

    /**
     * Settings → Cards & answers → "Shimmer new characters" (ON by default; the web's
     * services/newCharacters.ts `readNewCharShimmerOn`): never-seen characters shimmer on the card.
     */
    val newCharShimmerOn: StateFlow<Boolean> = _newCharShimmerOn

    fun setNewCharShimmerOn(on: Boolean) {
        sp.edit().putBoolean(NEW_CHAR_SHIMMER_ON, on).apply()
        _newCharShimmerOn.value = on
    }

    private val _contextMode = MutableStateFlow(sp.getBoolean(CONTEXT_MODE, false))

    /**
     * 💬 Context mode (core ContextScenes; the web's services/contextScenes.ts): listening cards play a short conversation with
     * a picture. OFF by default; the study session's 💬 chip, shown once the account has conversations.
     */
    val contextMode: StateFlow<Boolean> = _contextMode

    fun setContextMode(on: Boolean) {
        sp.edit().putBoolean(CONTEXT_MODE, on).apply()
        _contextMode.value = on
    }

    private val _youSaidEnglishOn = MutableStateFlow(sp.getBoolean(dev.jeromeswannack.chineselearning.lab.core.YouSaidEnglish.PREF_KEY, false))

    /**
     * "You said" in English (docs/STUDY_SESSION.md; the web's services/youSaidEnglishPref.ts): the EN chip on a spoken
     * sentence's "You said" — on, the English of what he said shows on every such box until he turns it off.
     */
    val youSaidEnglishOn: StateFlow<Boolean> = _youSaidEnglishOn

    fun setYouSaidEnglishOn(on: Boolean) {
        sp.edit().putBoolean(dev.jeromeswannack.chineselearning.lab.core.YouSaidEnglish.PREF_KEY, on).apply()
        _youSaidEnglishOn.value = on
    }

    companion object {
        private const val CONTEXT_MODE = "context_mode"
        private const val NEW_CHAR_SHIMMER_ON = "new_char_shimmer_on"
        private const val PICTURES_ON = "card_pictures_on"
        private const val WORD_TAGS_ON = "word_tags_on"
        private const val FORCED_OFFLINE = "forced_offline"
        private const val EXPLAINER_SEEN = "first_card_explainer_seen"
        private const val SPOKEN_AUTO_SUBMIT = "spoken_auto_submit"
        @Volatile private var instance: StudyPrefs? = null
        fun get(context: Context): StudyPrefs = instance ?: synchronized(this) {
            instance ?: StudyPrefs(context.applicationContext).also { instance = it }
        }
    }
}
