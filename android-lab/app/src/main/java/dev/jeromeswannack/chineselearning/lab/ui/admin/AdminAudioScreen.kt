package dev.jeromeswannack.chineselearning.lab.ui.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.Js
import dev.jeromeswannack.chineselearning.lab.core.admin.TtsSettings
import dev.jeromeswannack.chineselearning.lab.data.api.TtsProviderStatusDto
import dev.jeromeswannack.chineselearning.lab.data.api.VoiceOptionDto
import dev.jeromeswannack.chineselearning.lab.ui.kit.ConfirmDialog
import dev.jeromeswannack.chineselearning.lab.ui.kit.EmptyState
import dev.jeromeswannack.chineselearning.lab.ui.kit.ErrorState
import dev.jeromeswannack.chineselearning.lab.ui.kit.FormScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.InlineNotice
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabBottomSheet
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabChip
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabScreen
import dev.jeromeswannack.chineselearning.lab.ui.kit.LoadingState
import dev.jeromeswannack.chineselearning.lab.ui.kit.NavRow
import dev.jeromeswannack.chineselearning.lab.ui.kit.NoticeKind
import dev.jeromeswannack.chineselearning.lab.ui.kit.PrimaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SecondaryPill
import dev.jeromeswannack.chineselearning.lab.ui.kit.SectionHeader
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import dev.jeromeswannack.chineselearning.lab.ui.theme.Palette

data class AdminAudioActions(
    val onBack: () -> Unit = {},
    val reload: () -> Unit = {},
    val setEnabled: (String, Boolean) -> Unit = { _, _ -> },
    val setNumber: (String, String, String) -> Unit = { _, _, _ -> },
    val setVoice: (String, String, String) -> Unit = { _, _, _ -> },
    val playRole: (String, String) -> Unit = { _, _ -> },
    val checkAzure: () -> Unit = {},
    val togglePool: (String, Boolean) -> Unit = { _, _ -> },
    val setPoolSpeed: (String, Double) -> Unit = { _, _ -> },
    val playPool: (String) -> Unit = {},
    val checkMiniMax: () -> Unit = {},
    val setOrder: (String, List<String>) -> Unit = { _, _ -> },
    val setUpgrade: (Boolean) -> Unit = {},
    val setWindow: (Int?) -> Unit = {},
    val setCardSpeed: (Double) -> Unit = {},
    val retryFailed: () -> Unit = {},
    val runBackfill: () -> Unit = {},
    val save: () -> Unit = {},
    val reset: () -> Unit = {},
)

/** The upgrade window's choices (days); a stored value outside the list is shown too. */
private val WINDOW_CHOICES = listOf(1, 2, 3, 5, 7, 10, 14, 21, 30, 60)
private val CARD_SPEEDS = listOf(0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0)
private val POOL_FACTORS = listOf(0.8, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.15, 1.2)
private const val CARD_SPEED = 0.6

private fun n(x: Double) = Js.numberToString(x)

private fun eta(min: Double): String = if (min < 90) "${n(Js.round(min))} min" else "${n(Js.round(min / 6) / 10)} h"

/** The provider card's pill and line (web providerStatusLine): tone = off | warn | bad | ok. */
internal fun providerStatusLine(status: TtsProviderStatusDto?, enabled: Boolean): Triple<String, String, String?> {
    if (status == null) return Triple("off", "Unknown", null)
    if (!status.configured) return Triple("off", "Not configured", if (status.missing.isNotEmpty()) "Missing secret${if (status.missing.size > 1) "s" else ""}: ${status.missing.joinToString(", ")}" else null)
    if (!enabled) return Triple("warn", "Disabled", "Skipped in every order until enabled.")
    status.account_problem?.let { p ->
        val code = p.code?.toString()?.trim('"') ?: ""
        return Triple("bad", "Paused", "Account problem $code: ${p.message}" + (p.paused_until?.let { " · paused until ${adminWhen(it)}" } ?: if (p.probing) " · probing now" else ""))
    }
    return Triple("ok", "Working", status.last_success_at?.let { "Last clip ${adminWhen(it)}" } ?: "No clip made yet")
}

