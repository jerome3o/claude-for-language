package dev.jeromeswannack.chineselearning.lab.core.calendar

/** Port of shared/calendar/intervals.ts: [start, end) in epoch ms, and sets of them. */
data class CalendarSpan(val start: Long, val end: Long)

object CalendarSpans {
    fun merge(spans: List<CalendarSpan>): List<CalendarSpan> {
        val out = mutableListOf<CalendarSpan>()
        for (s in spans.filter { it.end > it.start }.sortedWith(compareBy({ it.start }, { it.end }))) {
            val last = out.lastOrNull()
            if (last != null && s.start <= last.end) out[out.size - 1] = last.copy(end = maxOf(last.end, s.end)) else out += s
        }
        return out
    }

    fun subtract(from: List<CalendarSpan>, remove: List<CalendarSpan>): List<CalendarSpan> {
        val cuts = merge(remove)
        val out = mutableListOf<CalendarSpan>()
        for (s in merge(from)) {
            var start = s.start
            for (c in cuts) {
                if (c.end <= start) continue
                if (c.start >= s.end) break
                if (c.start > start) out += CalendarSpan(start, c.start)
                start = maxOf(start, c.end)
            }
            if (start < s.end) out += CalendarSpan(start, s.end)
        }
        return out
    }

    fun intersect(a: List<CalendarSpan>, b: List<CalendarSpan>): List<CalendarSpan> {
        val x = merge(a)
        val y = merge(b)
        val out = mutableListOf<CalendarSpan>()
        var i = 0
        var j = 0
        while (i < x.size && j < y.size) {
            val start = maxOf(x[i].start, y[j].start)
            val end = minOf(x[i].end, y[j].end)
            if (end > start) out += CalendarSpan(start, end)
            if (x[i].end < y[j].end) i++ else j++
        }
        return out
    }

    fun clip(spans: List<CalendarSpan>, from: Long, to: Long) = intersect(spans, listOf(CalendarSpan(from, to)))
    fun covers(spans: List<CalendarSpan>, start: Long, end: Long): Boolean = merge(spans).any { it.start <= start && it.end >= end }
    fun overlaps(spans: List<CalendarSpan>, start: Long, end: Long): Boolean = spans.any { it.start < end && it.end > start }
}
