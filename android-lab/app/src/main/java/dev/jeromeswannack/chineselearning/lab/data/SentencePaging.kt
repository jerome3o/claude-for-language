package dev.jeromeswannack.chineselearning.lab.data

/**
 * The sentence sync page by page (GET /api/sentences/changes?limit=&after=, the web's `syncSentenceSets`): a
 * full download of a big collection in one answer was too large for the server (Dec 2026), and a device whose
 * cursor had been reset asked for it on every sync. Pages follow `next` with the SAME `since`; the FIRST page's
 * server_time is the new cursor, returned only once the last page is in (an interrupted run keeps the old one).
 */
object SentencePaging {
    /** Notes per page, and a ceiling on pages per run (150 × 400 = 60,000 notes). */
    const val PAGE_NOTES = 150
    const val MAX_PAGES = 400

    class Result(val rows: Int, val cursor: String?)

    /**
     * [fetch] one page after a note id (null = the first); [apply] it — `first` is true for the first page,
     * which on a full download (no `since`) clears the device's rows. Returns the rows applied and the cursor to
     * store (null when the run did not finish). Exceptions from [fetch] / [apply] propagate.
     */
    suspend fun pull(
        fetch: suspend (after: String?) -> SentencesPageDto,
        apply: suspend (page: SentencesPageDto, first: Boolean) -> Unit,
    ): Result {
        var after: String? = null
        var cursor: String? = null
        var rows = 0
        for (i in 0 until MAX_PAGES) {
            val page = fetch(after)
            if (cursor == null) cursor = page.server_time
            apply(page, i == 0)
            rows += page.sentences.size
            val next = page.next
            if (next == null || next == after) return Result(rows, cursor)
            after = next
        }
        return Result(rows, null)
    }
}