/**
 * `/admin/audio` — which TTS provider speaks, in what order, in which voices (web: pages/AdminAudioPage.tsx,
 * docs/AUDIO.md "Providers"). One draft, validated live (core TtsSettings.problems = mergeTtsConfig);
 * Reset / Save pinned at the bottom with the problems above them.
 */
@Composable
fun AdminAudioScreen(ui: AdminAudioUi, actions: AdminAudioActions, scrollState: androidx.compose.foundation.ScrollState = androidx.compose.foundation.rememberScrollState()) {
    val view = ui.view
    val draft = ui.draft
    if (view == null || draft == null) {
        LabScreen("Audio providers", onBack = actions.onBack) {
            item {
                when {
                    ui.offline -> EmptyState("📴", "You're offline", body = "Audio settings live on the server — connect and try again. Nothing has changed.", actionLabel = "Try again", onAction = actions.reload)
                    ui.loadError != null -> ErrorState("Couldn't load the audio settings: ${ui.loadError}", onRetry = actions.reload)
                    else -> LoadingState()
                }
            }
        }
        return
    }
    var confirmReset by remember { mutableStateOf(false) }
    var confirmBackfill by remember { mutableStateOf<String?>(null) }
    FormScreen(
        title = "Audio providers",
        onBack = actions.onBack,
        scrollState = scrollState,
        subtitle = view.updated_at?.let { "Last changed ${adminWhen(it)}" },
        footerAbove = {
            if (ui.allProblems.isNotEmpty()) {
                Column(Modifier.padding(bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    ui.allProblems.take(4).forEach { Text("• $it", color = Palette.Again, style = MaterialTheme.typography.bodySmall) }
                    if (ui.allProblems.size > 4) Text("… and ${ui.allProblems.size - 4} more", color = Palette.Again, style = MaterialTheme.typography.bodySmall)
                }
            }
            ui.notice?.let { InlineNotice(it, kind = if (ui.noticeIsError) NoticeKind.Error else NoticeKind.Success, modifier = Modifier.padding(bottom = 6.dp)) }
            Text(
                if (ui.dirty) (if (ui.allProblems.isNotEmpty()) "Fix the problems above to save" else "Unsaved changes") else "No changes",
                style = MaterialTheme.typography.bodySmall, color = Lab.colors.muted, modifier = Modifier.padding(bottom = 4.dp),
            )
        },
        footer = {
            SecondaryPill("Reset to defaults", Modifier.weight(1f).height(52.dp), enabled = !ui.saving, onClick = { confirmReset = true })
            PrimaryPill(if (ui.saving) "Saving…" else "Save", Modifier.weight(1f).height(52.dp), enabled = ui.dirty && ui.problems.isEmpty() && !ui.saving, onClick = actions.save)
        },
    ) {
        MutedText("Which text-to-speech service makes the app's audio, in what order, and in which voices.")
        if (view.effective.primary_unavailable) {
            val first = TtsSettings.PROVIDER_NAMES[view.config.storedOrder.firstOrNull()] ?: "The first provider"
            val now = view.effective.stored_order
            InlineNotice(
                "$first (first for stored clips) is unavailable right now" +
                    if (now.isNotEmpty()) " — new clips come from ${now.joinToString(" → ") { TtsSettings.PROVIDER_NAMES[it] ?: it }}." else " — and no other provider can make stored clips.",
                kind = NoticeKind.Warning,
            )
        }
        TtsSettings.PROVIDERS.forEach { id -> ProviderCard(id, ui, view.catalogue[id], actions) }
        VoicePoolCard(ui, actions)
        SectionHeader("Order")
        MutedText("Each clip asks the first provider that is enabled, configured and not paused; the rest are backups.")
        OrderCard("stored", "Stored clips (kept on devices)", "Word, card sentence and example sentence clips: saved and cached by both apps.", draft.storedOrder, view.effective.stored_order, ui, actions)
        OrderCard("live", "Live playback (played once)", "Chat read-aloud fallback and role-play replies: nobody keeps these.", draft.liveOrder, view.effective.live_order, ui, actions)
        UpgradeAndSpeedCard(draft, actions)
        BacklogCard(ui) { confirmBackfill = it }
    }
    if (confirmReset) {
        ConfirmDialog("Reset to defaults?", "Reset every provider, voice and order to the defaults? This is saved at once.", "Reset", onConfirm = actions.reset, onDismiss = { confirmReset = false }, danger = true)
    }
    confirmBackfill?.let { what ->
        ConfirmDialog(
            if (what == "run") "Run the backfill?" else "Retry failed clips now?",
            if (what == "run") "Queues up to 100 missing or out-of-date clips for the TTS providers now. Each clip is a paid TTS call."
            else "Makes every failed clip due again now (and probes a paused account). Each clip is a paid TTS call.",
            if (what == "run") "Run backfill" else "Retry",
            onConfirm = if (what == "run") actions.runBackfill else actions.retryFailed,
            onDismiss = { confirmBackfill = null },
        )
    }
}

@Composable
private fun NumberField(label: String, value: Double, text: String?, enabled: Boolean = true, modifier: Modifier = Modifier, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = text ?: if (value.isNaN()) "" else n(value),
        onValueChange = onChange,
        label = { Text(label) },
        singleLine = true,
        enabled = enabled,
        isError = text != null && text.trim().toDoubleOrNull() == null,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        modifier = modifier,
    )
}

