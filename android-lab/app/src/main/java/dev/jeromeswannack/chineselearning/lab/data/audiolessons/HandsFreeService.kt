package dev.jeromeswannack.chineselearning.lab.data.audiolessons

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import dev.jeromeswannack.chineselearning.lab.R

/**
 * Lets hands-free turns hear him with the screen off (docs/AUDIO_LESSONS.md "Say it back"): Android gives an
 * app the microphone in the background only while a foreground service of the microphone type holds it, and
 * that service must be STARTED while the app is on screen. The audio lesson's own service is a media service
 * (Media3 promotes it as mediaPlayback only), so this one sits beside it while hands-free is on: the player
 * screen starts it (when the lesson has turns, hands-free is on and the microphone is allowed) and it stops
 * when hands-free goes off, the lesson ends or the player is released. Its quiet notification —
 * "🎧 Hands-free — listening at your turns" — opens the lesson. It does no work itself: the turns run in the
 * audio lesson engine ([HandsFree]).
 */
class HandsFreeService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val lessonId = intent?.getStringExtra(EXTRA_LESSON).orEmpty()
        ensureChannel(this)
        val open = PendingIntent.getActivity(
            this, 1,
            dev.jeromeswannack.chineselearning.lab.shell.ShellLinks.viewIntent(this, "/audio-lessons/${Uri.encode(lessonId)}"),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_lab)
            .setContentTitle(TITLE)
            .setContentText(TEXT)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(open)
            .build()
        val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val types = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && granted) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
        val ok = runCatching { ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, types) }.isSuccess
        if (!ok || !granted) stopSelf()
        running = ok && granted
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        super.onDestroy()
    }

    companion object {
        const val TITLE = "🎧 Hands-free"
        const val TEXT = "Listening at your turns — the lesson stops, you say it"
        private const val CHANNEL = "lab_handsfree"
        private const val NOTIFICATION_ID = 7302
        private const val EXTRA_LESSON = "lesson_id"
        @Volatile var running = false
            private set

        private fun ensureChannel(ctx: Context) {
            ctx.getSystemService(NotificationManager::class.java)
                ?.createNotificationChannel(NotificationChannel(CHANNEL, "Hands-free audio lessons", NotificationManager.IMPORTANCE_LOW))
        }

        /** From the player screen (the app is on screen): only with the microphone allowed. */
        fun start(ctx: Context, lessonId: String) {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
            val intent = Intent(ctx, HandsFreeService::class.java).putExtra(EXTRA_LESSON, lessonId)
            runCatching { ContextCompat.startForegroundService(ctx, intent) }
        }

        fun stop(ctx: Context) {
            if (!running) return
            runCatching { ctx.stopService(Intent(ctx, HandsFreeService::class.java)) }
            running = false
        }
    }
}
