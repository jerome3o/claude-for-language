package dev.jeromeswannack.chineselearning.lab.testing

import androidx.compose.runtime.Composer
import androidx.compose.runtime.CompositionTracer
import androidx.compose.runtime.InternalComposeTracingApi
import java.util.Collections

/**
 * Counts which composables ran, with the Compose compiler's own trace events: one per function whose body ran, none
 * for one that was skipped. `val c = Recompositions(); c.start(); … ; c.stop()` → names, one per run.
 */
@OptIn(InternalComposeTracingApi::class)
class Recompositions {
    private val ran = Collections.synchronizedList(ArrayList<String>())
    @Volatile private var on = false

    init {
        Composer.setTracer(object : CompositionTracer {
            override fun isTraceInProgress() = on
            override fun traceEventStart(key: Int, dirty1: Int, dirty2: Int, info: String) { ran += info.substringBefore(" (").substringAfterLast('.') }
            override fun traceEventEnd() {}
        })
    }

    fun start() { ran.clear(); on = true }

    fun stop(): Count { on = false; return Count(ran.toList()) }

    class Count(val names: List<String>) {
        fun of(vararg composables: String): Int = names.count { it in composables }
        override fun toString() = names.groupingBy { it }.eachCount().entries.sortedByDescending { it.value }.take(25).joinToString("\n") { "    ${it.value} ${it.key}" }
    }
}
