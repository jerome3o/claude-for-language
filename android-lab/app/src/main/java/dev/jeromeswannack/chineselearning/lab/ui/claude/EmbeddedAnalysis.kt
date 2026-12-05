package dev.jeromeswannack.chineselearning.lab.ui.claude

import dev.jeromeswannack.chineselearning.lab.core.CoachJsonReply
import dev.jeromeswannack.chineselearning.lab.ui.claudechat.ClaudeChatMsg

/**
 * Port of frontend/src/components/claude/embeddedAnalysis.ts: a Claude reply that carries a Coach check card as
 * raw JSON (core CoachJsonReply; docs/CHAT.md "Coach follow-ups never show JSON") is shown as the card plus its
 * prose — never as JSON, while it streams in or once stored. The card becomes a message of its own
 * ([CoachJsonReply.embeddedId], content type "analysis") drawn by the thread's `special`; the reply keeps its id
 * with only the prose.
 */
internal fun expandEmbeddedAnalyses(list: List<ClaudeChatMsg>): List<ClaudeChatMsg> = buildList {
    for (m in list) {
        if (m.role != "assistant" || m.contentType != "text" || m.status == "failed" || m.text.isEmpty()) {
            add(m)
            continue
        }
        val split = CoachJsonReply.split(m.text)
        if (split.kind == "none") {
            add(m)
            continue
        }
        val pending = m.status == "pending"
        add(
            ClaudeChatMsg(
                CoachJsonReply.embeddedId(m.id), "assistant", split.analysis ?: "", m.answerLang,
                status = if (split.kind == "partial" && pending) "pending" else null,
                contentType = "analysis",
            ),
        )
        if (split.text.isNotEmpty() || (pending && split.kind == "analysis")) add(m.copy(text = split.text))
    }
}