@Composable
private fun PlayButton(busy: Boolean, enabled: Boolean, description: String, onClick: () -> Unit) {
    Text(
        if (busy) "…" else "▶",
        color = if (enabled) Lab.colors.accent else Lab.colors.muted,
        fontSize = 18.sp,
        fontWeight = FontWeight.Bold,
        modifier = Modifier.size(48.dp).clip(CircleShape).clickable(enabled = enabled, onClickLabel = description, onClick = onClick).padding(top = 12.dp).fillMaxWidth(),
        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
    )
}

@Composable
private fun ProviderCard(id: String, ui: AdminAudioUi, catalogue: List<VoiceOptionDto>?, actions: AdminAudioActions) {
    val draft = ui.draft!!
    val p = draft.provider(id)
    val status = ui.status(id)
    val (tone, label, detail) = providerStatusLine(status, p.enabled)
    val toneColor = when (tone) {
        "ok" -> Palette.Good
        "warn" -> Palette.Hard
        "bad" -> Palette.Again
        else -> Lab.colors.muted
    }
    val voices: List<TtsSettings.Voice> = catalogue?.map { TtsSettings.Voice(it.id, it.name, it.gender, it.note) } ?: TtsSettings.CATALOGUE.getValue(id)
    var picking by remember { mutableStateOf<String?>(null) }
    val canSample = status?.configured == true
    val name = TtsSettings.PROVIDER_NAMES.getValue(id)
    AdminCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(name, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Lab.colors.ink, modifier = Modifier.weight(1f))
            AdminTag(label, toneColor)
        }
        detail?.let { MutedText(it) }
        if (id == "azure" && status?.region != null) MutedText("Region: ${status.region}")
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { actions.setEnabled(id, !p.enabled) }, verticalAlignment = Alignment.CenterVertically) {
            Text("Enabled", style = MaterialTheme.typography.bodyLarge, color = Lab.colors.ink, modifier = Modifier.weight(1f))
            Switch(checked = p.enabled, onCheckedChange = { actions.setEnabled(id, it) }, colors = SwitchDefaults.colors(checkedTrackColor = Lab.colors.accent))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            NumberField("Max per minute", p.maxRpm, ui.fieldText["$id.max_rpm"], modifier = Modifier.weight(1f)) { actions.setNumber(id, "max_rpm", it) }
            Column(Modifier.weight(1f)) {
                MutedText("Learned rate")
                Text((status?.learned_rpm?.let(::n) ?: "—") + (status?.rpm_cap?.let { " / ${n(it)}" } ?: ""), fontWeight = FontWeight.Bold, color = Lab.colors.ink)
            }
        }
        status?.last_hour?.let { h -> MutedText("Last hour: ${h.ok} ok · ${h.failed} failed · ${h.rate_limited} rate-limited" + if (h.denied > 0) " · ${h.denied} denied" else "") }
        status?.last_error?.let { e -> Text("Last error ${adminWhen(e.at)}: ${e.reason}", style = MaterialTheme.typography.bodySmall, color = Palette.Again) }

        TtsSettings.ROLES.forEach { role ->
            val current = p.voices[role].orEmpty()
            val known = voices.firstOrNull { it.id == current }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(
                    Modifier.weight(1f).heightIn(min = 52.dp).clip(RoundedCornerShape(12.dp)).clickable { picking = role }.padding(vertical = 6.dp),
                ) {
                    MutedText("${TtsSettings.ROLE_LABELS.getValue(role)} voice")
                    Text(
                        known?.let { voiceLabel(it) } ?: "$current (custom)",
                        style = MaterialTheme.typography.bodyMedium, color = Lab.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis,
                    )
                }
                Text("▾", color = Lab.colors.muted)
                PlayButton(ui.sampleBusy == "$id:$role", canSample && ui.sampleBusy == null, "Play a ${TtsSettings.ROLE_LABELS.getValue(role).lowercase()} voice sample from $name") { actions.playRole(id, role) }
            }
        }
        ui.sampleError?.takeIf { it.first == id }?.let { InlineNotice(it.second, kind = NoticeKind.Error) }

        val fixedSpeed = id == "minimax"
        NumberField("Speed factor", if (fixedSpeed) 1.0 else p.speedFactor, if (fixedSpeed) null else ui.fieldText["$id.speed_factor"], enabled = !fixedSpeed, modifier = Modifier.fillMaxWidth()) { actions.setNumber(id, "speed_factor", it) }
        MutedText(
            when {
                fixedSpeed -> "MiniMax is the reference: card clips are spoken at the app’s own speed (0.6)."
                p.speedFactor.isNaN() -> "Enter a factor between 0 and 2."
                else -> "Card clips 0.6 → ${n(TtsSettings.providerRate(p, CARD_SPEED))}." + if (id == "azure") " HD voices ignore it and speak at their own pace." else ""
            },
        )
        val r = TtsSettings.PROVIDER_RATE_RANGE.getValue(id)
        NumberField("Conversation speed", p.conversationRate, ui.fieldText["$id.conversation_rate"], modifier = Modifier.fillMaxWidth()) { actions.setNumber(id, "conversation_rate", it) }
        MutedText("$name's own rate for conversation exercises (1 = its natural pace; sounds natural ${n(r.goodMin)}–${n(r.goodMax)}). The default until a learner picks a speed in the exercise's Audio menu.")

        if (id == "azure" && status?.configured == true) {
            SecondaryPill(if (ui.checkingAzure) "Checking…" else "Check region voices", Modifier.fillMaxWidth().height(48.dp), enabled = !ui.checkingAzure, onClick = actions.checkAzure)
            ui.azureVoices?.let { v ->
                if (!v.ok) Text("Couldn't list voices: ${v.error}", color = Palette.Again, style = MaterialTheme.typography.bodySmall)
                else {
                    Text("${v.voices.size} zh-CN voices in this region", fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                    v.voices.forEach { Text("${it.name} ${it.local} · ${it.gender}", fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = Lab.colors.muted) }
                }
            }
        }
    }
    picking?.let { role ->
        val current = p.voices[role].orEmpty()
        LabBottomSheet(onDismiss = { picking = null }, title = "$name · ${TtsSettings.ROLE_LABELS.getValue(role)} voice") {
            if (voices.none { it.id == current }) NavRow("✓", "$current (custom)", trailing = {}, onClick = { picking = null })
            voices.forEach { v ->
                NavRow(
                    if (v.id == current) "✓" else if (v.gender == "female") "♀" else "♂",
                    voiceLabel(v),
                    trailing = {},
                    onClick = { actions.setVoice(id, role, v.id); picking = null },
                )
            }
        }
    }
}

