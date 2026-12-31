package dev.jeromeswannack.chineselearning.lab.ui.misheard

import dev.jeromeswannack.chineselearning.lab.core.misheard.Misheard
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardAnswer
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardPair
import dev.jeromeswannack.chineselearning.lab.core.misheard.MisheardTake
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map

object MisheardSamples {
    val source = MisheardSource("我想买一个手机。", "Wǒ xiǎng mǎi yí gè shǒujī", "I want to buy a phone.", noteId = "n1", sentenceId = "s1")

    fun pair(id: String, at: Long, said: String, saidPinyin: String, saidEnglish: String, heard: String, heardPinyin: String, heardEnglish: String?) =
        MisheardPair(id = id, created_at = at, updated_at = at, said = said, said_pinyin = saidPinyin, said_english = saidEnglish, heard = heard, heard_pinyin = heardPinyin, heard_english = heardEnglish, voice = "v1")

    val phone = pair("p1", 3_000, "我想买一个手机。", "Wǒ xiǎng mǎi yí gè shǒujī", "I want to buy a phone.", "我想卖一个手机。", "Wǒ xiǎng mài yí gè shǒujī", "I want to sell a phone.")
    val soup = pair("p2", 2_000, "你要不要喝汤？", "Nǐ yào bu yào hē tāng?", "Do you want some soup?", "你要不要喝糖？", "Nǐ yào bu yào hē táng?", null)
    val train = pair("p3", 1_000, "他四点就到了。", "Tā sì diǎn jiù dào le", "He arrived as early as four.", "他十点就到了。", "Tā shí diǎn jiù dào le", "He arrived as early as ten.")
    val same = pair("p4", 500, "她在公园里等你。", "Tā zài gōngyuán lǐ děng nǐ", "She is waiting for you in the park.", "他在公园里等你。", "Tā zài gōngyuán lǐ děng nǐ", "He is waiting for you in the park.")
}

/** The phone's part, in memory; [played] is what was heard. */
class FakeMisheardHost(pairs: List<MisheardPair> = emptyList(), answers: List<MisheardAnswer> = emptyList(), var connected: Boolean = true, private val clipsHere: Boolean = false) : MisheardHost {
    val kept = MutableStateFlow(pairs)
    val answered = MutableStateFlow(answers)
    val clips = HashSet<String>().apply { if (clipsHere) addAll(pairs.map { it.id }) }
    val played = ArrayList<Triple<String, String, Float>>()
    val tracked = ArrayList<Pair<String, Map<String, Any?>>>()
    val asked = ArrayList<String>()
    var ttsUp = true
    /** Held back until completed: the English comes later than the audio. */
    var english = CompletableDeferred<String?>()
    var uploads = 0
    var misses = 0
    var done = 0
    var clock = 10_000L
    var seed = 7
    private var ids = 0

    override val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    override val pairs = kept.map { l -> l.filter { !it.deleted }.sortedByDescending { it.created_at } }
    override val answers = answered
    override suspend fun keep(pair: MisheardPair): Boolean { kept.value += pair; return true }
    override suspend fun update(id: String, change: (MisheardPair) -> MisheardPair): MisheardPair? {
        val next = kept.value.firstOrNull { it.id == id && !it.deleted }?.let(change)?.copy(updated_at = ++clock) ?: return null
        kept.value = kept.value.map { if (it.id == id) next else it }
        return next
    }
    override suspend fun remove(id: String) { update(id) { it.copy(deleted = true) } }
    override suspend fun keep(answer: MisheardAnswer) { answered.value += answer }
    override fun upload() { uploads++ }
    override suspend fun pull() { asked += "pull" }
    override suspend fun voiceOf(heard: String, sentenceId: String?): String? { asked += "voice $heard $sentenceId"; return "v9" }
    override suspend fun englishOf(heard: String, saidEnglish: String?): String? { asked += "english $heard"; return english.await() }
    override suspend fun ready(pairs: List<MisheardPair>) = pairs.map { it.id }.filter { it in clips }.toSet()
    override suspend fun fetchClips(pair: MisheardPair): Boolean {
        if (pair.id in clips) return true
        return (connected && ttsUp).also { if (it) clips += pair.id }
    }
    override suspend fun play(pair: MisheardPair, side: String, rate: Float): Boolean { played += Triple(pair.id, side, rate); return true }
    /** What each question's recording was, as it played; a recording's id says its sentence. */
    val takesPlayed = ArrayList<String>()
    val claimed = ArrayList<MisheardTake>()
    val released = HashSet<String>()
    val heardTakes = ArrayList<String>()
    val stocked = ArrayList<List<String>>()
    /** Held back until completed: the recording is still being made. */
    var making: CompletableDeferred<Unit>? = null
    override suspend fun claimTake(pair: MisheardPair, side: String, lastVoice: String?): MisheardTake? {
        making?.await()
        if (!connected) return null
        return MisheardTake("take${claimed.size}", if (lastVoice == "a") "b" else "a", 1, pair_id = pair.id, side = side).also { claimed += it }
    }
    override fun releaseTake(take: MisheardTake) { released += take.id }
    override suspend fun heardTake(take: MisheardTake) { heardTakes += take.id }
    override suspend fun play(take: MisheardTake, rate: Float): Boolean {
        takesPlayed += take.id
        played += Triple(take.pair_id, take.side, rate)
        return true
    }
    override fun stockTakes(pairs: List<MisheardPair>) { stocked += pairs.map { it.id } }
    override fun stopAudio() {}
    override fun pinyin(text: String) = when (text) {
        "我想买一个手机。" -> "Wǒ xiǎng mǎi yí gè shǒujī"
        "我想卖一个手机。" -> "Wǒ xiǎng mài yí gè shǒujī"
        "他在公园里等你。", "她在公园里等你。" -> "Tā zài gōngyuánlǐ děng nǐ" // spaced another way than the card's
        else -> text
    }
    override fun online() = connected
    override fun now() = ++clock
    override fun newId() = "id${++ids}"
    override fun randomSeed() = seed
    override fun track(event: String, props: Map<String, Any?>) { tracked += event to props }
    override fun feelMiss() { misses++ }
    override fun feelDone() { done++ }
}

internal fun wrongSide(played: String) = Misheard.other(played)
