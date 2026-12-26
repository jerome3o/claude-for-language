package dev.jeromeswannack.chineselearning.lab.data.platform

import android.app.Application
import android.os.Looper
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import dev.jeromeswannack.chineselearning.lab.data.LabDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

/**
 * The write lock is never held by, or handed to, the main thread: a screen's write under way there while
 * something waits on it for another write stood still for ever (OneChatPerPairAppTest hung CI for 40 minutes).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33], application = Application::class)
class JsonCacheLockTest {
    @Test fun aWriteFinishesWhileTheMainThreadIsBusyWaitingForIt() {
        val db = Room.inMemoryDatabaseBuilder(ApplicationProvider.getApplicationContext(), LabDatabase::class.java).build()
        val cache = JsonCache(db.platform(), Json)
        val screen = CoroutineScope(Dispatchers.Main + SupervisorJob())
        repeat(100) { i ->
            repeat(3) { screen.launch { cache.put("screen/$it", "k", "$i") } }
            repeat(3) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(1) }
            runBlocking { withTimeout(10_000) { cache.put("waited", "k", "$i") } }
        }
        assertEquals("99", runBlocking { cache.get<String>("waited") })
        screen.cancel()
        db.close()
    }
}
