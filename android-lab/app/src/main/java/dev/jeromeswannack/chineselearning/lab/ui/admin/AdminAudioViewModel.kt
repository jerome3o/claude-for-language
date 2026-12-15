package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings
import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.api.AudioBackfillDto
import dev.jeromeswannack.chineselearning.lab.data.api.AudioSettingsViewDto
import dev.jeromeswannack.chineselearning.lab.data.api.AzureRegionVoicesDto
import dev.jeromeswannack.chineselearning.lab.data.api.MiniMaxVoiceListDto
import dev.jeromeswannack.chineselearning.lab.data.api.TtsProviderStatusDto
import dev.jeromeswannack.chineselearning.lab.data.api.audioBackfill
import dev.jeromeswannack.chineselearning.lab.data.api.audioSample
import dev.jeromeswannack.chineselearning.lab.data.api.audioSettings
import dev.jeromeswannack.chineselearning.lab.data.api.isOffline
import dev.jeromeswannack.chineselearning.lab.data.api.miniMaxVoices
import dev.jeromeswannack.chineselearning.lab.data.api.poolSample
import dev.jeromeswannack.chineselearning.lab.data.api.problems
import dev.jeromeswannack.chineselearning.lab.data.api.resetAudioSettings
import dev.jeromeswannack.chineselearning.lab.data.api.retryFailedAudio
import dev.jeromeswannack.chineselearning.lab.data.api.runAudioBackfill
import dev.jeromeswannack.chineselearning.lab.data.api.saveAudioSettings
import dev.jeromeswannack.chineselearning.lab.data.api.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Plays a sample the server sent as base64 (the app: a cache file through the lessons' player). */
fun interface SamplePlayer {
    fun play(key: String, base64: String, contentType: String)
}

data class AdminAudioUi(
    val view: AudioSettingsViewDto? = null,
    val loading: Boolean = true,
    val loadError: String? = null,
    val offline: Boolean = false,
    val draft: TtsSettings.Config? = null,
    /** What a number field holds while typed ("" = NaN), by "provider.field"; cleared when a view arrives. */
    val fieldText: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
    val serverProblems: List<String> = emptyList(),
    val notice: String? = null,
    val noticeIsError: Boolean = false,
    /** "minimax:female" / "pool:<voice id>" while its sample is made. */
    val sampleBusy: String? = null,
    /** The sample's failure, shown under the card it came from ("minimax" / "azure" / "google" / "pool"). */
    val sampleError: Pair<String, String>? = null,
    val azureVoices: AzureRegionVoicesDto? = null,
    val checkingAzure: Boolean = false,
    val minimaxList: MiniMaxVoiceListDto? = null,
    val minimaxError: String? = null,
    val listingMinimax: Boolean = false,
    val backlog: AudioBackfillDto? = null,
    val backlogError: String? = null,
    /** retry | run while that runs. */
    val backlogBusy: String? = null,
    val backlogResult: String? = null,
) {
    val problems: List<String> get() = draft?.let(TtsSettings::problems).orEmpty()
    val allProblems: List<String> get() = problems + serverProblems.filter { it !in problems }
    val dirty: Boolean get() = view != null && draft != null && !TtsSettings.same(view.config, draft)
    fun status(id: String): TtsProviderStatusDto? = view?.providers?.firstOrNull { it.id == id }
}

/**
 * `/admin/audio` (web: pages/AdminAudioPage.tsx): ONE draft of the TtsConfig, validated live with the
 * core port of mergeTtsConfig (Save stays off while there are problems), saved whole with PUT; reset
 * to the defaults; ▶ samples per role and per pool voice (made by the server, a few cost money: each
 * sample is one TTS call, cached per voice + speed for the visit); the backlog with Retry failed / Run
 * backfill (both cost money — the screen confirms first).
 */
class AdminAudioViewModel(private val deps: AdminDeps, private val player: SamplePlayer) : ViewModel() {
    private val _ui = MutableStateFlow(AdminAudioUi())
    val ui: StateFlow<AdminAudioUi> = _ui.asStateFlow()
    /** Pool samples already fetched this visit (voice | factor → base64): replaying costs nothing. */
    private val poolCache = HashMap<String, Pair<String, String>>()

    init {
        load()
        loadBacklog()
    }

    private fun err(e: Throwable) = adminError(e, deps.online())

    fun load() = viewModelScope.launch {
        if (!deps.online()) {
            _ui.update { it.copy(loading = false, offline = true) }
            return@launch
        }
        _ui.update { it.copy(loading = true, loadError = null, offline = false) }
        try {
            val v = withContext(Dispatchers.IO) { deps.api.audioSettings() }
            _ui.update { it.copy(loading = false, view = v, draft = v.config, fieldText = emptyMap(), serverProblems = emptyList()) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(loading = false, offline = e.isOffline(), loadError = if (e.isOffline()) null else e.userMessage()) }
        }
    }

    /** Any edit of the draft (the web's update(fn)): server problems are cleared, the live ones recomputed. */
    fun update(f: (TtsSettings.Config) -> TtsSettings.Config) = _ui.update { s -> s.draft?.let { s.copy(draft = f(it), serverProblems = emptyList(), notice = null) } ?: s }

    /** A number field: "" → NaN (a problem), else its value; the text is kept as typed. */
    fun setNumber(provider: String, field: String, text: String) {
        val v = text.trim().replace(',', '.').toDoubleOrNull() ?: Double.NaN
        _ui.update { it.copy(fieldText = it.fieldText + ("$provider.$field" to text)) }
        update { c ->
            c.withProvider(provider) { p ->
                when (field) {
                    "max_rpm" -> p.copy(maxRpm = v)
                    "speed_factor" -> p.copy(speedFactor = v)
                    else -> p.copy(conversationRate = v)
                }
            }
        }
    }

    fun setEnabled(provider: String, on: Boolean) = update { c -> c.withProvider(provider) { it.copy(enabled = on) } }
    fun setVoice(provider: String, role: String, voice: String) = update { c -> c.withProvider(provider) { it.copy(voices = LinkedHashMap(it.voices + (role to voice))) } }
    fun setOrder(list: String, order: List<String>) = update { c -> if (list == "stored") c.copy(storedOrder = order) else c.copy(liveOrder = order) }
    fun setUpgrade(on: Boolean) = update { it.copy(upgradeBackupClips = on) }
    fun setWindow(days: Int?) = update { it.copy(upgradeBackupWindowDays = days?.toDouble()) }
    fun setCardSpeed(speed: Double) = update { it.copy(cardSpeed = speed) }

    fun togglePool(id: String, on: Boolean) = update { c ->
        val house = c.provider("minimax").voices.getValue("default")
        val order = (_ui.value.view?.voice_pool?.catalogue?.takeIf { it.isNotEmpty() }?.map { it.id } ?: TtsSettings.MINIMAX_POOL_VOICES.map { it.id })
        c.copy(voicePool = TtsSettings.togglePoolVoice(TtsSettings.effectiveVoicePool(c), id, on, house, order))
    }

    fun setPoolSpeed(id: String, factor: Double) = update { c -> c.copy(voicePool = TtsSettings.setPoolSpeed(TtsSettings.effectiveVoicePool(c), id, factor)) }

    private fun applyView(v: AudioSettingsViewDto) = _ui.update {
        it.copy(view = v.copy(azure_region_voices = it.view?.azure_region_voices), draft = v.config, fieldText = emptyMap(), serverProblems = emptyList())
    }

    fun save() = viewModelScope.launch {
        val s = _ui.value
        val draft = s.draft ?: return@launch
        if (!s.dirty || s.problems.isNotEmpty() || s.saving) return@launch
        _ui.update { it.copy(saving = true, notice = null) }
        try {
            val v = withContext(Dispatchers.IO) { deps.api.saveAudioSettings(draft) }
            applyView(v)
            deps.track("admin.audio_settings", mapOf("action" to "save"))
            _ui.update { it.copy(saving = false, notice = "Saved — the new settings apply to the next clip.", noticeIsError = false) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val server = (e as? HttpException)?.problems().orEmpty()
            _ui.update { it.copy(saving = false, serverProblems = server, notice = "Couldn't save: ${err(e)}", noticeIsError = true) }
        }
    }

    fun reset() = viewModelScope.launch {
        if (_ui.value.saving) return@launch
        _ui.update { it.copy(saving = true, notice = null) }
        try {
            val v = withContext(Dispatchers.IO) { deps.api.resetAudioSettings() }
            applyView(v)
            deps.track("admin.audio_settings", mapOf("action" to "reset"))
            _ui.update { it.copy(saving = false, notice = "Back to the default settings.", noticeIsError = false) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(saving = false, notice = "Couldn't reset: ${err(e)}", noticeIsError = true) }
        }
    }

    private fun sampleFailure(e: Throwable, providerName: String): String =
        if ((e as? HttpException)?.let { it.code == 429 || it.body?.contains("\"rate_limited\":true") == true } == true) "$providerName is busy — try again in a minute." else err(e)

    /** ▶ beside a role voice: one sample from that provider in that voice. */
    fun playRoleSample(provider: String, role: String) = viewModelScope.launch {
        val voice = _ui.value.draft?.provider(provider)?.voices?.get(role) ?: return@launch
        if (_ui.value.sampleBusy != null) return@launch
        _ui.update { it.copy(sampleBusy = "$provider:$role", sampleError = null) }
        try {
            val s = withContext(Dispatchers.IO) { deps.api.audioSample(provider, voice, role) }
            deps.track("admin.audio_sample", mapOf("provider" to provider, "kind" to "role"))
            player.play("$provider:$role:$voice", s.audio_base64, s.content_type)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(sampleError = provider to sampleFailure(e, TtsSettings.PROVIDER_NAMES.getValue(provider))) }
        } finally {
            _ui.update { it.copy(sampleBusy = null) }
        }
    }

    /** ▶ on a pool voice: the pool sentence at the card speed × its factor (made once on the server, then kept). */
    fun playPoolSample(id: String) = viewModelScope.launch {
        val draft = _ui.value.draft ?: return@launch
        val factor = TtsSettings.effectiveVoicePool(draft).firstOrNull { it.id == id }?.speedFactor ?: 1.0
        val key = "$id|${Js.numberToString(factor)}"
        poolCache[key]?.let { (b64, type) -> player.play("pool:$key", b64, type); return@launch }
        if (_ui.value.sampleBusy != null) return@launch
        _ui.update { it.copy(sampleBusy = "pool:$id", sampleError = null) }
        try {
            val s = withContext(Dispatchers.IO) { deps.api.poolSample(id, factor) }
            deps.track("admin.audio_sample", mapOf("provider" to "minimax", "kind" to "pool"))
            poolCache[key] = s.audio_base64 to s.content_type
            player.play("pool:$key", s.audio_base64, s.content_type)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(sampleError = "pool" to "Couldn't make the sample: ${sampleFailure(e, "MiniMax")}") }
        } finally {
            _ui.update { it.copy(sampleBusy = null) }
        }
    }

    fun checkAzure() = viewModelScope.launch {
        if (_ui.value.checkingAzure) return@launch
        _ui.update { it.copy(checkingAzure = true) }
        val v = try {
            withContext(Dispatchers.IO) { deps.api.audioSettings(azureVoices = true) }.azure_region_voices ?: AzureRegionVoicesDto(false, error = "no answer")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            AzureRegionVoicesDto(false, error = err(e))
        }
        _ui.update { it.copy(checkingAzure = false, azureVoices = v) }
    }

    fun checkMiniMax() = viewModelScope.launch {
        if (_ui.value.listingMinimax) return@launch
        _ui.update { it.copy(listingMinimax = true, minimaxError = null) }
        try {
            val l = withContext(Dispatchers.IO) { deps.api.miniMaxVoices() }
            _ui.update { it.copy(listingMinimax = false, minimaxList = l) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(listingMinimax = false, minimaxError = err(e)) }
        }
    }

    fun loadBacklog() = viewModelScope.launch {
        if (!deps.online()) return@launch
        try {
            val b = withContext(Dispatchers.IO) { deps.api.audioBackfill() }
            _ui.update { it.copy(backlog = b, backlogError = null) }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(backlogError = err(e)) }
        }
    }

    /** Costs money (failed clips are made again): the screen confirms first. */
    fun retryFailed() = viewModelScope.launch {
        if (_ui.value.backlogBusy != null) return@launch
        _ui.update { it.copy(backlogBusy = "retry", backlogResult = null) }
        try {
            val r = withContext(Dispatchers.IO) { deps.api.retryFailedAudio() }
            deps.track("admin.audio_backfill", mapOf("action" to "retry", "count" to r.reset))
            _ui.update {
                it.copy(backlogResult = "${r.reset} failed clip${if (r.reset == 1) "" else "s"} due again now" + (if (r.account_probe_now) " · probing the accounts" else "") + (if (r.pump_started) " · backfill running" else "") + ".")
            }
            loadBacklog()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(backlogResult = "Couldn't retry: ${err(e)}") }
        } finally {
            _ui.update { it.copy(backlogBusy = null) }
        }
    }

    /** Costs money (up to 100 clips queued): the screen confirms first. */
    fun runBackfill() = viewModelScope.launch {
        if (_ui.value.backlogBusy != null) return@launch
        _ui.update { it.copy(backlogBusy = "run", backlogResult = null) }
        try {
            val r = withContext(Dispatchers.IO) { deps.api.runAudioBackfill(100) }
            deps.track("admin.audio_backfill", mapOf("action" to "run", "count" to r.queued))
            _ui.update { it.copy(backlogResult = "Queued ${r.queued} clip${if (r.queued == 1) "" else "s"}" + (if (r.pump_started) " · backfill running" else "") + ".") }
            loadBacklog()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            _ui.update { it.copy(backlogResult = "Couldn't run the backfill: ${err(e)}") }
        } finally {
            _ui.update { it.copy(backlogBusy = null) }
        }
    }

    fun dismissNotice() = _ui.update { it.copy(notice = null) }
}
