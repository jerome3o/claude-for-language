package dev.jeromeswannack.chineselearning.lab.data.calls

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.R
import dev.jeromeswannack.chineselearning.lab.shell.ShellLinks
import dev.jeromeswannack.chineselearning.lab.ui.connections.Connections
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

/**
 * A `lesson_calendar` push (worker services/calendar.ts `tellOther`; docs/CALENDAR.md): the other
 * person asked for a lesson, answered, booked, moved or cancelled. The server wrote the words, with
 * the time on this person's clock; a tap opens the calendar with them.
 */
object LessonTimePush {
    const val TYPE = "lesson_calendar"
    const val CHANNEL = "lab_lesson_times"

    data class News(val title: String, val body: String, val path: String, val tag: String, val recipientId: String?)

    /** FCM data → what to show; null when it isn't one, or says something this app doesn't open. */
    fun parse(data: Map<String, String>): News? {
        if (data["type"] != TYPE) return null
        val path = data["url"]?.takeIf { Regex("^/calendar/[A-Za-z0-9_-]+$").matches(it) } ?: return null
        val title = data["title"]?.takeIf { it.isNotBlank() } ?: return null
        return News(title, data["body"].orEmpty(), path, data["tag"]?.takeIf { it.isNotBlank() } ?: path, data["recipient_id"]?.takeIf { it.isNotEmpty() })
    }

    fun onMessage(app: LabApp, news: News) {
        // For someone who used this phone before: not shown.
        val me = runBlocking { Connections.myId(app.cache) }
        if (news.recipientId != null && me != null && news.recipientId != me) return
        app.scope.launch { app.safely("lesson time push") { app.calendar.refreshAll() } }
        show(app, news)
    }

    fun show(ctx: Context, news: News) {
        ctx.getSystemService(NotificationManager::class.java)?.createNotificationChannel(
            NotificationChannel(CHANNEL, "Lesson times", NotificationManager.IMPORTANCE_HIGH).apply { description = "When your tutor or student asks for, books, moves or cancels a lesson" },
        )
        val id = 0x4D000000 or (news.tag.hashCode() and 0x00FFFFFF)
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_lab)
            .setColor(ContextCompat.getColor(ctx, R.color.shell_accent))
            .setContentTitle(news.title)
            .setContentText(news.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(news.body))
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(ShellLinks.pending(ctx, id, news.path, notification = TYPE))
            .setAutoCancel(true)
            .build()
        try {
            NotificationManagerCompat.from(ctx).notify("lab_lesson_time", id, n)
        } catch (_: SecurityException) {
            // No notification permission: Home and the calendar still say it.
        }
    }
}