private fun voiceLabel(v: TtsSettings.Voice) = "${v.name} · ${v.gender}" + (v.note?.let { " — $it" } ?: "")

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VoicePoolCard(ui: AdminAudioUi, actions: AdminAudioActions) {
    val draft = ui.draft!!
    val view = ui.view!!
    val catalogue = view.voice_pool?.catalogue?.takeIf { it.isNotEmpty() }?.map { TtsSettings.Voice(it.id, it.name, it.gender, it.note) } ?: TtsSettings.MINIMAX_POOL_VOICES
    val house = draft.provider("minimax").voices.getValue("default")
    val pool = TtsSettings.effectiveVoicePool(draft)
    val houseRow = catalogue.firstOrNull { it.id == house } ?: TtsSettings.Voice(house, TtsSettings.poolVoiceName(house), TtsSettings.poolVoiceGender(house), "The house voice")
    val rows = listOf(houseRow) + catalogue.filter { it.id != house }
    val female = pool.count { TtsSettings.poolVoiceGender(it.id) == "female" }
    val male = pool.size - female
    val canSample = ui.status("minimax")?.configured == true
    var speedFor by remember { mutableStateOf<String?>(null) }
    AdminCard {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Voice pool", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Lab.colors.ink, modifier = Modifier.weight(1f))
            AdminTag("${pool.size} voice${if (pool.size == 1) "" else "s"}", Palette.Good)
        }
        MutedText("New example-sentence clips are spread over the ticked MiniMax voices: one voice per sentence, about half female and half male. Word clips stay in the house voice. Adding a voice never remakes an existing clip.")
        view.voice_pool?.sample_text?.let { MutedText("▶ plays $it at the card speed.") }
        rows.forEach { v ->
            val entry = pool.firstOrNull { it.id == v.id }
            val isHouse = v.id == house
            Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = entry != null,
                    onCheckedChange = { actions.togglePool(v.id, it) },
                    enabled = !isHouse,
                    colors = CheckboxDefaults.colors(checkedColor = Lab.colors.accent),
                )
                Column(Modifier.weight(1f)) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(v.name, fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
                        AdminTag(if (v.gender == "female") "Female" else "Male", if (v.gender == "female") Palette.Secondary else Palette.Easy)
                        if (isHouse) AdminTag("House voice · always in", Palette.Good)
                    }
                    v.note?.let { MutedText(it) }
                }
                if (entry != null) {
                    Text(
                        if (entry.speedFactor == 1.0) "×1" else "×${n(entry.speedFactor)}",
                        color = Lab.colors.accent, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(10.dp)).clickable(onClickLabel = "${v.name} speed") { speedFor = v.id }.padding(horizontal = 8.dp, vertical = 12.dp),
                    )
                }
                PlayButton(ui.sampleBusy == "pool:${v.id}", canSample && ui.sampleBusy == null, "Play ${v.name}") { actions.playPool(v.id) }
            }
        }
        MutedText("In the pool: $female female · $male male" + (if (female == 0 || male == 0) " (tick both to balance the sentences)" else "") + ".")
        ui.sampleError?.takeIf { it.first == "pool" }?.let { InlineNotice(it.second, kind = NoticeKind.Error) }
        SecondaryPill(if (ui.listingMinimax) "Checking…" else "Check MiniMax’s voice list", Modifier.fillMaxWidth().height(48.dp), enabled = !ui.listingMinimax, onClick = actions.checkMiniMax)
        ui.minimaxError?.let { Text("Couldn't list voices: $it", color = Palette.Again, style = MaterialTheme.typography.bodySmall) }
        ui.minimaxList?.let { list ->
            Text("${list.voices.size} Mandarin voices at MiniMax · ${list.voices.count { it.excluded == null }} allowed", fontWeight = FontWeight.SemiBold, color = Lab.colors.ink)
            list.voices.forEach { r ->
                Text(
                    (r.voice_name.ifEmpty { r.voice_id }) + (if (r.curated) " · curated" else "") + (r.excluded?.let { " · left out: $it" } ?: "") + (if (r.description.isNotEmpty()) " — ${r.description.joinToString(" ")}" else ""),
                    style = MaterialTheme.typography.bodySmall, color = if (r.excluded != null) Lab.colors.muted else Lab.colors.ink,
                )
            }
            if (list.missing_from_minimax.isNotEmpty()) Text("No longer listed by MiniMax: ${list.missing_from_minimax.joinToString(", ")}", color = Palette.Again, style = MaterialTheme.typography.bodySmall)
        }
    }
    speedFor?.let { id ->
        val current = pool.firstOrNull { it.id == id }?.speedFactor ?: 1.0
        val choices = (if (current !in POOL_FACTORS) listOf(current) else emptyList()) + POOL_FACTORS
        LabBottomSheet(onDismiss = { speedFor = null }, title = "${TtsSettings.poolVoiceName(id)} · speed") {
            MutedText("Card speed × this: evens out a voice that speaks noticeably faster or slower.", Modifier.padding(horizontal = 20.dp))
            choices.forEach { f ->
                NavRow(if (f == current) "✓" else "", if (f == 1.0) "Speed ×1" else "×${n(f)}", trailing = {}, onClick = { actions.setPoolSpeed(id, f); speedFor = null })
            }
        }
    }
}

