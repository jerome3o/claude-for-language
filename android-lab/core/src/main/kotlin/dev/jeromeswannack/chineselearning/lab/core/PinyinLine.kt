package dev.jeromeswannack.chineselearning.lab.core

/**
 * Port of shared/pinyin/noHanzi.ts: a pinyin line never shows hanzi ("xiān nǐ xūyào煸fàn" — a character a pinyin source
 * didn't know, glued into the line). Each Chinese character left in a line becomes its reading, or is left out.
 * Parity-tested (parity/fixtures/restore-word.ts → RestoreWordParityTest).
 */
object PinyinLine {
    private val HAN = Regex("\\p{IsHan}")
    private val SPACES = Regex("\\s+")
    private val SPACE_BEFORE_PUNCT = Regex("\\s+([,.!?;:，。！？、；：])")

    /** Port of `pinyinHasHanzi`. */
    fun hasHanzi(line: String): Boolean = HAN.containsMatchIn(line)

    /** Port of `pinyinWithoutHanzi`: each Chinese character → its reading as a word of its own, else left out. */
    fun withoutHanzi(line: String, readingOf: ((String) -> String?)? = null): String {
        if (line.isEmpty() || !HAN.containsMatchIn(line)) return line
        val sb = StringBuilder()
        var i = 0
        while (i < line.length) {
            val cp = line.codePointAt(i)
            val n = Character.charCount(cp)
            val ch = line.substring(i, i + n)
            if (Character.UnicodeScript.of(cp) == Character.UnicodeScript.HAN) {
                val r = readingOf?.invoke(ch)?.trim().orEmpty()
                sb.append(if (r.isNotEmpty() && !HAN.containsMatchIn(r)) " $r " else " ")
            } else {
                sb.append(ch)
            }
            i += n
        }
        return SPACE_BEFORE_PUNCT.replace(SPACES.replace(sb.toString(), " "), "$1").trim()
    }
}
