package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/*
 * Port of shared/call-activities/errand.ts (+ the types of 🚕 打滴滴 · 🏨 酒店入住 / 退房): the student (a) has a
 * task card in ENGLISH (💡 peeks at the Chinese) and notes what he finds out; the tutor (b) has a console in
 * Chinese (the order, the car and a map / the arrivals, the room and the bill) and fills in what the student
 * says. Done (`reveal`, either player) checks BOTH forms. Every task is DEALT from (session id, round, deal)
 * with a seeded generator — the same in both apps and the room. Parity-tested against the TS
 * (parity/fixtures/call-activities.ts → CallActivitiesParityTest); ErrandScenarios.kt is generated.
 */

/** `ErrandOption`: an option of a choice / multi field, or a thing in the scenario's data. */
@Serializable
data class ErrandOption(
    val id: String = "",
    val hanzi: String = "",
    val pinyin: String = "",
    val english: String = "",
    /** Hotel: a room's price a night / a minibar item's price (yuan). */
    val price: Int? = null,
    /** How the card says it when it differs from the label. */
    val say: ActivityWord? = null,
) {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

/** `ErrandSpot`: a gate / door of a pick-up place, on the console's map. */
@Serializable
data class ErrandSpot(
    val id: String = "",
    val name: ActivityWord = ActivityWord(),
    val near: ActivityWord = ActivityWord(),
    val x: Int = 0,
    val y: Int = 0,
    val stop: Boolean = false,
    val why: ActivityWord? = null,
)

/** `ErrandPlace`. */
@Serializable
data class ErrandPlace(val id: String = "", val name: ActivityWord = ActivityWord(), val spots: List<ErrandSpot> = emptyList())

/** `ErrandTask`: one task (a round). */
@Serializable
data class ErrandTask(val title: String = "", @SerialName("title_zh") val titleZh: String = "", val mode: String = "")

/** `ErrandField`: one field of a form — whose ([by]), how ([type]) and what is right. */
@Serializable
data class ErrandField(
    val id: String = "",
    val by: String = "",
    val type: String = "",
    val label: ActivityWord = ActivityWord(),
    val options: List<ErrandOption> = emptyList(),
    val want: String = "",
    val ok: List<String> = emptyList(),
)

/** `ErrandLine`: a line of the card (English first) or the console (Chinese first); [field] "" = none. */
@Serializable
data class ErrandLine(val icon: String = "", val field: String = "", val hanzi: String = "", val pinyin: String = "", val english: String = "") {
    val word: ActivityWord get() = ActivityWord(hanzi, pinyin, english)
}

@Serializable
data class ErrandSection(val title: ActivityWord = ActivityWord(), val lines: List<ErrandLine> = emptyList())

/** didi: the console's map. */
@Serializable
data class ErrandMap(val place: String = "", val pin: String = "", val car: String = "", val meet: String = "")

@Serializable
data class ErrandBillLine(val id: String = "", val item: ActivityWord = ActivityWord(), val amount: Int = 0)

/** hotel: the bill ([add] = the multi field whose options add their price; [remove] = the one that takes lines off). */
@Serializable
data class ErrandBill(val lines: List<ErrandBillLine> = emptyList(), val add: String = "", val remove: String = "")

/** `ErrandDeal`. */
@Serializable
data class ErrandDeal(
    val fields: List<ErrandField> = emptyList(),
    val card: List<ErrandLine> = emptyList(),
    val console: List<ErrandSection> = emptyList(),
    val map: ErrandMap? = null,
    val bill: ErrandBill? = null,
)

/** `ErrandFieldCheck`. */
@Serializable
data class ErrandFieldCheck(val field: String = "", val by: String = "", val verdict: String = "", val asked: String = "", val got: String = "")

/** `ActivitySummary.errand`. */
@Serializable
data class ErrandSummary(
    val venue: String = "",
    val tasks: Int = 0,
    @SerialName("fields_right") val fieldsRight: Int = 0,
    @SerialName("fields_total") val fieldsTotal: Int = 0,
    val missed: List<String> = emptyList(),
)

/** Port of errand.ts. Pure. */
object Errands {
    /** `ERRAND_MAX_TEXT`. */
    const val MAX_TEXT = 20
    /** `ERRAND_MAX_ID`. */
    const val MAX_ID = 40

    const val RIGHT = "right"
    const val MISSING = "missing"
    const val WRONG = "wrong"

    /** `ERRAND_MODES`. */
    val MODES: Map<String, List<String>> = linkedMapOf(
        "didi" to listOf("arrived", "wrong_pin", "no_stop"),
        "hotel" to listOf("checkin", "requests", "problem", "checkout", "bill"),
    )

    /** `ERRAND_REASON`. */
    val REASON: Map<String, String> = linkedMapOf(MISSING to "not filled in", WRONG to "not what was said")

    private fun w(h: String, p: String, e: String) = ActivityWord(h, p, e)
    private fun line(icon: String, field: String, h: String, p: String, e: String) = ErrandLine(icon, field, h, p, e)
    private fun opt(id: String, x: ActivityWord) = ErrandOption(id, x.hanzi, x.pinyin, x.english)
    private fun opt(id: String, x: ErrandOption) = ErrandOption(id, x.hanzi, x.pinyin, x.english)

    /** A seeded uint32 stream: FNV-1a of [key], then xorshift32 (the engine's shuffle). */
    private class Stream(key: String) {
        private var x: Int = CallActivities.hash32(key).toInt().let { if (it == 0) 1 else it }

        fun next(): Long {
            x = x xor (x shl 13)
            x = x xor (x ushr 17)
            x = x xor (x shl 5)
            return x.toLong() and 0xFFFFFFFFL
        }

        fun int(n: Int): Int = if (n > 0) (next() % n).toInt() else 0
    }

    private val PY_DIGITS = listOf("líng", "yāo", "èr", "sān", "sì", "wǔ", "liù", "qī", "bā", "jiǔ")
    private fun pyChar(c: Char) = if (c in '0'..'9') PY_DIGITS[c - '0'] else c.toString()

    /** `digitsWords`: digits read one by one, 1 as 幺 (yāo). */
    fun digitsWords(d: String): ActivityWord = ActivityWord(d, d.map(::pyChar).joinToString(" "), d)

    private fun minutesWords(m: Int): ActivityWord {
        val c = BookByPhone.countWords(m)
        return ActivityWord("${c.hanzi}分钟", "${c.pinyin} fēnzhōng", "$m minute${if (m == 1) "" else "s"}")
    }

    private fun yuanWords(n: Int): ActivityWord {
        val r = if (n == 2) Numbers.Reading("两", "liǎng") else Numbers.reading(n)
        return ActivityWord("${r.hanzi}块", "${r.pinyin} kuài", "¥$n")
    }

    private fun listWords(xs: List<ActivityWord>): ActivityWord {
        if (xs.isEmpty()) return w("", "", "")
        if (xs.size == 1) return xs[0]
        val head = xs.dropLast(1)
        val last = xs.last()
        return ActivityWord(
            "${head.joinToString("、") { it.hanzi }}和${last.hanzi}",
            "${head.joinToString(", ") { it.pinyin }} hé ${last.pinyin}",
            "${head.joinToString(", ") { it.english }} and ${last.english}",
        )
    }

    private val LABEL: Map<String, ActivityWord> = mapOf(
        "pickup" to w("上车点", "shàngchē diǎn", "Pick-up point"),
        "last4" to w("手机尾号", "shǒujī wěihào", "Last four digits of the phone"),
        "people" to w("人数", "rénshù", "Passengers"),
        "dest" to w("目的地", "mùdìdì", "Destination"),
        "meet" to w("在哪儿上车", "zài nǎr shàngchē", "Where you meet"),
        "plate" to w("车牌号", "chēpáihào", "Number plate"),
        "colour" to w("车的颜色", "chē de yánsè", "Colour of the car"),
        "minutes" to w("几分钟到", "jǐ fēnzhōng dào", "Minutes until they get to you"),
        "surname" to w("姓", "xìng", "Surname"),
        "room" to w("房型", "fángxíng", "Room type"),
        "nights" to w("住几晚", "zhù jǐ wǎn", "Nights"),
        "requests" to w("要求", "yāoqiú", "Requests"),
        "roomno" to w("房间号", "fángjiān hào", "Room number"),
        "deposit" to w("押金", "yājīn", "Deposit (¥)"),
        "breakfast" to w("早餐几点开始", "zǎocān jǐ diǎn kāishǐ", "Breakfast starts at"),
        "checkout" to w("几点退房", "jǐ diǎn tuìfáng", "Check-out time"),
        "latefee" to w("要不要加钱", "yào bu yào jiā qián", "Extra charge?"),
        "problem" to w("什么问题", "shénme wèntí", "The problem"),
        "fix" to w("怎么办", "zěnme bàn", "What they’ll do"),
        "wait" to w("几分钟到", "jǐ fēnzhōng dào", "Minutes until someone comes"),
        "newroom" to w("新房间号", "xīn fángjiān hào", "New room number"),
        "minibar" to w("迷你吧", "mínǐbā", "Minibar"),
        "invoice" to w("发票", "fāpiào", "Invoice"),
        "remove" to w("从账单上去掉", "cóng zhàngdān shang qùdiào", "Taken off the bill"),
        "total" to w("一共多少钱", "yígòng duōshao qián", "Total to pay (¥)"),
    )

    private fun field(id: String, by: String, type: String, want: String, ok: List<String> = listOf(want), options: List<ErrandOption> = emptyList()) =
        ErrandField(id, by, type, LABEL[id] ?: ActivityWord(), options, want, ok)

    private const val PLATE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    private val DEPOSITS = listOf(300, 500, 800, 1000)
    private val BREAKFAST_TIMES = listOf("06:30", "07:00", "07:30")
    private val CHECKOUT_TIMES = listOf("12:00", "13:00", "14:00")
    private val WAIT_MINUTES = listOf(5, 10, 15, 20)
    private val LOOKALIKES = listOf("张", "章", "陈", "程", "王", "汪")
    private const val BREAKFAST_PRICE = 58

    private fun empty() = ErrandDeal()

    /** `errandDeal`: both forms, the card, the console and the map / the bill of task [round]. Deterministic. */
    fun deal(spec: ActivitySpec, sessionId: String, round: Int, deal: Int = 0): ErrandDeal {
        val task = spec.tasks.orEmpty().getOrNull(round) ?: return empty()
        val rnd = Stream("$sessionId:$round:$deal:errand")
        return when (spec.venue) {
            "didi" -> didi(spec, task.mode, rnd)
            "hotel" -> hotel(spec, task.mode, rnd)
            else -> empty()
        }
    }

    /** `errandDealOf`: the deal a session's current round plays (null for another kind). */
    fun dealOf(s: ActivitySession): ErrandDeal? =
        if (s.spec.kind != ActivityKinds.ERRAND) null else deal(s.spec, s.sessionId, s.round, s.data.deal ?: 0)

    // ------------------------------------------------------------------ 🚕 didi

    private fun nearestStop(place: ErrandPlace, from: ErrandSpot): ErrandSpot? {
        var best: ErrandSpot? = null
        var bestD = 0
        for (s in place.spots) {
            if (!s.stop || s.id == from.id) continue
            val d = Math.abs(s.x - from.x) + Math.abs(s.y - from.y)
            if (best == null || d < bestD) {
                best = s
                bestD = d
            }
        }
        return best
    }

    private fun didi(spec: ActivitySpec, mode: String, rnd: Stream): ErrandDeal {
        val places = spec.pickups.orEmpty()
        val dests = spec.destinations.orEmpty()
        val colours = spec.colours.orEmpty()
        val cars = spec.cars.orEmpty()
        val provs = spec.provinces.orEmpty()
        if (places.isEmpty() || dests.isEmpty() || colours.isEmpty() || cars.isEmpty() || provs.isEmpty()) return empty()
        val place = places[rnd.int(places.size)]
        val stops = place.spots.filter { it.stop }
        val noStops = place.spots.filter { !it.stop }
        if (stops.isEmpty()) return empty()
        var m = mode
        if (m == "no_stop" && noStops.isEmpty()) m = "arrived"
        if (m == "wrong_pin" && stops.size < 2) m = "arrived"
        val you: ErrandSpot
        val pin: ErrandSpot
        val meet: ErrandSpot
        var car = ""
        if (m == "no_stop") {
            you = noStops[rnd.int(noStops.size)]
            pin = you
            meet = nearestStop(place, you) ?: stops[0]
        } else if (m == "wrong_pin") {
            you = stops[rnd.int(stops.size)]
            val others = stops.filter { it.id != you.id }
            pin = others[rnd.int(others.size)]
            meet = you
            car = pin.id
        } else {
            you = stops[rnd.int(stops.size)]
            pin = you
            meet = you
            car = you.id
        }
        val dest = dests[rnd.int(dests.size)]
        val otherDests = dests.filter { it.id != dest.id }
        val newDest = if (m == "no_stop" && otherDests.isNotEmpty()) otherDests[rnd.int(otherDests.size)] else dest
        val colour = colours[rnd.int(colours.size)]
        val carType = cars[rnd.int(cars.size)]
        val prov = provs[rnd.int(provs.size)]
        val city = "ABC"[rnd.int(3)]
        val tailB = StringBuilder(if (rnd.int(2) == 0) PLATE_LETTERS[rnd.int(PLATE_LETTERS.length)].toString() else rnd.int(10).toString())
        repeat(4) { tailB.append(rnd.int(10)) }
        val tail = tailB.toString()
        val last4B = StringBuilder()
        repeat(4) { last4B.append(rnd.int(10)) }
        val last4 = last4B.toString()
        val mins = LinkedHashMap<String, Int>()
        for (s in place.spots) if (s.id != pin.id) mins[s.id] = 2 + rnd.int(7)
        val eta = 2 + rnd.int(6)
        val people = 2 + rnd.int(3)
        val bags = 1 + rnd.int(2)

        val plate = "${prov.hanzi}$city·$tail"
        val platePy = "${prov.pinyin} $city ${tail.map(::pyChar).joinToString(" ")}"
        val pl = place.name
        val four = digitsWords(last4)

        val spotOptions = place.spots.map { opt(it.id, it.name) }
        val fields = ArrayList<ErrandField>()
        if (m != "arrived") fields += field("pickup", "b", "choice", meet.id, listOf(meet.id), spotOptions)
        fields += field("last4", "b", "digits", last4)
        if (m == "no_stop") {
            fields += field("people", "b", "choice", "$people", listOf("$people"), (1..4).map { n ->
                val c = BookByPhone.countWords(n)
                ErrandOption("$n", "${c.hanzi}个人", "${c.pinyin} gè rén", "$n")
            })
            fields += field("dest", "b", "choice", newDest.id, listOf(newDest.id), dests.map { opt(it.id, it) })
            fields += field("meet", "a", "choice", meet.id, listOf(meet.id), spotOptions)
        }
        fields += field("plate", "a", "plate", "$city$tail", listOf("$city$tail", tail))
        fields += field("colour", "a", "choice", colour.id, listOf(colour.id), colours.map { opt(it.id, it) })
        if (m == "wrong_pin") fields += field("minutes", "a", "digits", "${mins[you.id] ?: 0}")

        val card = ArrayList<ErrandLine>()
        card += line("📍", if (m == "wrong_pin") "pickup" else "", "我在${pl.hanzi}${you.name.hanzi}，就在${you.near.hanzi}。", "Wǒ zài ${pl.pinyin} ${you.name.pinyin}, jiù zài ${you.near.pinyin}.", "You’re waiting at ${you.name.english} of ${pl.english}, ${you.near.english}.")
        card += if (m == "no_stop") line("🔁", "dest", "订单上写的是${dest.hanzi}，可是我现在要去${newDest.hanzi}。", "Dìngdān shang xiě de shì ${dest.pinyin}, kěshì wǒ xiànzài yào qù ${newDest.pinyin}.", "The order says ${dest.english}, but now you want to go to ${newDest.english}.")
        else line("🏁", "", "我要去${dest.hanzi}。", "Wǒ yào qù ${dest.pinyin}.", "You’re going to ${dest.english}.")
        card += line("☎️", "last4", "我的手机尾号是$last4。", "Wǒ de shǒujī wěihào shì ${four.pinyin}.", "Your phone number ends in $last4.")
        if (m == "wrong_pin") card += line("🤷", "pickup", "你在哪儿？我在${you.name.hanzi}等你。", "Nǐ zài nǎr? Wǒ zài ${you.name.pinyin} děng nǐ.", "The driver can’t find you — tell them where you are and wait there.")
        if (m == "no_stop") {
            val c = BookByPhone.countWords(people)
            val b = BookByPhone.countWords(bags)
            card += line("🚫", "meet", "我这儿不能停车，我们换个地方上车吧。", "Wǒ zhèr bù néng tíngchē, wǒmen huàn ge dìfang shàngchē ba.", "Cars can’t stop where you are — agree on a place close by and walk there.")
            card += line("🧳", "people", "我们一共${c.hanzi}个人，还有${b.hanzi}个大箱子。", "Wǒmen yígòng ${c.pinyin} gè rén, hái yǒu ${b.pinyin} gè dà xiāngzi.", "There are $people of you, with $bags big suitcase${if (bags == 1) "" else "s"}.")
        }
        card += line("🚗", "plate", "你的车牌号是多少？", "Nǐ de chēpáihào shì duōshao?", "Find out the number plate.")
        card += line("🎨", "colour", "你的车是什么颜色的？", "Nǐ de chē shì shénme yánsè de?", "Find out what colour the car is.")
        if (m == "wrong_pin") card += line("⏱", "minutes", "你几分钟能到？", "Nǐ jǐ fēnzhōng néng dào?", "Find out how many minutes until they get to you.")
        if (m == "no_stop") card += line("📍", "meet", "我们在哪儿上车？", "Wǒmen zài nǎr shàngchē?", "Find out where to meet.")

        val order = listOf(
            line("📍", "", "上车点：${pl.hanzi}${pin.name.hanzi}（${pin.near.hanzi}）", "shàngchē diǎn: ${pl.pinyin} ${pin.name.pinyin} (${pin.near.pinyin})", "Pick-up: ${pin.name.english} of ${pl.english} (${pin.near.english})"),
            line("🏁", "", "目的地：${dest.hanzi}", "mùdìdì: ${dest.pinyin}", "To: ${dest.english}"),
            line("📱", "last4", "乘客手机尾号：问一下乘客", "chéngkè shǒujī wěihào: wèn yíxià chéngkè", "Passenger’s last four digits: ask them"),
        )
        val myCar = listOf(
            line("🚗", "colour", "${colour.hanzi}的${carType.hanzi}", "${colour.pinyin} de ${carType.pinyin}", "a ${colour.english} ${carType.english}"),
            line("🔢", "plate", "车牌：$plate", "chēpái: $platePy", "Plate: $plate"),
        )
        val now = ArrayList<ErrandLine>()
        if (m == "arrived") {
            now += line("🚘", "", "你已经到了${pin.name.hanzi}，就在${pin.near.hanzi}。", "Nǐ yǐjīng dào le ${pin.name.pinyin}, jiù zài ${pin.near.pinyin}.", "You’re already at ${pin.name.english}, ${pin.near.english}.")
        } else if (m == "wrong_pin") {
            now += line("🚘", "", "你到了${pin.name.hanzi}，可是没看到乘客。", "Nǐ dào le ${pin.name.pinyin}, kěshì méi kàndào chéngkè.", "You’re at ${pin.name.english}, but you can’t see the passenger.")
            for (s in place.spots) {
                if (s.id == pin.id) continue
                if (!s.stop) {
                    now += line("🚫", "", "${s.name.hanzi}不能停车（${s.why?.hanzi ?: ""}）", "${s.name.pinyin} bù néng tíngchē (${s.why?.pinyin ?: ""})", "${s.name.english}: no stopping (${s.why?.english ?: ""})")
                    continue
                }
                val mw = minutesWords(mins[s.id] ?: 0)
                now += line("⏱", if (s.id == you.id) "minutes" else "", "开到${s.name.hanzi}要${mw.hanzi}", "kāi dào ${s.name.pinyin} yào ${mw.pinyin}", "${mw.english} to ${s.name.english}")
            }
        } else {
            val ew = minutesWords(eta)
            now += line("🚘", "", "你还有${ew.hanzi}到${pl.hanzi}。", "Nǐ hái yǒu ${ew.pinyin} dào ${pl.pinyin}.", "You’re ${ew.english} from ${pl.english}.")
            now += line("🚫", "", "${you.name.hanzi}不能停车：${you.why?.hanzi ?: ""}。", "${you.name.pinyin} bù néng tíngchē: ${you.why?.pinyin ?: ""}.", "No stopping at ${you.name.english}: ${you.why?.english ?: ""}.")
            now += line("🅿️", "pickup", "${meet.name.hanzi}可以停车（${meet.near.hanzi}），让乘客走过去。", "${meet.name.pinyin} kěyǐ tíngchē (${meet.near.pinyin}), ràng chéngkè zǒu guòqù.", "You can stop at ${meet.name.english} (${meet.near.english}) — ask the passenger to walk there.")
            now += line("🧳", "people", "后备箱能放两个大箱子，最多坐四个人。", "Hòubèixiāng néng fàng liǎng gè dà xiāngzi, zuìduō zuò sì gè rén.", "The boot takes two big suitcases; four passengers at most.")
        }
        val console = listOf(
            ErrandSection(w("订单", "dìngdān", "The order"), order),
            ErrandSection(w("你的车", "nǐ de chē", "Your car"), myCar),
            ErrandSection(w("现在", "xiànzài", "Right now"), now),
        )
        return ErrandDeal(fields, card, console, ErrandMap(place.id, pin.id, car, meet.id), null)
    }

    // ------------------------------------------------------------------ 🏨 hotel

    private fun surnameOf(hanzi: String): BookingSurname = BookByPhone.SURNAMES.firstOrNull { it.hanzi == hanzi } ?: BookByPhone.SURNAMES[0]

    private fun roomNo(floor: Int, num: Int) = "$floor${if (num < 10) "0" else ""}$num"

    private fun hotel(spec: ActivitySpec, mode: String, rnd: Stream): ErrandDeal {
        val rooms = spec.roomTypes.orEmpty()
        val reqs = spec.requests.orEmpty()
        val bar = spec.minibar.orEmpty()
        val probs = spec.problems.orEmpty()
        if (rooms.isEmpty() || bar.isEmpty() || probs.isEmpty()) return empty()
        val room = rooms[rnd.int(rooms.size)]
        val nights = 1 + rnd.int(4)
        val floor = 2 + rnd.int(17)
        val num = 1 + rnd.int(30)
        val roomno = roomNo(floor, num)
        val deposit = DEPOSITS[rnd.int(DEPOSITS.size)]
        val nw = BookByPhone.nightsWords(nights)
        val rn = digitsWords(roomno)
        val nightOptions = (1..5).map { opt("$it", BookByPhone.nightsWords(it)) }
        val roomOptions = rooms.map { opt(it.id, it) }
        fun roomnoField(by: String) = field("roomno", by, "digits", roomno)
        val fields = ArrayList<ErrandField>()
        val card = ArrayList<ErrandLine>()
        val console = ArrayList<ErrandSection>()

        if (mode == "checkin" || mode == "requests") {
            val spell = mode == "requests"
            val easy = BookByPhone.SURNAMES.filter { it.easy }.map { it.hanzi }
            val me: BookingSurname
            val used = ArrayList<String>()
            if (spell) {
                val i = rnd.int(LOOKALIKES.size)
                me = surnameOf(LOOKALIKES[i])
                used += me.hanzi
                used += LOOKALIKES[i xor 1]
            } else {
                me = surnameOf(easy[rnd.int(easy.size)])
                used += me.hanzi
            }
            val others = ArrayList<String>()
            if (spell) others += used[1]
            while (others.size < 3) {
                val left = easy.filter { it !in used }
                if (left.isEmpty()) break
                val h = left[rnd.int(left.size)]
                used += h
                others += h
            }
            val guests = ArrayList<ErrandLine>()
            for (h in others) {
                val r = rooms[rnd.int(rooms.size)]
                val n = BookByPhone.nightsWords(1 + rnd.int(4))
                val s = surnameOf(h)
                guests += line("🧾", "", "${s.hanzi}　${r.hanzi}　${n.hanzi}", "${s.pinyin} · ${r.pinyin} · ${n.pinyin}", "${s.english} (${s.hanzi}) · ${r.english} · ${n.english}")
            }
            val at = rnd.int(guests.size + 1)
            guests.add(at, line("🧾", "surname", "${me.hanzi}　${room.hanzi}　${nw.hanzi}", "${me.pinyin} · ${room.pinyin} · ${nw.pinyin}", "${me.english} (${me.hanzi}) · ${room.english} · ${nw.english}"))
            val breakfast = BREAKFAST_TIMES[rnd.int(BREAKFAST_TIMES.size)]
            val bw = BookByPhone.timeWords(breakfast)
            val dw = yuanWords(deposit)

            fields += field("surname", "b", "surname", me.hanzi)
            fields += field("room", "b", "choice", room.id, listOf(room.id), roomOptions)
            fields += field("nights", "b", "choice", "$nights", listOf("$nights"), nightOptions)
            card += if (spell) line("👤", "surname", "我姓${me.hanzi}，${me.spell.hanzi}。", "Wǒ xìng ${me.pinyin}, ${me.spell.pinyin}.", "The booking is under ${me.english} (${me.hanzi}) — ${me.spell.english}.")
            else line("👤", "surname", "我姓${me.hanzi}，我订了房间。", "Wǒ xìng ${me.pinyin}, wǒ dìng le fángjiān.", "The booking is under ${me.english} (${me.hanzi}).")
            card += line("🛏", "room", "我订的是${room.hanzi}。", "Wǒ dìng de shì ${room.pinyin}.", "You booked ${room.english}.")
            card += line("🌙", "nights", "我住${nw.hanzi}。", "Wǒ zhù ${nw.pinyin}.", "You’re staying ${nw.english}.")
            card += line("🛂", "", "这是我的护照。", "Zhè shì wǒ de hùzhào.", "When they ask for ID, hand over your passport.")

            val give = arrayListOf(
                line("🔑", "roomno", "房间：$roomno", "fángjiān: ${rn.pinyin}", "Room $roomno"),
                line("💰", if (spell) "" else "deposit", "押金：${dw.hanzi}，退房的时候退", "yājīn: ${dw.pinyin}, tuìfáng de shíhou tuì", "Deposit: ${dw.english}, back at check-out"),
                line("🍳", if (spell) "" else "breakfast", "早餐：${bw.hanzi}到十点，在二楼餐厅", "zǎocān: ${bw.pinyin} dào shí diǎn, zài èr lóu cāntīng", "Breakfast: ${bw.english} to 10 am, restaurant on the 2nd floor"),
                line("🕛", "", "退房：中午十二点以前", "tuìfáng: zhōngwǔ shí'èr diǎn yǐqián", "Check-out: before 12 noon"),
            )
            if (!spell) {
                fields += roomnoField("a")
                fields += field("deposit", "a", "digits", "$deposit")
                fields += field("breakfast", "a", "choice", breakfast, listOf(breakfast), BREAKFAST_TIMES.map { opt(it, BookByPhone.timeWords(it)) })
                card += line("🔑", "roomno", "我的房间号是多少？", "Wǒ de fángjiān hào shì duōshao?", "Find out your room number.")
                card += line("💰", "deposit", "押金是多少？", "Yājīn shì duōshao?", "Find out how much the deposit is.")
                card += line("🍳", "breakfast", "早餐几点开始？", "Zǎocān jǐ diǎn kāishǐ?", "Find out what time breakfast starts.")
            } else {
                val pool = reqs.filter { it.id != "late" }.toMutableList()
                val k = Math.min(pool.size, 1 + rnd.int(2))
                val chosen = ArrayList<String>()
                repeat(k) { chosen += pool.removeAt(rnd.int(pool.size)).id }
                val policy = rnd.int(4)
                val outTime = if (policy == 0) "13:00" else if (policy == 3) "12:00" else "14:00"
                val fee = if (policy == 1) "pay" else "free"
                val want = reqs.map { it.id }.filter { it == "late" || it in chosen }.joinToString(",")
                fields += field("requests", "b", "multi", want, listOf(want), reqs.map { opt(it.id, it) })
                fields += roomnoField("a")
                fields += field("checkout", "a", "choice", outTime, listOf(outTime), CHECKOUT_TIMES.map { opt(it, BookByPhone.timeWords(it)) })
                fields += field("latefee", "a", "choice", fee, listOf(fee), listOf(opt("free", w("不加钱", "bù jiā qián", "free")), opt("pay", w("要加钱", "yào jiā qián", "extra charge"))))
                for (id in reqs.map { it.id }.filter { it in chosen }) {
                    val r = reqs.first { it.id == id }
                    val say = r.say ?: r.word
                    card += line("🙏", "requests", "我想要${say.hanzi}。", "Wǒ xiǎng yào ${say.pinyin}.", "Ask for ${say.english}.")
                }
                card += line("⏰", "requests", "最后一天我想下午两点退房，可以吗？", "Zuìhòu yì tiān wǒ xiǎng xiàwǔ liǎng diǎn tuìfáng, kěyǐ ma?", "Ask to check out late — at 2 pm on your last day.")
                card += line("🔑", "roomno", "我的房间号是多少？", "Wǒ de fángjiān hào shì duōshao?", "Find out your room number.")
                card += line("🕑", "checkout", "我几点退房？要加钱吗？", "Wǒ jǐ diǎn tuìfáng? Yào jiā qián ma?", "Find out what time you can check out, and whether it costs extra.")
                give += listOf(
                    line("⏰", "latefee", "延迟退房：最晚下午一点，不加钱", "yánchí tuìfáng: zuì wǎn xiàwǔ yī diǎn, bù jiā qián", "Late check-out: 1 pm at the latest, free"),
                    line("⏰", "latefee", "延迟退房：下午两点可以，加收一百块", "yánchí tuìfáng: xiàwǔ liǎng diǎn kěyǐ, jiā shōu yìbǎi kuài", "Late check-out: 2 pm is fine, ¥100 extra"),
                    line("⏰", "latefee", "延迟退房：下午两点可以，不加钱", "yánchí tuìfáng: xiàwǔ liǎng diǎn kěyǐ, bù jiā qián", "Late check-out: 2 pm is fine, free"),
                    line("⏰", "latefee", "那天客满，不能延迟退房", "nà tiān kè mǎn, bù néng yánchí tuìfáng", "Fully booked that day — no late check-out"),
                )[policy]
                give += line("📝", "requests", "客人的要求都可以安排", "kèrén de yāoqiú dōu kěyǐ ānpái", "Every room request can be arranged")
            }
            console += ErrandSection(w("今天到店的客人", "jīntiān dào diàn de kèrén", "Arriving today"), guests)
            console += ErrandSection(w("给这位客人", "gěi zhè wèi kèrén", "For this guest"), give)
            return ErrandDeal(fields, card, console, null, null)
        }

        if (mode == "problem") {
            val p = probs[rnd.int(probs.size)]
            val fix = if (rnd.int(2) == 0) "fix" else "move"
            val wait = WAIT_MINUTES[rnd.int(WAIT_MINUTES.size)]
            var num2 = 1 + rnd.int(30)
            if (num2 == num) num2 = (num % 30) + 1
            val newno = roomNo(floor, num2)
            val say = p.say ?: p.word
            fields += roomnoField("b")
            fields += field("problem", "b", "choice", p.id, listOf(p.id), probs.map { opt(it.id, it) })
            fields += field("fix", "a", "choice", fix, listOf(fix), listOf(opt("fix", w("派人来修", "pài rén lái xiū", "someone comes to fix it")), opt("move", w("换房间", "huàn fángjiān", "move to another room"))))
            fields += if (fix == "fix") field("wait", "a", "digits", "$wait") else field("newroom", "a", "digits", newno)
            card += line("🛏", "roomno", "我是${roomno}房间的客人。", "Wǒ shì ${rn.pinyin} fángjiān de kèrén.", "You’re in room $roomno.")
            card += line("⚠️", "problem", "${say.hanzi}。", "${say.pinyin.take(1).uppercase()}${say.pinyin.drop(1)}.", "${say.english}.")
            card += line("📞", "", "能不能帮我看一下？", "Néng bu néng bāng wǒ kàn yíxià?", "Call reception and get it sorted.")
            card += line("🛠", "fix", "你们怎么处理？", "Nǐmen zěnme chǔlǐ?", "Find out what they’ll do about it.")
            card += if (fix == "fix") line("⏱", "wait", "要等多久？", "Yào děng duōjiǔ?", "Find out how soon someone comes — or your new room number.")
            else line("🔑", "newroom", "新的房间号是多少？", "Xīn de fángjiān hào shì duōshao?", "Find out how soon someone comes — or your new room number.")
            val ww = minutesWords(wait)
            val nn = digitsWords(newno)
            console += ErrandSection(w("客人来电", "kèrén láidiàn", "A guest is calling"), listOf(
                line("📞", "roomno", "问一下房间号和什么问题", "wèn yíxià fángjiān hào hé shénme wèntí", "Ask for the room number and what’s wrong"),
            ))
            console += ErrandSection(w("怎么办", "zěnme bàn", "What you can do"), listOf(
                line("🙇", "", "先说“不好意思”", "xiān shuō “bù hǎoyìsi”", "Say sorry first"),
                if (fix == "fix") line("🛠", "wait", "派师傅上去修，${ww.hanzi}到", "pài shīfu shàngqù xiū, ${ww.pinyin} dào", "Send someone up to fix it — there in ${ww.english}")
                else line("🔑", "newroom", "今天修不好，给客人换一间：$newno", "jīntiān xiū bu hǎo, gěi kèrén huàn yì jiān: ${nn.pinyin}", "It can’t be fixed today — move the guest to room $newno"),
            ))
            return ErrandDeal(fields, card, console, null, null)
        }

        // ---- check-out (and the wrong bill)
        val price = room.price ?: 0
        val pool = bar.toMutableList()
        val k = Math.min(pool.size, 1 + rnd.int(if (mode == "bill") 2 else 3))
        val had = ArrayList<ErrandOption>()
        repeat(k) { had += pool.removeAt(rnd.int(pool.size)) }
        val hadIds = bar.map { it.id }.filter { id -> had.any { it.id == id } }
        val hadInOrder = hadIds.map { id -> bar.first { it.id == id } }
        val hadWords = listWords(hadInOrder.map { it.say ?: it.word })
        fun nightLine(i: Int): ErrandBillLine {
            val ord = Numbers.reading(i)
            return ErrandBillLine("night$i", w("第${ord.hanzi}晚房费", "dì ${ord.pinyin} wǎn fángfèi", "Night $i"), price)
        }
        val dw = yuanWords(deposit)
        card += line("🧳", "roomno", "你好，我要退房，房间号是$roomno。", "Nǐ hǎo, wǒ yào tuìfáng, fángjiān hào shì ${rn.pinyin}.", "Check out of room $roomno.")

        if (mode == "checkout") {
            val inv = rnd.int(3)
            val invoice = listOf("none", "personal", "company")[inv]
            val lines = (1..nights).map(::nightLine)
            val bill = ErrandBill(lines, "minibar", "")
            val total = price * nights + hadInOrder.sumOf { it.price ?: 0 }
            fields += roomnoField("b")
            fields += field("minibar", "b", "multi", hadIds.joinToString(","), listOf(hadIds.joinToString(",")), bar.map { opt(it.id, it).copy(price = it.price ?: 0) })
            fields += field("invoice", "b", "choice", invoice, listOf(invoice), listOf(opt("none", w("不要发票", "bú yào fāpiào", "no invoice")), opt("personal", w("个人", "gèrén", "personal")), opt("company", w("公司", "gōngsī", "for a company"))))
            fields += field("total", "a", "digits", "$total")
            card += line("🥤", "minibar", "迷你吧我用了${hadWords.hanzi}。", "Mínǐbā wǒ yòng le ${hadWords.pinyin}.", "From the minibar you had ${hadWords.english}.")
            card += listOf(
                line("🧾", "invoice", "我不要发票。", "Wǒ bú yào fāpiào.", "You don’t need an invoice."),
                line("🧾", "invoice", "我要开发票，个人的。", "Wǒ yào kāi fāpiào, gèrén de.", "Ask for an invoice (a fapiao) in your own name."),
                line("🧾", "invoice", "我要开发票，公司的。", "Wǒ yào kāi fāpiào, gōngsī de.", "Ask for an invoice (a fapiao) for your company."),
            )[inv]
            card += line("💴", "total", "一共多少钱？", "Yígòng duōshao qián?", "Find out how much you pay in total.")
            console += ErrandSection(w("账单", "zhàngdān", "The bill"), listOf(
                line("🛏", "", "${room.hanzi}，${price}块一晚，住了${nw.hanzi}", "${room.pinyin}, ${yuanWords(price).pinyin} yì wǎn, zhù le ${nw.pinyin}", "${room.english}, ¥$price a night, ${nw.english}"),
                line("🥤", "minibar", "迷你吧：还没查房，问一下客人用了什么", "mínǐbā: hái méi cháfáng, wèn yíxià kèrén yòng le shénme", "Minibar: not checked yet — ask the guest what they had"),
                line("💰", "", "押金${dw.hanzi}：退回原来的卡", "yājīn ${dw.pinyin}: tuì huí yuánlái de kǎ", "Deposit ${dw.english}: back to their card"),
            ))
            console += ErrandSection(w("迷你吧价格", "mínǐbā jiàgé", "Minibar prices"), bar.map {
                val y = yuanWords(it.price ?: 0)
                line("🏷", "", "${it.hanzi} ${y.hanzi}", "${it.pinyin} ${y.pinyin}", "${it.english}: ${y.english}")
            })
            return ErrandDeal(fields, card, console, null, bill)
        }

        val error = rnd.int(3)
        val lines = ArrayList<ErrandBillLine>()
        for (i in 1..(nights + if (error == 0) 1 else 0)) lines += nightLine(i)
        for (h in hadInOrder) lines += ErrandBillLine("mb_${h.id}", w("迷你吧：${h.hanzi}", "mínǐbā: ${h.pinyin}", "Minibar: ${h.english}"), h.price ?: 0)
        var wrong = "night${nights + 1}"
        if (error == 1) {
            val extra = if (pool.isEmpty()) bar[0] else pool[rnd.int(pool.size)]
            lines += ErrandBillLine("mb_${extra.id}", w("迷你吧：${extra.hanzi}", "mínǐbā: ${extra.pinyin}", "Minibar: ${extra.english}"), extra.price ?: 0)
            wrong = "mb_${extra.id}"
        } else if (error == 2) {
            lines += ErrandBillLine("breakfast", w("早餐两份", "zǎocān liǎng fèn", "Breakfast ×2"), BREAKFAST_PRICE * 2)
            wrong = "breakfast"
        }
        val bill = ErrandBill(lines, "", "remove")
        val total = lines.filter { it.id != wrong }.sumOf { it.amount }
        fields += roomnoField("b")
        fields += field("remove", "b", "multi", wrong, listOf(wrong), lines.map { ErrandOption(it.id, it.item.hanzi, it.item.pinyin, it.item.english, price = it.amount) })
        fields += field("total", "a", "digits", "$total")
        card += line("🌙", "remove", "我住了${nw.hanzi}。", "Wǒ zhù le ${nw.pinyin}.", "You stayed ${nw.english}.")
        card += line("🥤", "remove", "迷你吧我只用了${hadWords.hanzi}。", "Mínǐbā wǒ zhǐ yòng le ${hadWords.pinyin}.", "From the minibar you only had ${hadWords.english}.")
        card += line("🍳", "remove", "我没在酒店吃早餐。", "Wǒ méi zài jiǔdiàn chī zǎocān.", "You didn’t have breakfast at the hotel.")
        card += line("❗", "remove", "能给我看一下账单吗？这个不对。", "Néng gěi wǒ kàn yíxià zhàngdān ma? Zhège bú duì.", "Ask them to go through the bill with you — if something is wrong, say so.")
        card += line("💴", "total", "改了以后一共多少钱？", "Gǎi le yǐhòu yígòng duōshao qián?", "Find out the right total.")
        console += ErrandSection(w("账单", "zhàngdān", "The bill"), listOf(
            line("🧾", "remove", "把账单念给客人听；客人说不对的，就从账单上去掉", "bǎ zhàngdān niàn gěi kèrén tīng; kèrén shuō bú duì de, jiù cóng zhàngdān shang qùdiào", "Read the bill to the guest; take off anything they say is wrong"),
            line("💰", "", "押金${dw.hanzi}：退回原来的卡", "yājīn ${dw.pinyin}: tuì huí yuánlái de kǎ", "Deposit ${dw.english}: back to their card"),
        ))
        return ErrandDeal(fields, card, console, null, bill)
    }

    // ------------------------------------------------------------------ the forms

    /** `errandField`. */
    fun field(deal: ErrandDeal, id: String): ErrandField? = deal.fields.firstOrNull { it.id == id }

    /** `errandSetValue`: the canonical value for [raw] ("" clears; null = not a value this field takes). */
    fun setValue(f: ErrandField, raw: String?): String? {
        if (raw == null) return null
        if (raw == "") return ""
        return when (f.type) {
            "choice" -> if (f.options.any { it.id == raw }) raw else null
            "multi" -> {
                val ids = raw.split(",")
                if (ids.any { id -> f.options.none { it.id == id } }) null
                else f.options.map { it.id }.filter { it in ids }.joinToString(",")
            }
            else -> jsSlice(raw, MAX_TEXT)
        }
    }

    /** JS `s.slice(0, n)`: n UTF-16 code units. */
    private fun jsSlice(s: String, n: Int) = if (s.length <= n) s else s.substring(0, n)

    /** `errandDigits`. */
    fun digits(v: String): String = v.filter { it in '0'..'9' }

    /** `errandPlate`: upper case, letters and digits only. */
    fun plate(v: String): String = v.uppercase().filter { it in 'A'..'Z' || it in '0'..'9' }

    /** `errandNorm`. */
    fun norm(f: ErrandField, v: String): String = when (f.type) {
        "digits" -> digits(v)
        "plate" -> plate(v)
        "surname" -> BookByPhone.normSurname(v)
        else -> v
    }

    /** `errandValueText`. */
    fun valueText(f: ErrandField, value: String): String {
        if (value == "") return "—"
        return when (f.type) {
            "choice" -> f.options.firstOrNull { it.id == value }?.hanzi ?: value
            "multi" -> value.split(",").joinToString("、") { id -> f.options.firstOrNull { it.id == id }?.hanzi ?: id }
            else -> norm(f, value).ifEmpty { "—" }
        }
    }

    /** `errandChecks`: both forms against the deal, field by field. */
    fun checks(deal: ErrandDeal, form: Map<String, String>?): List<ErrandFieldCheck> {
        val fm = form.orEmpty()
        return deal.fields.map { f ->
            val value = fm[f.id] ?: ""
            val n = norm(f, value)
            val verdict = if (n == "") MISSING else if (n in f.ok) RIGHT else WRONG
            ErrandFieldCheck(f.id, f.by, verdict, valueText(f, f.want), valueText(f, value))
        }
    }

    /** `errandDetail`. */
    fun detail(deal: ErrandDeal, checks: List<ErrandFieldCheck>): List<String> = checks.map { c ->
        val label = field(deal, c.field)?.label?.hanzi ?: c.field
        when (c.verdict) {
            RIGHT -> "$label ✓ ${c.got}"
            MISSING -> "$label ✗ not filled in — ${c.asked}"
            else -> "$label ✗ ${c.got} — should be ${c.asked}"
        }
    }

    /** `errandTotal`: the bill's total as the console's form has it (0 without a bill). */
    fun total(deal: ErrandDeal, form: Map<String, String>?): Int {
        val b = deal.bill ?: return 0
        val fm = form.orEmpty()
        val removed = if (b.remove.isNotEmpty()) (fm[b.remove] ?: "").split(",") else emptyList()
        var t = 0
        for (l in b.lines) if (l.id !in removed) t += l.amount
        if (b.add.isNotEmpty()) {
            val f = field(deal, b.add)
            val added = (fm[b.add] ?: "").split(",")
            for (o in f?.options.orEmpty()) if (o.id in added) t += o.price ?: 0
        }
        return t
    }

    data class Filled(val filled: Int, val total: Int)

    /** `errandFilled`: one side's fields with a value / that side's fields. */
    fun filled(deal: ErrandDeal, form: Map<String, String>?, by: String): Filled {
        val fs = deal.fields.filter { it.by == by }
        val fm = form.orEmpty()
        return Filled(fs.count { (fm[it.id] ?: "") != "" }, fs.size)
    }

    /** `errandTally`. */
    fun tally(results: List<ActivityRoundResult>): BookByPhone.Tally = BookByPhone.tally(results)

    /** `errandSummary`. */
    fun summary(spec: ActivitySpec, results: List<ActivityRoundResult>): ErrandSummary {
        val t = tally(results)
        val missed = ArrayList<String>()
        for (r in results) {
            if (r.skipped == true) continue
            for (l in r.detail.orEmpty()) {
                val i = l.indexOf(" ✗")
                if (i > 0 && l.substring(0, i) !in missed) missed += l.substring(0, i)
            }
        }
        return ErrandSummary(spec.venue ?: "", results.count { it.skipped != true && it.itemsTotal != null }, t.right, t.total, missed)
    }

    /** `stepErrand`: `errand_set` (a field of MY form, while playing) and `reveal` (Done). */
    fun step(s: ActivitySession, action: ActivityAction, actor: String): ActivitySession? {
        val spec = s.spec
        val d = s.data
        val form = d.form.orEmpty()
        return when (action) {
            is ActivityAction.ErrandSet -> {
                if (s.phase != ActivityPhases.PLAY || action.field.length > MAX_ID) return null
                val dl = deal(spec, s.sessionId, s.round, d.deal ?: 0)
                val f = field(dl, action.field) ?: return null
                if (s.roles.of(f.by) != actor) return null
                val v = setValue(f, action.value) ?: return null
                val has = f.id in form
                if (if (v == "") !has else has && form[f.id] == v) return null
                val next = LinkedHashMap<String, String>()
                for ((k, x) in form) if (k != f.id) next[k] = x
                if (v != "") next[f.id] = v
                s.copy(data = d.copy(form = next))
            }
            ActivityAction.Reveal -> {
                if (s.phase != ActivityPhases.PLAY) return null
                val dl = deal(spec, s.sessionId, s.round, d.deal ?: 0)
                val cs = checks(dl, form)
                val right = cs.count { it.verdict == RIGHT }
                val result = ActivityRoundResult(
                    round = s.round, correct = right == cs.size, answer = "$right/${cs.size}", detail = detail(dl, cs),
                    by = actor, itemsRight = right, itemsTotal = cs.size,
                )
                s.copy(
                    phase = ActivityPhases.REVEAL,
                    data = d.copy(wrong = cs.filter { it.verdict != RIGHT }.map { it.field }),
                    results = (s.results.filter { it.round != s.round } + result).sortedBy { it.round },
                )
            }
            else -> null
        }
    }

    // ------------------------------------------------------------------ validation

    /** `validateErrandSpec`: problems with an errand spec (empty = fine). */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        val venue = spec.venue ?: ""
        val modes = MODES[venue]
        if (modes == null) p += "unknown venue ${spec.venue}"
        if (spec.business?.hanzi.isNullOrEmpty()) p += "needs a business name"
        if (spec.cardTitle?.english.isNullOrEmpty() || spec.consoleTitle?.hanzi.isNullOrEmpty()) p += "needs a card title and a console title"
        if (spec.badges?.a.isNullOrEmpty() || spec.badges?.b.isNullOrEmpty()) p += "needs both role badges"
        val tasks = spec.tasks.orEmpty()
        if (tasks.isEmpty()) p += "needs tasks"
        tasks.forEachIndexed { i, t ->
            if (t.title.isEmpty() || t.titleZh.isEmpty()) p += "task ${i + 1}: needs a title"
            if (modes != null && t.mode !in modes) p += "task ${i + 1}: unknown mode ${t.mode}"
        }
        if (spec.staffPhrases.orEmpty().isEmpty() || spec.callerPhrases.orEmpty().isEmpty()) p += "needs phrases for both sides"
        fun ids(xs: List<String>?, what: String, min: Int) {
            val list = xs.orEmpty()
            if (list.size < min) p += "needs at least $min $what"
            if (list.toSet().size != list.size || list.any { it.isEmpty() || it.contains(',') }) p += "$what: ids empty, with a comma or repeated"
        }
        if (venue == "didi") {
            ids(spec.pickups?.map { it.id }, "pick-up places", 1)
            for (pl in spec.pickups.orEmpty()) {
                ids(pl.spots.map { it.id }, "spots of ${pl.id}", 3)
                if (pl.spots.count { it.stop } < 2) p += "${pl.id}: needs two spots a car may stop at"
                if (pl.spots.none { !it.stop }) p += "${pl.id}: needs a spot a car may not stop at"
                for (s in pl.spots) {
                    if (!(s.x in 0..100 && s.y in 0..100)) p += "${pl.id}.${s.id}: off the map"
                    if (!s.stop && s.why?.hanzi.isNullOrEmpty()) p += "${pl.id}.${s.id}: says why a car can’t stop"
                }
            }
            ids(spec.destinations?.map { it.id }, "destinations", 2)
            ids(spec.colours?.map { it.id }, "colours", 2)
            ids(spec.cars?.map { it.id }, "cars", 1)
            ids(spec.provinces?.map { it.id }, "provinces", 1)
        }
        if (venue == "hotel") {
            ids(spec.roomTypes?.map { it.id }, "room types", 2)
            ids(spec.requests?.map { it.id }, "requests", 3)
            ids(spec.minibar?.map { it.id }, "minibar items", 4)
            ids(spec.problems?.map { it.id }, "problems", 2)
            if (spec.requests.orEmpty().none { it.id == "late" }) p += "requests: needs late (late check-out)"
            for (r in spec.roomTypes.orEmpty()) if (!((r.price ?: 0) > 0)) p += "room ${r.id}: needs a price"
            for (m in spec.minibar.orEmpty()) if (!((m.price ?: 0) > 0)) p += "minibar ${m.id}: needs a price"
        }
        return p
    }
}