@Composable
private fun OrderCard(list: String, title: String, hint: String, order: List<String>, running: List<String>, ui: AdminAudioUi, actions: AdminAudioActions) {
    val draft = ui.draft!!
    val rows = TtsSettings.orderRows(order)
    AdminCard {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
        MutedText(hint)
        rows.forEachIndexed { i, row ->
            val status = ui.status(row.id)
            val reason = if (row.included) TtsSettings.skipReason(status?.configured, status?.account_problem != null, draft, row.id) else null
            val onlyOne = row.included && order.size == 1
            Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = row.included,
                    onCheckedChange = { actions.setOrder(list, TtsSettings.toggleProvider(order, row.id, it)) },
                    enabled = !onlyOne,
                    colors = CheckboxDefaults.colors(checkedColor = Lab.colors.accent),
                )
                Text(row.position?.toString() ?: "–", fontWeight = FontWeight.Bold, color = Lab.colors.muted, modifier = Modifier.width(22.dp))
                Column(Modifier.weight(1f)) {
                    Text(TtsSettings.PROVIDER_NAMES.getValue(row.id), color = if (row.included) Lab.colors.ink else Lab.colors.muted, fontWeight = FontWeight.Medium)
                    if (!row.included) MutedText("not used")
                    reason?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Palette.Hard) }
                }
                if (row.included) {
                    MoveButton("↑", i > 0, "Move ${TtsSettings.PROVIDER_NAMES.getValue(row.id)} up") { actions.setOrder(list, TtsSettings.moveProvider(order, row.id, -1)) }
                    MoveButton("↓", i < order.size - 1, "Move ${TtsSettings.PROVIDER_NAMES.getValue(row.id)} down") { actions.setOrder(list, TtsSettings.moveProvider(order, row.id, 1)) }
                }
            }
        }
        Text(
            "Running now (saved): " + if (running.isNotEmpty()) running.joinToString(" → ") { TtsSettings.PROVIDER_NAMES[it] ?: it } else "nothing — no provider in this order can speak",
            style = MaterialTheme.typography.bodySmall, color = if (running.isEmpty()) Palette.Again else Lab.colors.muted,
        )
    }
}

