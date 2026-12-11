package dev.jeromeswannack.chineselearning.lab.ui.toneear

import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEar
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneEarAnswer
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneFill
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneNote
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneQuestion
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneResult
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneScore
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneSentence
import dev.jeromeswannack.chineselearning.lab.core.tones.ToneSentenceSet

/** Seed vocabulary with real tone mates (the PR's screenshots too): 买 / 卖, 汤 / 糖, 有 / 又, 时间 / 实践, 问 / 吻 … */
object ToneEarSamples {
    private fun n(id: String, hanzi: String, pinyin: String, english: String, studied: Boolean = true) = ToneNote(id, hanzi, pinyin, english, studied)

    val notes = listOf(
        n("n1", "买", "mǎi", "to buy"), n("n2", "卖", "mài", "to sell"),
        n("n3", "汤", "tāng", "soup"), n("n4", "糖", "táng", "sugar"),
        n("n5", "有", "yǒu", "to have"), n("n6", "又", "yòu", "again"),
        n("n7", "时间", "shíjiān", "time"), n("n8", "实践", "shíjiàn", "practice", false),
        n("n9", "问", "wèn", "to ask"), n("n10", "吻", "wěn", "to kiss", false),
        n("n11", "你好", "nǐ hǎo", "hello"), n("n12", "谢谢", "xièxie", "thank you"),
        n("n13", "睡觉", "shuìjiào", "to sleep"), n("n14", "水饺", "shuǐjiǎo", "dumplings", false),
    )

    val audio: Map<String, String> = notes.associate { it.id to "generated/${it.id}.mp3" }

    val sentences = listOf(
        ToneSentenceSet(
            "买|卖",
            listOf(
                ToneSentence(
                    "买|卖#0", "我想___一个手机。",
                    listOf(
                        ToneFill("买", "我想买一个手机。", "Wǒ xiǎng mǎi yígè shǒujī.", "I want to buy a phone."),
                        ToneFill("卖", "我想卖一个手机。", "Wǒ xiǎng mài yígè shǒujī.", "I want to sell a phone."),
                    ),
                    ambiguous = true,
                ),
            ),
        ),
        ToneSentenceSet(
            "汤|糖",
            listOf(
                ToneSentence(
                    "汤|糖#0", "他给了我一碗___。",
                    listOf(
                        ToneFill("汤", "他给了我一碗汤。", "Tā gěi le wǒ yì wǎn tāng.", "He gave me a bowl of soup."),
                        ToneFill("糖", "他给了我一碗糖。", "Tā gěi le wǒ yì wǎn táng.", "He gave me a bowl of sugar."),
                    ),
                    ambiguous = true,
                ),
            ),
        ),
    )

    /** A round of [mode] from the seed vocabulary. */
    fun round(mode: String, seed: Int = 4, size: Int = ToneEar.ROUND_SIZE): List<ToneQuestion> =
        ToneEar.buildRound(notes, sentences, emptyList(), mode, seed, size)
}

class FakeToneEarHost(
    var clock: () -> Long = { 1_700_000_000_000L },
    var online: Boolean = true,
    private val words: ToneEarWords = ToneEarWords(ToneEarSamples.notes, ToneEarSamples.audio),
    private val sentences: List<ToneSentenceSet> = ToneEarSamples.sentences,
) : ToneEarHost {
    val played = ArrayList<Pair<String, Float>>()
    val tracked = ArrayList<Pair<String, Map<String, Any?>>>()
    val recorded = ArrayList<ToneResult>()
    /** The answers queued for upload, and how often the round asked for the upload. */
    val answers = ArrayList<ToneEarAnswer>()
    var uploads = 0
    private var ids = 0
    val bests = HashMap<String, ToneScore>()
    var settings = ToneEarSettings()
    var misses = 0
    var celebrated = 0
    var refreshed = 0

    override suspend fun loadWords() = words
    override suspend fun loadSentences() = sentences
    override suspend fun refreshSentences(): ToneSentenceStatus? { refreshed++; return if (online) ToneSentenceStatus(1, sentences.size) else null }
    override suspend fun history() = recorded.toList()
    override suspend fun record(result: ToneResult, answer: ToneEarAnswer) {
        recorded += result
        answers += answer
    }
    override fun uploadAnswers() { uploads++ }
    override fun newId() = "id-${++ids}"
    override fun tzOffsetMin(at: Long) = 780
    override fun prefetch(questions: List<ToneQuestion>, audio: Map<String, String>) {}
    override fun online() = online
    override fun now() = clock()
    override fun randomSeed() = 4
    override fun playWord(key: String?, rate: Float) { played += (key ?: "") to rate }
    override fun playSentence(text: String, rate: Float) { played += "sentence:$text" to rate }
    override fun stopAudio() {}
    override fun loadSettings() = settings
    override fun saveSettings(s: ToneEarSettings) { settings = s }
    override fun best(mode: String) = bests[mode]
    override fun recordScore(mode: String, score: ToneScore): Boolean {
        if (!ToneEar.isNewBest(bests[mode], score)) return false
        bests[mode] = score
        return true
    }
    override fun track(event: String, props: Map<String, Any?>) { tracked += event to props }
    override fun feelMiss() { misses++ }
    override fun feelDone() { celebrated++ }
}
