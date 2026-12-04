package dev.jeromeswannack.chineselearning.lab.ui.dates

import dev.jeromeswannack.chineselearning.lab.core.dates.DateItem
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesGenerator
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesRound
import dev.jeromeswannack.chineselearning.lab.core.dates.DatesScore
import kotlinx.coroutines.flow.MutableStateFlow

/** A feed of fixed items, every clip "on the phone". */
class FakeDatesSource(items: List<DateItem>, override val offline: Boolean = false) : DatesSource {
    private val queue = ArrayDeque(items)
    override val changes = MutableStateFlow(0)
    var stopped = false
    override fun readyCount() = queue.size
    override fun stalled() = false
    override fun take(): DateItem? = queue.removeFirstOrNull()
    override fun retry() {}
    override fun stop() { stopped = true }
}

class FakeDatesHost(
    var clock: () -> Long,
    private val items: (Int) -> List<DateItem> = { level -> (0 until 40).map { DatesGenerator.dateItem(level, 1000 + it) } },
    var online: Boolean = true,
    var pool: Int = 0,
) : DatesHost {
    val played = ArrayList<Pair<String, Float>>()
    val tracked = ArrayList<Pair<String, Map<String, Any?>>>()
    val bests = HashMap<String, DatesScore>()
    var settings = 60 to 1
    var misses = 0
    var toppedUp = ArrayList<Int>()
    var source: FakeDatesSource? = null

    override suspend fun createSource(level: Int): DatesSource? =
        if (!online && pool == 0) null else FakeDatesSource(items(level), offline = !online).also { source = it }
    override suspend fun poolSize(level: Int) = pool
    override fun online() = online
    override fun now() = clock()
    override fun play(item: DateItem, rate: Float) { played += item.key to rate }
    override fun stopAudio() {}
    override fun loadSettings() = settings
    override fun saveSettings(duration: Int, level: Int) { settings = duration to level }
    override fun best(level: Int, duration: Int) = bests[DatesRound.bestKey(level, duration)]
    override fun recordScore(level: Int, duration: Int, score: DatesScore): Boolean {
        val key = DatesRound.bestKey(level, duration)
        if (!DatesRound.isNewBest(bests[key], score)) return false
        bests[key] = score
        return true
    }
    override fun track(event: String, props: Map<String, Any?>) { tracked += event to props }
    override fun topUpPool(level: Int) { toppedUp += level }
    override fun feelMiss() { misses++ }
}