@Composable
private fun MoveButton(label: String, enabled: Boolean, description: String, onClick: () -> Unit) {
    Text(
        label,
        fontSize = 20.sp,
        color = if (enabled) Lab.colors.accent else Lab.colors.faint,
        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        modifier = Modifier.size(44.dp).clip(CircleShape).clickable(enabled = enabled, onClickLabel = description, onClick = onClick).padding(top = 9.dp),
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun UpgradeAndSpeedCard(draft: TtsSettings.Config, actions: AdminAudioActions) {
    AdminCard {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { actions.setUpgrade(!draft.upgradeBackupClips) }, verticalAlignment = Alignment.CenterVertically) {
            Text("Upgrade backup clips to the first provider when it's available", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, color = Lab.colors.ink, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            Switch(checked = draft.upgradeBackupClips, onCheckedChange = actions.setUpgrade, colors = SwitchDefaults.colors(checkedTrackColor = Lab.colors.accent))
        }
        MutedText("Clips a backup provider made are remade by the backfill once ${TtsSettings.PROVIDER_NAMES[draft.storedOrder.firstOrNull()] ?: "the first provider"} answers again.")
        Text("Only for words coming up within", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = Lab.colors.ink)
        val days = draft.upgradeBackupWindowDays
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            LabChip("No limit", selected = days == null, enabled = draft.upgradeBackupClips) { actions.setWindow(null) }
            if (days != null && WINDOW_CHOICES.none { it.toDouble() == days }) LabChip("${n(days)} days", selected = true, enabled = draft.upgradeBackupClips) {}
            WINDOW_CHOICES.forEach { d -> LabChip("$d day${if (d == 1) "" else "s"}", selected = days == d.toDouble(), enabled = draft.upgradeBackupClips) { actions.setWindow(d) } }
        }
        MutedText("Only notes with a card due by the end of the owner's study day plus this many days (and ⚡ bumped, Up next, open homework) are upgraded; every other backup clip is kept. Newly due words join on later passes.")
    }
    AdminCard {
        Text("Card speed — new stored clips (MiniMax's scale, 1 = natural)", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = Lab.colors.ink)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            CARD_SPEEDS.forEach { v -> LabChip(n(v), selected = draft.cardSpeed == v) { actions.setCardSpeed(v) } }
        }
        MutedText(
            "Words, card sentences and example sentences made from now on. Clips made at ${draft.acceptedCardSpeeds.joinToString(", ") { n(it) }.ifEmpty { "no older speed" }} stay current (never remade); the devices play every clip at the learner's listening speed whatever it was made at (docs/AUDIO.md \"Card speed\").",
        )
    }
}

@Composable
private fun BacklogCard(ui: AdminAudioUi, confirm: (String) -> Unit) {
    val b = ui.backlog
    AdminCard {
        Text("Backlog", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Lab.colors.ink)
        ui.backlogError?.let { Text("Couldn't load the backlog: $it", color = Palette.Again, style = MaterialTheme.typography.bodySmall) }
        if (b == null && ui.backlogError == null) MutedText("Loading…")
        if (b != null) {
            fun sum(f: (dev.jeromeswannack.chineselearning.lab.data.api.ClipKindCountsDto) -> Int) = b.kinds.values.sumOf(f)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AdminStat(grouped(b.backlog), "to make")
                AdminStat(grouped(sum { it.missing }), "missing")
                AdminStat(grouped(sum { it.old_voice } + sum { it.google }), "old voice")
                AdminStat(grouped(sum { it.waiting_retry }), "retry")
            }
            MutedText(
                when {
                    b.backlog == 0 -> "Every clip is current."
                    b.eta_minutes != null -> "About ${eta(b.eta_minutes)} at the current rate (done ~${adminWhen(b.eta_at)})."
                    else -> "No rate measured yet — ETA unknown."
                } + (b.clips_waiting_on_account_errors?.takeIf { it > 0 }?.let { " $it clips wait on an account error." } ?: ""),
            )
            b.upgrade_window?.let { w ->
                Text(
                    "Upgrade window: ${w.days} day${if (w.days == 1) "" else "s"} → ${grouped(w.clips)} clip${if (w.clips == 1) "" else "s"} to remake" +
                        (w.eta_minutes?.takeIf { it > 0 }?.let { " (~${eta(it)})" } ?: "") +
                        " · ${grouped(w.kept_backup_clips)} ${w.providers.joinToString(" / ") { TtsSettings.PROVIDER_NAMES[it] ?: it }} clips kept.",
                    style = MaterialTheme.typography.bodySmall, color = Lab.colors.ink,
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            SecondaryPill(if (ui.backlogBusy == "retry") "Retrying…" else "Retry failed now", Modifier.weight(1f).height(48.dp), enabled = ui.backlogBusy == null) { confirm("retry") }
            SecondaryPill(if (ui.backlogBusy == "run") "Starting…" else "Run backfill", Modifier.weight(1f).height(48.dp), enabled = ui.backlogBusy == null) { confirm("run") }
        }
        ui.backlogResult?.let { InlineNotice(it, kind = if (it.startsWith("Couldn't")) NoticeKind.Error else NoticeKind.Success) }
    }
}

