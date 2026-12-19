package dev.jeromeswannack.chineselearning.lab.core.calls

import dev.jeromeswannack.chineselearning.lab.core.LessonAnswers
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.KeepGeneratedSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonTransformingSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.put

/*
 * Port of shared/call-activities (types.ts + engine.ts + catalogue.ts): in-call activities — small
 * two-person exercises played together inside a video call. The call room (CallRoom Durable Object)
 * owns the session: clients send actions, the room runs `reduceActivity` and broadcasts the whole
 * session after every change. The Lab app renders the latest session; this port exists so the views
 * share the web's helpers (scoreOf, rolesOf, blanksFor, builtText…) and so the Kotlin is provably
 * the same machine (parity/fixtures/call-activities.ts → CallActivitiesParityTest).
 *
 * JSON field names are the TS ones. Kind-specific fields are nullable (a spec is one flat class),
 * so a session from a newer room with a kind this build doesn't know still parses.
 */

/** `ActivityKind`. */
object ActivityKinds {
    const val DESCRIBE = "describe"
    const val INFO_GAP = "info_gap"
    const val ROLEPLAY = "roleplay"
    const val BUILD = "build"
    const val QUIZ = "quiz"
    const val DICTATION = "dictation"
    /** Review together: built per call by the room, never in the catalogue (so not in [ALL]). */
    const val REVIEW = "review"
    /** Arrange the room (摆一摆): the guide says where things go, the arranger drags them there (ArrangeRoom.kt). */
    const val ARRANGE = "arrange"
    /**
     * 🧭 Directions (city walk): WEB ONLY by design (a three.js 3D city — mouse + keyboard on a computer,
     * on-screen joystick on a phone's browser). The Lab app shows the tile with "This game runs in a web
     * browser" — never tries to play it.
     */
    const val DIRECTIONS = "directions"
    /** 📞 Book by phone (打电话预订): the caller has a task card, the staff the booking console (BookByPhone.kt). */
    const val BOOKING = "booking"
    /** 🔢 Numbers (听数字): the reader reads numbers out, the typer types them, against the clock (Numbers.kt). */
    const val NUMBERS = "numbers"
    /** 🚕 / 🏨 Errands (打滴滴 · 酒店): the student's task card in English, the tutor's console in Chinese (Errands.kt). */
    const val ERRAND = "errand"
    /** 💰 Haggling at a market (讨价还价): an English card vs a Chinese console, one live price board (Haggle.kt). */
    const val HAGGLE = "haggle"
    /** 🧾 Fighting to pay the bill (抢着买单): strategies in English, the friend ticks what was said in Chinese (PayBill.kt). */
    const val BILL = "bill"
    /** 🎬 Scenario games (生活场景 · 旅游场景): a secret card each, both forms checked — every round is data (Scenarios.kt). */
    const val SCENARIO = "scenario"
    /** 👉 Show me (指一指): the caller reads things to find / do, the doer only listens and does them (ShowMe.kt). */
    const val SHOWME = "showme"
    /** ❓ Twenty questions (猜猜我是谁): yes / no questions in Chinese to guess the answerer's secret (Twenty.kt). */
    const val TWENTY = "twenty"
    /** 🛒 Shopkeeper (卖东西): real things priced in Chinese on a shared board, a list and a budget to shop with (Shop.kt). */
    const val SHOP = "shop"
    /** ✏️ Draw what I say (我说你画): one describes a picture in Chinese, the other draws it on the phone (Draw.kt). */
    const val DRAW = "draw"
    /** 📍 Let's meet (约个时间见面): a plan card vs the friend's diary + places, the friend writes the plan (LetsMeet.kt). */
    const val MEET = "meet"
    /**
     * 🀄 Mahjong (docs/MAHJONG.md "In a call"): the session carries only the public side ([ActivityRoundData.mahjong]);
     * the room holds the game and sends each person their own `mahjong` view (CallProtocol). Not in [ALL] (built by the room).
     */
    const val MAHJONG = "mahjong"
    /** 🗺️ China map (中国地图): the solo geography game together — the tutor highlights places and picks clues (GeographyCall.kt). */
    const val GEOGRAPHY = "geography"
    /** Kinds this app shows but never plays (they need the web app). */
    val WEB_ONLY = setOf(DIRECTIONS)
    /** `ACTIVITY_KINDS` (the kinds the catalogue has samples of). */
    val ALL = listOf(DESCRIBE, INFO_GAP, ROLEPLAY, BUILD, QUIZ, DICTATION, ARRANGE, BOOKING, NUMBERS, ERRAND, HAGGLE, BILL, SCENARIO, SHOWME, TWENTY, SHOP, DRAW, MEET, GEOGRAPHY)
}

/** `ActivityPhase`. */
object ActivityPhases {
    const val READY = "ready"
    const val PLAY = "play"
    const val REVEAL = "reveal"
    const val DONE = "done"
}

/** `ActivityWord`. */
@Serializable
data class ActivityWord(val hanzi: String = "", val pinyin: String = "", val english: String = "")

/** `{ a, b }` — role names, speakers, roles (user ids). [role] is "a" or "b". */
@Serializable
data class RolePair(val a: String = "", val b: String = "") {
    fun of(role: String): String = if (role == "a") a else b
}

/**
 * An item of a describe (word + emoji + hints), build (tiles), dictation (word) or review spec
 * (`ReviewItem`: a recording / flagged card / needs-work mark to go through together — the review
 * fields are null on every other kind).
 */
@Serializable
data class ActivityItem(
    val emoji: String? = null,
    val hanzi: String? = null,
    val tiles: List<String>? = null,
    val pinyin: String = "",
    val english: String = "",
    val hints: List<String>? = null,
    // ---- review (`ReviewItem`)
    /** Stable id: the review event id (recordings, needs-work) or the flag id. */
    val id: String? = null,
    /** `ReviewSource`: recording | flag | needs_work. */
    val source: String? = null,
    @SerialName("event_id") val eventId: String? = null,
    @SerialName("flag_id") val flagId: String? = null,
    @SerialName("note_id") val noteId: String? = null,
    /** R2 key of the student's take / of the card's reference clip (played on both devices). */
    @SerialName("recording_key") val recordingKey: String? = null,
    @SerialName("reference_key") val referenceKey: String? = null,
    /** Why it's here ("Heard: 音响", "Sounded off: 银 (tone)", "Flagged: …"). */
    val labels: List<String>? = null,
    val transcript: String? = null,
    /** Characters that sounded off: char + tone | sound | missing | extra. */
    val weak: List<ReviewWeak>? = null,
    @SerialName("flag_message") val flagMessage: String? = null,
    /** The tutor's mark when the list was made. */
    val mark: ReviewMark? = null,
    @SerialName("recorded_at") val recordedAt: String? = null,
)

/** `ReviewItem.weak[]`: a character that sounded off and how. */
@Serializable
data class ReviewWeak(val char: String = "", val kind: String = "")

/** A review mark: `listened` | `needs_work` + the tutor's comment. */
@Serializable
data class ReviewMark(val status: String = "", val comment: String? = null)

@Serializable
data class InfoGapCell(val value: String = "", val owner: String = "a")

@Serializable
data class InfoGapRow(val label: String = "", val cells: List<InfoGapCell> = emptyList())

@Serializable
data class RoleplayLine(val speaker: String = "a", val hanzi: String = "", val pinyin: String = "", val english: String = "")

@Serializable
data class QuizQuestion(
    val prompt: String = "",
    val audio: String? = null,
    val options: List<String> = emptyList(),
    val answer: Int = 0,
    val explanation: String? = null,
)

/**
 * `ActivitySpec` (every kind in one class; [kind] says which fields are used). A scenario's `rounds` and `phrases`
 * have other shapes than arrange's / info_gap's: [ActivitySpecSerializer] reads and writes them as
 * [scenarioRounds] / [scenarioPhrases] (the JSON keeps the TS names).
 */
@OptIn(ExperimentalSerializationApi::class)
@KeepGeneratedSerializer
@Serializable(with = ActivitySpecSerializer::class)
data class ActivitySpec(
    val id: String = "",
    val kind: String = "",
    val title: String = "",
    @SerialName("title_zh") val titleZh: String? = null,
    val level: String = "",
    val topic: String = "",
    val summary: String = "",
    @SerialName("role_names") val roleNames: RolePair = RolePair(),
    @SerialName("tutor_role") val tutorRole: String = "a",
    /** describe / build / dictation. */
    val items: List<ActivityItem>? = null,
    /** info_gap. */
    val prompt: String? = null,
    val phrases: List<ActivityWord>? = null,
    val columns: List<String>? = null,
    val rows: List<InfoGapRow>? = null,
    val choices: List<ActivityWord>? = null,
    /** roleplay. */
    val setting: String? = null,
    val speakers: RolePair? = null,
    val lines: List<RoleplayLine>? = null,
    /** quiz. */
    val questions: List<QuizQuestion>? = null,
    /** describe: extra wrong options from the same category (never a round's answer). */
    val distractors: List<ActivityWord>? = null,
    /** describe: reading + meaning of the hint words ("words you needed" → + Add as card). */
    val glossary: List<ActivityWord>? = null,
    // ---- arrange (`ArrangeSpec`)
    val scene: String? = null,
    /** `top` | `front`. */
    val view: String? = null,
    val room: ArrangeRoomSize? = null,
    val tolerance: Int? = null,
    val fixtures: List<ArrangeFixture>? = null,
    val pieces: List<ArrangePiece>? = null,
    val rounds: List<ArrangeRound>? = null,
    /** "Words for this game". */
    val words: List<ActivityWord>? = null,
    // ---- booking (`BookingSpec`)
    /** restaurant | hotel. */
    val venue: String? = null,
    /** The (fictional) place being called. */
    val business: ActivityWord? = null,
    /** How many days the console's calendar shows. */
    val window: Int? = null,
    val fields: List<BookingField>? = null,
    val calls: List<BookingCall>? = null,
    @SerialName("staff_phrases") val staffPhrases: List<ActivityWord>? = null,
    @SerialName("caller_phrases") val callerPhrases: List<ActivityWord>? = null,
    // ---- numbers (`NumbersSpec`)
    /** Default round length (s). */
    val seconds: Int? = null,
    /** How many rounds Play again allows. */
    @SerialName("max_rounds") val maxRounds: Int? = null,
    // ---- errand (`ErrandSpec`; venue / business / staff_phrases / caller_phrases above)
    /** The student's card title (English first). */
    @SerialName("card_title") val cardTitle: ActivityWord? = null,
    /** The console's title (Chinese first). */
    @SerialName("console_title") val consoleTitle: ActivityWord? = null,
    /** The role badges. */
    val badges: RolePair? = null,
    val tasks: List<ErrandTask>? = null,
    val pickups: List<ErrandPlace>? = null,
    val destinations: List<ErrandOption>? = null,
    val colours: List<ErrandOption>? = null,
    val cars: List<ErrandOption>? = null,
    val provinces: List<ErrandOption>? = null,
    @SerialName("room_types") val roomTypes: List<ErrandOption>? = null,
    val requests: List<ErrandOption>? = null,
    val minibar: List<ErrandOption>? = null,
    val problems: List<ErrandOption>? = null,
    // ---- haggle (`HaggleSpec`)
    val market: ActivityWord? = null,
    val goods: List<HaggleGood>? = null,
    val tactics: List<HaggleTactic>? = null,
    @SerialName("buyer_phrases") val buyerPhrases: List<ActivityWord>? = null,
    @SerialName("vendor_phrases") val vendorPhrases: List<ActivityWord>? = null,
    // ---- bill (`BillSpec`)
    val strategies: List<BillStrategy>? = null,
    val situations: List<BillSituation>? = null,
    @SerialName("guest_phrases") val guestPhrases: List<ActivityWord>? = null,
    @SerialName("host_phrases") val hostPhrases: List<ActivityWord>? = null,
    // ---- every kind (optional): the picker's sub-menu (`GameCategory`)
    val category: String? = null,
    // ---- scenario (`ScenarioSpec`; category above)
    /** One emoji for the picker. */
    val emoji: String? = null,
    /** 1–14, only for category travel. */
    @SerialName("travel_step") val travelStep: Int? = null,
    /** The roles as words (a = the student, b = the tutor). */
    val roles: ScenarioPair? = null,
    /** The situation as each side sees it. */
    val setup: ScenarioPair? = null,
    /** JSON `phrases` of a scenario (see [ActivitySpecSerializer]). */
    @SerialName("scenario_phrases") val scenarioPhrases: ScenarioPhrases? = null,
    /** JSON `rounds` of a scenario (see [ActivitySpecSerializer]). */
    @SerialName("scenario_rounds") val scenarioRounds: List<ScenarioRound>? = null,
    // ---- 👉 showme (`ShowMeSpec`; emoji / category / seconds / caller_phrases above)
    val levels: List<ShowMeLevel>? = null,
    // ---- ❓ twenty (`TwentySpec`; emoji / category above)
    val secrets: List<TwentySecret>? = null,
    /** The guesser's question helper. */
    val patterns: List<ActivityWord>? = null,
    @SerialName("max_questions") val maxQuestions: Int? = null,
    // ---- 🛒 shop (`ShopSpec`; emoji / category / buyer_phrases / vendor_phrases above)
    val lists: List<ShopList>? = null,
    // ---- ✏️ draw (`DrawSpec`; emoji / category above)
    val scenes: List<DrawScene>? = null,
    @SerialName("describer_phrases") val describerPhrases: List<ActivityWord>? = null,
    // ---- 📍 meet (`MeetSpec`; emoji / category above). Its `levels` / `places` have other shapes than show me's /
    // directions': [ActivitySpecSerializer] reads and writes them as [meetLevels] / [meetPlaces].
    val plans: List<MeetPlan>? = null,
    @SerialName("meet_places") val meetPlaces: List<MeetPlace>? = null,
    val things: List<MeetThing>? = null,
    val busy: List<ActivityWord>? = null,
    @SerialName("meet_levels") val meetLevels: List<MeetLevel>? = null,
    @SerialName("inviter_phrases") val inviterPhrases: List<ActivityWord>? = null,
    @SerialName("friend_phrases") val friendPhrases: List<ActivityWord>? = null,
) {
    /** 📍 meet: the places the friend knows. */
    val places: List<MeetPlace>? get() = meetPlaces
    val itemList: List<ActivityItem> get() = items.orEmpty()
    val lineList: List<RoleplayLine> get() = lines.orEmpty()
    val questionList: List<QuizQuestion> get() = questions.orEmpty()
    val rowList: List<InfoGapRow> get() = rows.orEmpty()
}

/**
 * A scenario's `rounds` / `phrases` ↔ [ActivitySpec.scenarioRounds] / [ActivitySpec.scenarioPhrases]; a 📍 meet spec's
 * `levels` / `places` ↔ [ActivitySpec.meetLevels] / [ActivitySpec.meetPlaces] (other kinds untouched).
 */
@OptIn(ExperimentalSerializationApi::class)
object ActivitySpecSerializer : JsonTransformingSerializer<ActivitySpec>(ActivitySpec.generatedSerializer()) {
    private fun kindOf(o: JsonObject) = (o["kind"] as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun rename(o: JsonObject, from: Map<String, String>): JsonObject = JsonObject(o.entries.associate { (k, v) -> (from[k] ?: k) to v })

    override fun transformDeserialize(element: JsonElement): JsonElement {
        val o = element as? JsonObject ?: return element
        return when (kindOf(o)) {
            // Never let a scenario's rounds / phrases reach the arrange / info_gap fields (other shapes).
            ActivityKinds.SCENARIO -> rename(o, mapOf("rounds" to "scenario_rounds", "phrases" to "scenario_phrases", "scenario_rounds" to "x_scenario_rounds", "scenario_phrases" to "x_scenario_phrases"))
            // …nor a meet spec's levels / places the show me / directions ones.
            ActivityKinds.MEET -> rename(o, mapOf("levels" to "meet_levels", "places" to "meet_places", "meet_levels" to "x_meet_levels", "meet_places" to "x_meet_places"))
            // Any other kind never fills the meet fields.
            else -> rename(o, mapOf("meet_levels" to "x_meet_levels", "meet_places" to "x_meet_places"))
        }
    }

    override fun transformSerialize(element: JsonElement): JsonElement {
        val o = element as? JsonObject ?: return element
        return when (kindOf(o)) {
            ActivityKinds.SCENARIO -> rename(o, mapOf("scenario_rounds" to "rounds", "scenario_phrases" to "phrases"))
            ActivityKinds.MEET -> rename(o, mapOf("meet_levels" to "levels", "meet_places" to "places"))
            else -> element
        }
    }
}

/** `ActivityRoundResult`. [correct] null = not scored. */
@Serializable
data class ActivityRoundResult(
    val round: Int = 0,
    val correct: Boolean? = null,
    val answer: String? = null,
    val detail: List<String>? = null,
    val skipped: Boolean? = null,
    /** Who gave the answer (user id): the guesser who picked, the writer, the speaker. */
    val by: String? = null,
    /** arrange: pieces in the right place / pieces in the round. */
    @SerialName("items_right") val itemsRight: Int? = null,
    @SerialName("items_total") val itemsTotal: Int? = null,
    /** scenario: the id of the round this round dealt. */
    val variant: String? = null,
)

/** `ActivityRoundData`: the current round's working state (only the fields the kind uses). */
@Serializable
data class ActivityRoundData(
    /** 🀄 Mahjong: the lobby (seats + rules), the running scores, one line per finished hand — never a tile of a hand. */
    val mahjong: dev.jeromeswannack.chineselearning.lab.core.mahjong.MahjongPublic? = null,
    val options: List<String>? = null,
    val pick: String? = null,
    /** describe / quiz: who picked (user id) — the reveal names this person, never "the guesser" by role. */
    @SerialName("pick_by") val pickBy: String? = null,
    val pool: List<Int>? = null,
    val placed: List<Int>? = null,
    val said: List<String>? = null,
    val draft: String? = null,
    val submitted: Boolean? = null,
    val mark: Boolean? = null,
    val play: Int? = null,
    val answers: Map<String, String>? = null,
    /** review: which clip the last `play` bump is for (`recording` | `reference`). */
    val clip: String? = null,
    /** arrange: the arranger's board, piece id → where it is (not in it = still in the tray). */
    val board: Map<String, ArrangePos>? = null,
    /** arrange: after Check, the pieces not in the right place; booking: after Confirm, the fields not right. */
    val wrong: List<String>? = null,
    /** booking: the staff's form so far, field id → value. */
    val form: Map<String, String>? = null,
    /** booking / numbers: which deal of details / numbers this round plays. */
    val deal: Int? = null,
    /** numbers: the level, the round length (s), when the round ends (room time, ms). */
    val level: String? = null,
    val secs: Int? = null,
    @SerialName("ends_at") val endsAt: Long? = null,
    /** numbers: the number on screen; the numbers done this round; wrong tries on the one on screen. */
    val seq: Int? = null,
    val nums: List<NumbersDone>? = null,
    val attempts: List<String>? = null,
    /** haggle: the price board — every offer so far, oldest first. */
    val offers: List<HaggleOffer>? = null,
    /** bill: the strategies the friend ticked as pulled off in Chinese (in the situation's order). */
    val used: List<String>? = null,
    /** directions (web only): which place; twenty: which secret (index into `secrets`). */
    val spot: Int? = null,
    /** showme: the caller's ✓ / ✗ for each prompt so far. */
    val marks: List<Boolean>? = null,
    /** twenty: the answerer's replies so far (yes | no | maybe), oldest first. */
    val replies: List<String>? = null,
    /** twenty: the guesser's wrong typed guesses. */
    val guesses: List<String>? = null,
    /** shop: the price board, in the order things were put up. */
    val items: List<ShopItem>? = null,
    /** draw: the drawer's strokes, in order. */
    val strokes: List<DrawStroke>? = null,
    /** draw: the checklist items the describer ticked (after the reveal). */
    val ticks: List<String>? = null,
    /** 🗺️ geography: the round being played (the namer's socket gets the room's filtered view of it). */
    val geo: GeoCallData? = null,
)

/** `ActivitySession`. */
@Serializable
data class ActivitySession(
    @SerialName("session_id") val sessionId: String = "",
    val spec: ActivitySpec = ActivitySpec(),
    val roles: RolePair = RolePair(),
    val host: String = "",
    val names: Map<String, String> = emptyMap(),
    val round: Int = 0,
    val phase: String = ActivityPhases.PLAY,
    val data: ActivityRoundData = ActivityRoundData(),
    val results: List<ActivityRoundResult> = emptyList(),
    @SerialName("started_at") val startedAt: Long = 0,
    @SerialName("updated_at") val updatedAt: Long = 0,
    val v: Int = 0,
    /** 🇨🇳 Chinese only: English heard during a round costs it a star (the starter's games-menu switch). */
    @SerialName("chinese_only") val chineseOnly: Boolean? = null,
    /** 🇬🇧 English heard during the game (`GameEnglish`), oldest first. Only while [chineseOnly]. */
    val english: List<GameEnglishFlag>? = null,
)

/** `GameEnglishFlag`: one English stretch someone's own mic heard during a round. */
@Serializable
data class GameEnglishFlag(
    val id: String = "",
    val round: Int = 0,
    val by: String = "",
    val text: String = "",
    val words: Int = 0,
    val at: Long = 0,
    /** "That wasn't English": who dismissed it. */
    @SerialName("dismissed_by") val dismissedBy: String? = null,
)

/** `ActivitySummary.english`. */
@Serializable
data class EnglishSummary(
    val flags: Int = 0,
    val dismissed: Int = 0,
    @SerialName("stars_lost") val starsLost: Int = 0,
    val lines: List<String> = emptyList(),
)

/** `ActivitySummary`. */
@Serializable
data class ActivitySummary(
    @SerialName("activity_id") val activityId: String = "",
    val kind: String = "",
    val title: String = "",
    val played: Int = 0,
    val scored: Int = 0,
    val correct: Int = 0,
    @SerialName("total_rounds") val totalRounds: Int = 0,
    val finished: Boolean = false,
    val roles: List<String> = emptyList(),
    val lines: List<String> = emptyList(),
    /** arrange: the scene, rounds checked, pieces right / total, the position words used. */
    val arrange: ArrangeSummary? = null,
    /** booking: the venue, calls confirmed, fields right / total, the fields that went wrong. */
    val booking: BookingSummary? = null,
    /** numbers: the level(s), rounds, numbers right / tried, the missed ones. */
    val numbers: NumbersSummary? = null,
    /** errand: the venue, tasks checked, fields right / total, the fields that went wrong. */
    val errand: ErrandSummary? = null,
    /** haggle: the market, things haggled for, deals, on the aim, walk-aways, the average % to the floor. */
    val haggle: HaggleSummary? = null,
    /** bill: situations, won, strategies pulled off / offered, their Chinese. */
    val bill: BillSummary? = null,
    /** scenario: the category, rounds checked, fields right / total, stars, the fields that went wrong. */
    val scenario: ScenarioSummary? = null,
    /** showme: levels, prompts right / tried, the prompts missed. */
    val showme: ShowMeSummary? = null,
    /** twenty: secrets played, guessed, questions over the guessed ones, the secrets. */
    val twenty: TwentySummary? = null,
    /** shop: trips, trips with everything within budget, the average % off. */
    val shop: ShopSummary? = null,
    /** draw: pictures, checklist items right / total, the items missed. */
    val draw: DrawSummary? = null,
    /** meet: levels, fields right / total, diary clashes / sorted out, the fields that went wrong. */
    val meet: MeetSummary? = null,
    /** 🇬🇧 Chinese only: flags kept / dismissed, stars lost, one line per kept flag. */
    val english: EnglishSummary? = null,
)

/** `ActivityAction`: what a client sends in `activity_action`. Serialises to exactly the TS shape. */
sealed class ActivityAction(val type: String) {
    open fun toJson(): JsonObject = buildJsonObject { put("type", type) }

    data object Next : ActivityAction("next")
    data object Skip : ActivityAction("skip")
    data object ResetRound : ActivityAction("reset_round")
    data object SwapRoles : ActivityAction("swap_roles")
    data object Restart : ActivityAction("restart")
    data object Finish : ActivityAction("finish")
    data object Ask : ActivityAction("ask")
    data object PlayAudio : ActivityAction("play_audio")
    data object Reveal : ActivityAction("reveal")
    data object Submit : ActivityAction("submit")
    data object ClearTiles : ActivityAction("clear_tiles")
    data object Said : ActivityAction("said")
    data object LineDone : ActivityAction("line_done")
    data object LineBack : ActivityAction("line_back")

    /** describe: the hanzi picked; quiz: the option index as a string. */
    data class Pick(val option: String) : ActivityAction("pick") {
        override fun toJson() = buildJsonObject { put("type", type); put("option", option) }
    }
    data class Mark(val correct: Boolean) : ActivityAction("mark") {
        override fun toJson() = buildJsonObject { put("type", type); put("correct", correct) }
    }
    data class Draft(val text: String) : ActivityAction("draft") {
        override fun toJson() = buildJsonObject { put("type", type); put("text", text) }
    }
    data class Place(val tile: Int) : ActivityAction("place") {
        override fun toJson() = buildJsonObject { put("type", type); put("tile", tile) }
    }
    data class Unplace(val tile: Int) : ActivityAction("unplace") {
        override fun toJson() = buildJsonObject { put("type", type); put("tile", tile) }
    }
    /** info_gap: [value] null clears the cell. */
    data class Fill(val cell: String, val value: String?) : ActivityAction("fill") {
        override fun toJson() = buildJsonObject { put("type", type); put("cell", cell); put("value", value?.let { JsonPrimitive(it) } ?: JsonNull) }
    }
    /** review: select item [index] (either person). */
    data class Select(val index: Int) : ActivityAction("select") {
        override fun toJson() = buildJsonObject { put("type", type); put("index", index) }
    }
    /** review: play the selected item's `recording` / `reference` clip on both devices. */
    data class PlayClip(val clip: String) : ActivityAction("play_clip") {
        override fun toJson() = buildJsonObject { put("type", type); put("clip", clip) }
    }
    /** review: the tutor's mark ([status] `listened` | `needs_work`; [comment] null = none). */
    data class MarkReview(val status: String, val comment: String? = null) : ActivityAction("review_mark") {
        override fun toJson() = buildJsonObject { put("type", type); put("status", status); comment?.let { put("comment", it) } }
    }
    /** arrange: put [item] at [x] / [y] (board units), facing [r] (null = 0), on / [under] (null = on). */
    data class ArrangeMove(val item: String, val x: Double, val y: Double, val r: Double? = null, val under: Boolean? = null) : ActivityAction("arrange_move") {
        override fun toJson() = buildJsonObject {
            put("type", type); put("item", item); putNumber("x", x); putNumber("y", y)
            r?.let { putNumber("r", it) }
            under?.let { put("under", it) }
        }
    }
    /** arrange: back to the tray. */
    data class ArrangeRemove(val item: String) : ActivityAction("arrange_remove") {
        override fun toJson() = buildJsonObject { put("type", type); put("item", item) }
    }
    /** booking (the staff): fill in [field] ("" clears it; null = not a string, always refused). */
    data class BookingSet(val field: String, val value: String?) : ActivityAction("booking_set") {
        override fun toJson() = buildJsonObject { put("type", type); put("field", field); value?.let { put("value", it) } }
    }
    /** numbers: pick the level ([level] null = not a string, always refused). */
    data class NumbersLevel(val level: String?) : ActivityAction("numbers_level") {
        override fun toJson() = buildJsonObject { put("type", type); level?.let { put("level", it) } }
    }
    /** numbers: start the clock ([seconds] null = the round's default; [bad] = not a number, always refused). */
    data class NumbersGo(val seconds: Double? = null, val bad: Boolean = false) : ActivityAction("numbers_go") {
        override fun toJson() = buildJsonObject { put("type", type); seconds?.let { putNumber("seconds", it) } }
    }
    /** numbers (the typer): an answer ([value] null = not a string). */
    data class NumbersAnswer(val value: String?) : ActivityAction("numbers_answer") {
        override fun toJson() = buildJsonObject { put("type", type); value?.let { put("value", it) } }
    }
    /** errand: fill in a field of MY form ("" clears it; null = not a string, always refused). */
    data class ErrandSet(val field: String, val value: String?) : ActivityAction("errand_set") {
        override fun toJson() = buildJsonObject { put("type", type); put("field", field); value?.let { put("value", it) } }
    }
    /** scenario: set a field of MY form ("" clears it; null = not a string, always refused). */
    data class ScenarioSet(val field: String, val value: String?) : ActivityAction("scenario_set") {
        override fun toJson() = buildJsonObject { put("type", type); put("field", field); value?.let { put("value", it) } }
    }
    /** numbers (the reader): skip the number on screen. */
    data object NumbersSkip : ActivityAction("numbers_skip")
    /** numbers: time is up on this device's room clock. */
    data object NumbersEnd : ActivityAction("numbers_end")
    /** haggle: an offer made as [side] (null = not a string); [price] null = not a number (both refused). */
    data class HaggleOfferAct(val side: String?, val price: Double?) : ActivityAction("haggle_offer") {
        override fun toJson() = buildJsonObject { put("type", type); side?.let { put("side", it) }; price?.let { putNumber("price", it) } }
    }
    /** haggle: accept the other side's last offer. */
    data object HaggleDeal : ActivityAction("haggle_deal")
    /** haggle: the buyer walks away (no deal). */
    data object HaggleWalk : ActivityAction("haggle_walk")
    /** bill (the friend): tick / untick [strategy] (null = not a string); [on] is TS `on === true`. */
    data class BillTick(val strategy: String?, val on: Boolean) : ActivityAction("bill_tick") {
        override fun toJson() = buildJsonObject { put("type", type); strategy?.let { put("strategy", it) }; put("on", on) }
    }
    /** bill (the friend): the round ends — [payer] a | b | aa (null = not a string, refused). */
    data class BillEnd(val payer: String?) : ActivityAction("bill_end") {
        override fun toJson() = buildJsonObject { put("type", type); payer?.let { put("payer", it) } }
    }
    /** 👉 showme: start the level's clock (the caller / host). */
    data object ShowMeGo : ActivityAction("showme_go")
    /** 👉 showme: the caller marks the prompt on screen ([ok] null = not a boolean, refused). */
    data class ShowMeMark(val ok: Boolean?) : ActivityAction("showme_mark") {
        override fun toJson() = buildJsonObject { put("type", type); ok?.let { put("ok", it) } }
    }
    /** 👉 showme: stop the level (either player). */
    data object ShowMeEnd : ActivityAction("showme_end")
    /** ❓ twenty: the answerer's reply yes | no | maybe ([reply] null = not a string, refused). */
    data class TwentyReply(val reply: String?) : ActivityAction("twenty_reply") {
        override fun toJson() = buildJsonObject { put("type", type); reply?.let { put("reply", it) } }
    }
    data object TwentyUndo : ActivityAction("twenty_undo")
    data object TwentyGot : ActivityAction("twenty_got")
    /** ❓ twenty: the guesser's typed guess ([text] null = not a string, refused). */
    data class TwentyGuess(val text: String?) : ActivityAction("twenty_guess") {
        override fun toJson() = buildJsonObject { put("type", type); text?.let { put("text", it) } }
    }
    data object TwentyGiveUp : ActivityAction("twenty_give_up")
    /** 🛒 shop (the seller): put a thing up ([name] / [price] null = the wrong type, refused). */
    data class ShopItemAct(val name: String?, val price: Double?) : ActivityAction("shop_item") {
        override fun toJson() = buildJsonObject { put("type", type); name?.let { put("name", it) }; price?.let { putNumber("price", it) } }
    }
    data class ShopRemove(val item: String?) : ActivityAction("shop_remove") {
        override fun toJson() = buildJsonObject { put("type", type); item?.let { put("item", it) } }
    }
    /** 🛒 shop: a price on a thing, made as [side]. */
    data class ShopOffer(val item: String?, val side: String?, val price: Double?) : ActivityAction("shop_offer") {
        override fun toJson() = buildJsonObject { put("type", type); item?.let { put("item", it) }; side?.let { put("side", it) }; price?.let { putNumber("price", it) } }
    }
    data class ShopDeal(val item: String?) : ActivityAction("shop_deal") {
        override fun toJson() = buildJsonObject { put("type", type); item?.let { put("item", it) } }
    }
    /** 🛒 shop (the buyer): a bought thing against line [want] of the list (-1 = none). */
    data class ShopAssign(val item: String?, val want: Double?) : ActivityAction("shop_assign") {
        override fun toJson() = buildJsonObject { put("type", type); item?.let { put("item", it) }; want?.let { putNumber("want", it) } }
    }
    /** ✏️ draw (the drawer): a stroke — a palette colour [c] and its points [p] (null = not a number / not an array of numbers). */
    data class DrawStrokeAct(val c: Double?, val p: List<Double>?) : ActivityAction("draw_stroke") {
        override fun toJson() = buildJsonObject {
            put("type", type); c?.let { putNumber("c", it) }
            p?.let { pts -> put("p", kotlinx.serialization.json.JsonArray(pts.map { v -> if (v == Math.floor(v) && Math.abs(v) < 1e15) JsonPrimitive(v.toLong()) else JsonPrimitive(v) })) }
        }
    }
    data object DrawUndo : ActivityAction("draw_undo")
    data object DrawClear : ActivityAction("draw_clear")
    /** ✏️ draw (the describer): a checklist item on / off ([on] is TS `on === true`). */
    data class DrawTick(val item: String?, val on: Boolean) : ActivityAction("draw_tick") {
        override fun toJson() = buildJsonObject { put("type", type); item?.let { put("item", it) }; put("on", on) }
    }
    /** 🇬🇧 English my own mic heard ([text] null = not a string; [words] null = not a number — both refused). */
    data class English(val text: String?, val words: Double?) : ActivityAction("english") {
        override fun toJson() = buildJsonObject { put("type", type); text?.let { put("text", it) }; words?.let { putNumber("words", it) } }
    }
    /** 🇬🇧 "That wasn't English" on flag [id] (null = not a string, refused). */
    data class EnglishDismiss(val id: String?) : ActivityAction("english_dismiss") {
        override fun toJson() = buildJsonObject { put("type", type); id?.let { put("id", it) } }
    }
    /** 🗺️ geography: pick the round ([mode] / [scope] null = not a string, refused). */
    data class GeoPick(val mode: String?, val scope: String?) : ActivityAction("geo_pick") {
        override fun toJson() = buildJsonObject { put("type", type); mode?.let { put("mode", it) }; scope?.let { put("scope", it) } }
    }
    /** 🗺️ geography: a typed / said answer ([text] null = not a string, refused). */
    data class GeoAnswer(val text: String?) : ActivityAction("geo_answer") {
        override fun toJson() = buildJsonObject { put("type", type); text?.let { put("text", it) } }
    }
    /** 🗺️ geography (the guide): highlight a place — the next, [another], or the one tapped ([id]). [another] is TS `=== true`. */
    data class GeoHintAct(val another: Boolean = false, val id: String? = null) : ActivityAction("geo_hint") {
        override fun toJson() = buildJsonObject { put("type", type); if (another) put("another", true); id?.let { put("id", it) } }
    }
    /** 🗺️ geography (the guide): show one of the clue picker's options ([key] null = not a string, refused). */
    data class GeoClueAct(val key: String?) : ActivityAction("geo_clue") {
        override fun toJson() = buildJsonObject { put("type", type); key?.let { put("key", it) } }
    }
    /** 🗺️ geography, the basics: what he said and its check ([claims] as sent — `cleanGeoFactCheck` reads it). */
    data class GeoCheck(val text: String?, val claims: JsonElement?) : ActivityAction("geo_check") {
        override fun toJson() = buildJsonObject { put("type", type); text?.let { put("text", it) }; claims?.let { put("claims", it) } }
    }
    /** 🗺️ geography (the guide): mark claim [claim] of check [check] right / wrong ([mark] null + [markOk] = take it back). */
    data class GeoMarkAct(val check: Double?, val claim: Double?, val mark: String?, val markOk: Boolean) : ActivityAction("geo_mark") {
        override fun toJson() = buildJsonObject {
            put("type", type); check?.let { putNumber("check", it) }; claim?.let { putNumber("claim", it) }
            if (markOk) put("mark", mark?.let { JsonPrimitive(it) } ?: JsonNull)
        }
    }
    /** 🗺️ geography: give up / done (either player). */
    data object GeoEnd : ActivityAction("geo_end")
    /** Anything this build can't represent (unknown type, a field of the wrong type): always refused. */
    data class Invalid(val raw: String) : ActivityAction("invalid")

    companion object {
        // Lazy: the subclasses' objects need the sealed class initialised first.
        private val SIMPLE by lazy { listOf(Next, Skip, ResetRound, SwapRoles, Restart, Finish, Ask, PlayAudio, Reveal, Submit, ClearTiles, Said, LineDone, LineBack, NumbersSkip, NumbersEnd, HaggleDeal, HaggleWalk, ShowMeGo, ShowMeEnd, TwentyUndo, TwentyGot, TwentyGiveUp, DrawUndo, DrawClear, GeoEnd).associateBy { it.type } }

        /** The action in [el], or null when it isn't an object with a string `type` (the engine refuses both). */
        fun parse(el: JsonElement?): ActivityAction? {
            val o = el as? JsonObject ?: return null
            val type = (o["type"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
            SIMPLE[type]?.let { return it }
            fun str(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
            fun numv(k: String): Double? = (o[k] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
            fun int(k: String): Int? {
                val p = (o[k] as? JsonPrimitive)?.takeIf { !it.isString } ?: return null
                val d = p.doubleOrNull ?: return null
                return if (d == Math.floor(d) && d >= Int.MIN_VALUE && d <= Int.MAX_VALUE) d.toInt() else null
            }
            val bad = Invalid(o.toString())
            return when (type) {
                "pick" -> str("option")?.let { Pick(it) } ?: bad
                // TS `action.correct === true`: anything but a JSON true marks it wrong.
                "mark" -> Mark((o["correct"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true)
                "draft" -> str("text")?.let { Draft(it) } ?: bad
                "place" -> int("tile")?.let { Place(it) } ?: bad
                "unplace" -> int("tile")?.let { Unplace(it) } ?: bad
                "select" -> int("index")?.let { Select(it) } ?: bad
                "play_clip" -> str("clip")?.let { PlayClip(it) } ?: bad
                // TS: a non-string comment counts as none.
                "review_mark" -> str("status")?.let { MarkReview(it, str("comment")) } ?: bad
                "arrange_move" -> {
                    // TS: item a string; x / y numbers; r absent or a number; under absent or a boolean.
                    fun num(k: String): Double? = (o[k] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
                    val item = str("item") ?: return bad
                    val x = num("x") ?: return bad
                    val y = num("y") ?: return bad
                    val r = if ("r" in o) num("r") ?: return bad else null
                    val under = if ("under" in o) (o["under"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull ?: return bad else null
                    ArrangeMove(item, x, y, r, under)
                }
                "arrange_remove" -> str("item")?.let { ArrangeRemove(it) } ?: bad
                // TS: field a string; a value that isn't a string is refused by bookingSetValue.
                "booking_set" -> str("field")?.let { BookingSet(it, str("value")) } ?: bad
                "errand_set" -> str("field")?.let { ErrandSet(it, str("value")) } ?: bad
                "scenario_set" -> str("field")?.let { ScenarioSet(it, str("value")) } ?: bad
                // TS: a level / value that isn't a string is refused by the engine (after its phase checks).
                // TS: side / price / strategy / payer of the wrong type are refused by the engine.
                "haggle_offer" -> HaggleOfferAct(str("side"), (o["price"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull)
                "bill_tick" -> BillTick(str("strategy"), (o["on"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true)
                "bill_end" -> BillEnd(str("payer"))
                // TS: `typeof ok !== 'boolean'` / a reply or a guess that isn't a string is refused by the engine.
                "showme_mark" -> ShowMeMark((o["ok"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull)
                "twenty_reply" -> TwentyReply(str("reply"))
                "twenty_guess" -> TwentyGuess(str("text"))
                // TS: names / ids that aren't strings and numbers that aren't numbers are refused by the engine.
                "shop_item" -> ShopItemAct(str("name"), numv("price"))
                "shop_remove" -> ShopRemove(str("item"))
                "shop_offer" -> ShopOffer(str("item"), str("side"), numv("price"))
                "shop_deal" -> ShopDeal(str("item"))
                "shop_assign" -> ShopAssign(str("item"), numv("want"))
                // TS `drawStrokeOk`: p must be an array of numbers (anything else → refused).
                "draw_stroke" -> DrawStrokeAct(numv("c"), (o["p"] as? kotlinx.serialization.json.JsonArray)?.let { arr ->
                    arr.map { e -> (e as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull ?: return@let null }
                })
                "draw_tick" -> DrawTick(str("item"), (o["on"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true)
                "english" -> English(str("text"), (o["words"] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull)
                "english_dismiss" -> EnglishDismiss(str("id"))
                // 🗺️ geography: values of the wrong type are refused by the engine (TS typeof checks).
                "geo_pick" -> GeoPick(str("mode"), str("scope"))
                "geo_answer" -> GeoAnswer(str("text"))
                "geo_hint" -> GeoHintAct((o["another"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true, str("id"))
                "geo_clue" -> GeoClueAct(str("key"))
                "geo_check" -> GeoCheck(str("text"), o["claims"])
                "geo_mark" -> {
                    val m = o["mark"]
                    val mark = (m as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it == "accurate" || it == "inaccurate" }
                    GeoMarkAct(numv("check"), numv("claim"), mark, markOk = m is JsonNull || mark != null)
                }
                "numbers_level" -> NumbersLevel(str("level"))
                "numbers_answer" -> NumbersAnswer(str("value"))
                "numbers_go" -> when (val v = o["seconds"]) {
                    null, is JsonNull -> NumbersGo()
                    is JsonPrimitive -> if (v.isString) NumbersGo(bad = true) else v.doubleOrNull?.let { NumbersGo(it) } ?: NumbersGo(bad = true)
                    else -> NumbersGo(bad = true)
                }
                "fill" -> {
                    val cell = str("cell") ?: return bad
                    when (val v = o["value"]) {
                        is JsonNull -> Fill(cell, null)
                        is JsonPrimitive -> if (v.isString) Fill(cell, v.content) else bad
                        else -> bad
                    }
                }
                else -> bad
            }
        }
    }
}

/** A JSON number as JS writes it: whole values without ".0" (the room parses either). */
internal fun kotlinx.serialization.json.JsonObjectBuilder.putNumber(key: String, v: Double) {
    if (v == Math.floor(v) && Math.abs(v) < 1e15) put(key, v.toLong()) else put(key, v)
}

/** How each kind is introduced in the picker (`ACTIVITY_KIND_INFO`). */
data class ActivityKindInfo(val icon: String, val name: String, val blurb: String)

/** Port of shared/call-activities/engine.ts (+ the catalogue helpers). Pure. */
object CallActivities {
    /** `MAX_DRAFT_CHARS`. */
    const val MAX_DRAFT_CHARS = 120
    /** `MAX_REVIEW_COMMENT_CHARS`. */
    const val MAX_REVIEW_COMMENT_CHARS = 2000
    /** `MAX_ENGLISH_FLAGS`. */
    const val MAX_ENGLISH_FLAGS = 30
    /** `REVIEW_ACTIVITY_ID`: what the clients start Review together with (`activity_start`). */
    const val REVIEW_ACTIVITY_ID = "review-together"

    /** `DESCRIBE_OPTION_COUNT`: how many options a describe round shows the guesser. */
    const val DESCRIBE_OPTION_COUNT = 8

    /** The room's JSON: unknown keys ignored, nulls left out (TS `undefined` / `null` read the same). */
    val json = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true; coerceInputValues = true }

    fun parseSession(el: JsonElement?): ActivitySession? {
        if (el == null || el is JsonNull || el !is JsonObject) return null
        return runCatching { json.decodeFromJsonElement(ActivitySession.serializer(), el) }.getOrNull()?.takeIf { it.sessionId.isNotEmpty() }
    }

    fun toJson(s: ActivitySession): JsonElement = json.encodeToJsonElement(ActivitySession.serializer(), s)

    // ------------------------------------------------------------------ seeded shuffle

    /** `hash32`: FNV-1a over UTF-16 code units, unsigned 32-bit. */
    fun hash32(s: String): Long {
        var h = 0x811c9dc5.toInt()
        for (c in s) {
            h = h xor c.code
            h *= 0x01000193 // Math.imul
        }
        return h.toLong() and 0xFFFFFFFFL
    }

    /** xorshift32 step (on the int32 bits, like JS `<<` / `>>>`). */
    private fun nextRand(x0: Int): Int {
        var x = x0
        x = x xor (x shl 13)
        x = x xor (x ushr 17)
        x = x xor (x shl 5)
        return x
    }

    /** `seededShuffle`: Fisher–Yates seeded from [key]. */
    fun <T> seededShuffle(items: List<T>, key: String): List<T> {
        val out = items.toMutableList()
        val h = hash32(key)
        var x = if (h == 0L) 1 else h.toInt()
        for (i in out.size - 1 downTo 1) {
            x = nextRand(x)
            val j = ((x.toLong() and 0xFFFFFFFFL) % (i + 1)).toInt()
            val t = out[i]
            out[i] = out[j]
            out[j] = t
        }
        return out
    }

    // ------------------------------------------------------------------ helpers

    /** `totalRounds`. */
    fun totalRounds(spec: ActivitySpec): Int = when (spec.kind) {
        ActivityKinds.DESCRIBE, ActivityKinds.BUILD, ActivityKinds.DICTATION, ActivityKinds.REVIEW -> spec.itemList.size
        ActivityKinds.INFO_GAP -> 1
        ActivityKinds.ROLEPLAY -> spec.lineList.size
        ActivityKinds.QUIZ -> spec.questionList.size
        ActivityKinds.ARRANGE -> spec.rounds.orEmpty().size
        ActivityKinds.BOOKING -> spec.calls.orEmpty().size
        ActivityKinds.NUMBERS -> spec.maxRounds ?: 0
        ActivityKinds.ERRAND -> spec.tasks.orEmpty().size
        ActivityKinds.HAGGLE -> spec.goods.orEmpty().size
        ActivityKinds.BILL -> spec.situations.orEmpty().size
        ActivityKinds.SCENARIO -> spec.scenarioRounds.orEmpty().size
        ActivityKinds.SHOWME -> spec.levels.orEmpty().size
        ActivityKinds.TWENTY -> spec.secrets.orEmpty().size
        ActivityKinds.SHOP -> spec.lists.orEmpty().size
        ActivityKinds.DRAW -> spec.scenes.orEmpty().size
        ActivityKinds.MEET -> spec.meetLevels.orEmpty().size
        ActivityKinds.GEOGRAPHY -> spec.maxRounds ?: 0
        else -> 0
    }

    /** `otherRole`. */
    fun otherRole(r: String): String = if (r == "a") "b" else "a"

    /** `rolesOf`: the roles this user holds (both in a solo call, none for a stranger). */
    fun rolesOf(s: ActivitySession, userId: String): List<String> = buildList {
        if (s.roles.a == userId) add("a")
        if (s.roles.b == userId) add("b")
    }

    fun holds(s: ActivitySession, userId: String, role: String): Boolean = s.roles.of(role) == userId
    fun isHost(s: ActivitySession, userId: String): Boolean = s.host == userId

    /** `roleLabel`: "Minghui (Describer)". */
    fun roleLabel(s: ActivitySession, role: String): String {
        val name = s.names[s.roles.of(role)] ?: "Someone"
        return "$name (${s.spec.roleNames.of(role)})"
    }

    /** `cellKey`. */
    fun cellKey(row: Int, col: Int): String = "$row:$col"

    /** `blanksFor`: the cells [role] must fill (owned by the other role). */
    fun blanksFor(spec: ActivitySpec, role: String): List<String> = buildList {
        spec.rowList.forEachIndexed { ri, r -> r.cells.forEachIndexed { ci, c -> if (c.owner != role) add(cellKey(ri, ci)) } }
    }

    private val CELL = Regex("([0-9]+):([0-9]+)")

    /** `infoGapCell`. */
    fun infoGapCell(spec: ActivitySpec, key: String): InfoGapCell? {
        val m = CELL.matchEntire(key) ?: return null
        val r = m.groupValues[1].toIntOrNull() ?: return null
        val c = m.groupValues[2].toIntOrNull() ?: return null
        return spec.rowList.getOrNull(r)?.cells?.getOrNull(c)
    }

    /**
     * `describeOptions`: the item and up to DESCRIBE_OPTION_COUNT − 1 others — the spec's other items
     * and its distractors, never the answer twice — shuffled.
     */
    fun describeOptions(spec: ActivitySpec, sessionId: String, round: Int): List<String> {
        val items = spec.itemList
        val target = items.getOrNull(round) ?: return emptyList()
        val targetHanzi = target.hanzi.orEmpty()
        val pool = ArrayList<String>()
        val words = items.filterIndexed { i, _ -> i != round }.map { it.hanzi.orEmpty() } + spec.distractors.orEmpty().map { it.hanzi }
        for (w in words) if (w.isNotEmpty() && w != targetHanzi && w !in pool) pool += w
        val others = seededShuffle(pool, "$sessionId:$round:others").take(DESCRIBE_OPTION_COUNT - 1)
        return seededShuffle(listOf(targetHanzi) + others, "$sessionId:$round:options")
    }

    /** `buildPool`: the tile order shown, never already right (when it can differ). */
    fun buildPool(spec: ActivitySpec, sessionId: String, round: Int): List<Int> {
        val tiles = spec.itemList.getOrNull(round)?.tiles.orEmpty()
        val idx = tiles.indices.toList()
        val right = tiles.joinToString("")
        for (attempt in 0 until 5) {
            val p = seededShuffle(idx, "$sessionId:$round:pool:$attempt")
            if (p.joinToString("") { tiles[it] } != right || tiles.size < 2) return p
        }
        return idx.reversed()
    }

    /** `builtText`. */
    fun builtText(spec: ActivitySpec, round: Int, placed: List<Int>): String {
        val tiles = spec.itemList.getOrNull(round)?.tiles.orEmpty()
        return placed.joinToString("") { tiles.getOrNull(it) ?: "" }
    }

    private fun roundData(spec: ActivitySpec, sessionId: String, round: Int, deal: Int = 0): Pair<String, ActivityRoundData> = when (spec.kind) {
        ActivityKinds.DESCRIBE -> ActivityPhases.PLAY to ActivityRoundData(options = describeOptions(spec, sessionId, round), pick = null)
        ActivityKinds.INFO_GAP -> ActivityPhases.PLAY to ActivityRoundData(answers = emptyMap())
        ActivityKinds.ROLEPLAY -> ActivityPhases.PLAY to ActivityRoundData()
        ActivityKinds.BUILD -> ActivityPhases.PLAY to ActivityRoundData(pool = buildPool(spec, sessionId, round), placed = emptyList(), said = emptyList())
        ActivityKinds.QUIZ -> ActivityPhases.READY to ActivityRoundData(pick = null, mark = null, play = 0)
        ActivityKinds.DICTATION -> ActivityPhases.READY to ActivityRoundData(draft = "", submitted = false, mark = null, play = 0)
        ActivityKinds.REVIEW -> ActivityPhases.PLAY to ActivityRoundData(play = 0, clip = null)
        ActivityKinds.ARRANGE -> ActivityPhases.PLAY to ActivityRoundData(board = emptyMap())
        // The deal carries on from round to round (a swap / restart deals fresh details — see step).
        ActivityKinds.BOOKING -> ActivityPhases.PLAY to ActivityRoundData(form = emptyMap(), deal = deal)
        // Errands: both forms empty; the deal carries on from task to task.
        ActivityKinds.ERRAND -> ActivityPhases.PLAY to ActivityRoundData(form = emptyMap(), deal = deal)
        ActivityKinds.HAGGLE -> ActivityPhases.PLAY to ActivityRoundData(offers = emptyList())
        ActivityKinds.BILL -> ActivityPhases.PLAY to ActivityRoundData(used = emptyList())
        // Scenario games: both forms empty; the deal carries on from round to round.
        ActivityKinds.SCENARIO -> ActivityPhases.PLAY to ActivityRoundData(form = emptyMap(), deal = deal)
        // Show me: the caller starts the level's clock.
        ActivityKinds.SHOWME -> ActivityPhases.READY to ActivityRoundData(seq = 0, marks = emptyList())
        ActivityKinds.SHOP -> ActivityPhases.PLAY to ActivityRoundData(items = emptyList())
        ActivityKinds.DRAW -> ActivityPhases.PLAY to ActivityRoundData(strokes = emptyList(), ticks = emptyList())
        // Let's meet: the friend's form empty; the deal carries on from level to level.
        ActivityKinds.MEET -> ActivityPhases.PLAY to ActivityRoundData(form = emptyMap(), deal = deal)
        // 🗺️ China map: either player picks what this round plays (`geo_pick`).
        ActivityKinds.GEOGRAPHY -> ActivityPhases.READY to ActivityRoundData()
        else -> ActivityPhases.PLAY to ActivityRoundData()
    }

    /** [dealResults]: the results the twenty deal avoids (TS `roundData` sees the session before the action). */
    private fun ActivitySession.atRound(round: Int, dealResults: List<ActivityRoundResult> = results): ActivitySession {
        // Numbers: the level, the timer and the deal carry on from round to round; the starter presses Start.
        if (spec.kind == ActivityKinds.NUMBERS) return copy(round = round, phase = ActivityPhases.READY, data = Numbers.roundData(spec, this.data))
        // Twenty questions: a secret no result has played yet, dealt afresh on every set-up (seeded by the version).
        if (spec.kind == ActivityKinds.TWENTY) return copy(round = round, phase = ActivityPhases.PLAY, data = ActivityRoundData(spot = Twenty.pick(spec, sessionId, round, v, dealResults), replies = emptyList(), guesses = emptyList()))
        val (phase, data) = roundData(spec, sessionId, round, this.data.deal ?: 0)
        return copy(round = round, phase = phase, data = data)
    }

    // ------------------------------------------------------------------ who may act

    /**
     * `turnRoles`: whose turn the round is — the role(s) that drive it on (Next / Skip) besides the
     * host: the describer, the asker, the speaker of the current line; both in the cooperative kinds.
     */
    fun turnRoles(s: ActivitySession): List<String> = when (s.spec.kind) {
        ActivityKinds.DESCRIBE, ActivityKinds.QUIZ, ActivityKinds.DICTATION -> listOf("a")
        ActivityKinds.ROLEPLAY -> s.spec.lineList.getOrNull(s.round)?.let { listOf(it.speaker) } ?: listOf("a", "b")
        ActivityKinds.INFO_GAP, ActivityKinds.BUILD, ActivityKinds.REVIEW, ActivityKinds.ARRANGE, ActivityKinds.BOOKING, ActivityKinds.NUMBERS, ActivityKinds.ERRAND, ActivityKinds.HAGGLE, ActivityKinds.BILL, ActivityKinds.SCENARIO, ActivityKinds.SHOWME, ActivityKinds.TWENTY, ActivityKinds.SHOP, ActivityKinds.DRAW, ActivityKinds.MEET, ActivityKinds.GEOGRAPHY -> listOf("a", "b")
        // A kind this build doesn't know: nobody's turn (the host still may).
        else -> emptyList()
    }

    /**
     * `mayAct`: THE who-may-act rule (roles only — phase and values are the engine's business). The
     * host alone restarts, resets a round and swaps roles; Next / Skip are the host's or whoever's turn
     * it is; each kind's own actions belong to one role; building and filling a gap are for both.
     * Either person may end the activity. Someone with no role (and not the host) may do nothing.
     */
    fun mayAct(s: ActivitySession, actor: String, type: String): Boolean {
        val host = isHost(s, actor)
        val a = holds(s, actor, "a")
        val b = holds(s, actor, "b")
        val player = a || b
        if (!player && !host) return false
        val kind = s.spec.kind
        fun myTurn() = turnRoles(s).any { holds(s, actor, it) }
        return when (type) {
            "finish" -> true
            "restart", "reset_round" -> host
            // 🇬🇧 The English check: each player's own device reports; either player dismisses a flag.
            "english", "english_dismiss" -> player && kind != ActivityKinds.ROLEPLAY && kind != ActivityKinds.REVIEW
            // The asymmetric games (Arrange the room, Directions, Book by phone): either player may swap (TS mayAct).
            // 🗺️ China map: the tutor stays the guide (only the guide's screen ever has the hinted place's name).
            "swap_roles" -> kind != ActivityKinds.GEOGRAPHY && host || ((kind == ActivityKinds.ARRANGE || kind == ActivityKinds.DIRECTIONS || kind == ActivityKinds.BOOKING || kind == ActivityKinds.NUMBERS || kind == ActivityKinds.ERRAND || kind == ActivityKinds.HAGGLE || kind == ActivityKinds.BILL || kind == ActivityKinds.SCENARIO || kind == ActivityKinds.SHOWME || kind == ActivityKinds.TWENTY || kind == ActivityKinds.SHOP || kind == ActivityKinds.DRAW || kind == ActivityKinds.MEET) && player)
            "next", "skip" -> host || myTurn()
            "pick" -> (kind == ActivityKinds.DESCRIBE || kind == ActivityKinds.QUIZ) && b
            "ask", "play_audio", "mark" -> (kind == ActivityKinds.QUIZ || kind == ActivityKinds.DICTATION) && a
            "reveal" ->
                if (kind == ActivityKinds.QUIZ || kind == ActivityKinds.DICTATION) a
                // Book by phone: the staff confirms the booking; Let's meet: the friend confirms the plan (or the host).
                else if (kind == ActivityKinds.BOOKING || kind == ActivityKinds.MEET) b || host
                // Errands: either player says "done" — both have a form.
                else (kind == ActivityKinds.INFO_GAP || kind == ActivityKinds.BUILD || kind == ActivityKinds.ARRANGE || kind == ActivityKinds.ERRAND || kind == ActivityKinds.SCENARIO || kind == ActivityKinds.SHOP || kind == ActivityKinds.DRAW) && player
            "draft", "submit" -> kind == ActivityKinds.DICTATION && b
            "place", "unplace", "clear_tiles", "said" -> kind == ActivityKinds.BUILD && player
            "fill" -> kind == ActivityKinds.INFO_GAP && player
            "line_done" -> kind == ActivityKinds.ROLEPLAY && (host || myTurn())
            "select", "play_clip" -> kind == ActivityKinds.REVIEW
            "review_mark" -> kind == ActivityKinds.REVIEW && host
            "arrange_move", "arrange_remove" -> kind == ActivityKinds.ARRANGE && a
            // The form: Book by phone's staff, Let's meet's friend.
            "booking_set" -> (kind == ActivityKinds.BOOKING || kind == ActivityKinds.MEET) && b
            // Numbers: either player picks the level / starts / ends the clock; the typer answers; the reader (or host) skips.
            "numbers_level", "numbers_go", "numbers_end" -> kind == ActivityKinds.NUMBERS && player
            "numbers_answer" -> kind == ActivityKinds.NUMBERS && a
            "numbers_skip" -> kind == ActivityKinds.NUMBERS && (b || host)
            // Errands: either player fills in their OWN form (the field's role is checked by the step).
            "errand_set" -> kind == ActivityKinds.ERRAND && player
            // Scenario games: either player fills in their OWN form (the field's `by` is checked by the step).
            "scenario_set" -> kind == ActivityKinds.SCENARIO && player
            // Haggling: either player offers (as their side) and accepts the other side's; the buyer (or host) walks away.
            "haggle_offer", "haggle_deal" -> kind == ActivityKinds.HAGGLE && player
            "haggle_walk" -> kind == ActivityKinds.HAGGLE && (a || host)
            // Paying the bill: the friend (or the host) ticks and ends.
            "bill_tick", "bill_end" -> kind == ActivityKinds.BILL && (b || host)
            // 👉 Show me: the caller (or the host) starts the clock and marks; either player stops the level.
            "showme_go", "showme_mark" -> kind == ActivityKinds.SHOWME && (b || host)
            "showme_end" -> kind == ActivityKinds.SHOWME && player
            // ❓ Twenty questions: the answerer replies / undoes / says it was guessed; the guesser guesses / gives up (or the host).
            "twenty_reply", "twenty_undo" -> kind == ActivityKinds.TWENTY && b
            "twenty_got" -> kind == ActivityKinds.TWENTY && (b || host)
            "twenty_guess" -> kind == ActivityKinds.TWENTY && a
            "twenty_give_up" -> kind == ActivityKinds.TWENTY && (a || host)
            // 🛒 Shopkeeper: the seller puts up / takes down; either offers / accepts (as their side); the buyer (or host) assigns.
            "shop_item", "shop_remove" -> kind == ActivityKinds.SHOP && b
            "shop_offer", "shop_deal" -> kind == ActivityKinds.SHOP && player
            "shop_assign" -> kind == ActivityKinds.SHOP && (a || host)
            // ✏️ Draw what I say: the drawer draws; the describer (or host) ticks.
            "draw_stroke", "draw_undo", "draw_clear" -> kind == ActivityKinds.DRAW && b
            "draw_tick" -> kind == ActivityKinds.DRAW && (a || host)
            // 🗺️ China map: either player picks, names, says facts and ends; the guide highlights, shows clues, marks.
            "geo_pick", "geo_answer", "geo_check", "geo_end" -> kind == ActivityKinds.GEOGRAPHY && player
            "geo_hint", "geo_clue", "geo_mark" -> kind == ActivityKinds.GEOGRAPHY && b
            "line_back" -> {
                if (kind != ActivityKinds.ROLEPLAY) false
                else {
                    val prev = s.spec.lineList.getOrNull(s.round - 1)
                    host || (prev != null && holds(s, actor, prev.speaker))
                }
            }
            else -> false
        }
    }

    // ------------------------------------------------------------------ start

    /** `StartOptions`. */
    data class StartOptions(
        val sessionId: String,
        val starter: String,
        val tutor: String?,
        val present: List<String>,
        val names: Map<String, String>,
        val now: Long,
        /** 🇨🇳 Chinese only (the games-menu switch). */
        val chineseOnly: Boolean = false,
    )

    /** `startActivity`: a new session at round 0 (the tutor takes `tutor_role`; alone, one person holds both). */
    fun start(spec: ActivitySpec, o: StartOptions): ActivitySession {
        val people = (listOf(o.starter) + o.present).distinct()
        val lead = if (o.tutor != null && o.tutor.isNotEmpty() && o.tutor in people) o.tutor else o.starter
        val other = people.firstOrNull { it != lead } ?: lead
        val roles = if (spec.tutorRole == "a") RolePair(lead, other) else RolePair(other, lead)
        val names = LinkedHashMap<String, String>()
        for (p in people) names[p] = o.names[p] ?: "Someone"
        val base = ActivitySession(
            sessionId = o.sessionId, spec = spec, roles = roles, host = lead, names = names, round = 0,
            results = emptyList(), startedAt = o.now, updatedAt = o.now, v = 1,
        )
        val started = base.atRound(0)
        return if (o.chineseOnly && spec.kind != ActivityKinds.ROLEPLAY && spec.kind != ActivityKinds.REVIEW) started.copy(chineseOnly = true, english = emptyList()) else started
    }

    /** `joinActivity`: someone joins a solo-started activity and takes a role. Null = nothing changes. */
    fun join(s: ActivitySession, userId: String, name: String, tutor: String?, now: Long): ActivitySession? {
        if (s.roles.a != s.roles.b || s.roles.a == userId || s.phase == ActivityPhases.DONE) return null
        val solo = s.roles.a
        val joinerIsTutor = tutor == userId
        val joinerRole = if (joinerIsTutor) s.spec.tutorRole else otherRole(s.spec.tutorRole)
        val roles = if (joinerRole == "a") RolePair(userId, solo) else RolePair(solo, userId)
        return s.copy(roles = roles, host = if (joinerIsTutor) userId else s.host, names = s.names + (userId to name), v = s.v + 1, updatedAt = now)
    }

    // ------------------------------------------------------------------ reduce

    private fun withResult(results: List<ActivityRoundResult>, r: ActivityRoundResult): List<ActivityRoundResult> =
        (results.filter { it.round != r.round } + r).sortedBy { it.round }

    /** `goTo`: move to [round] (or `done` past the last). */
    private fun goTo(s: ActivitySession, round: Int): ActivitySession {
        val total = totalRounds(s.spec)
        if (round >= total) return s.copy(round = Math.max(0, total - 1), phase = ActivityPhases.DONE, data = ActivityRoundData())
        return s.atRound(round)
    }

    /** `dropEnglish`: a round played again (reset, swap) or the whole game (restart) loses its English flags. */
    private fun dropEnglish(s: ActivitySession, round: Int?): ActivitySession {
        val e = s.english ?: return s
        return s.copy(english = if (round == null) emptyList() else e.filter { it.round != round })
    }

    private fun codePointsTake(s: String, n: Int): String {
        val sb = StringBuilder()
        var i = 0
        var k = 0
        while (i < s.length && k < n) {
            val c = Character.charCount(s.codePointAt(i))
            sb.append(s, i, i + c)
            i += c
            k++
        }
        return sb.toString()
    }

    private fun step(s: ActivitySession, action: ActivityAction, actor: String, now: Long): ActivitySession? {
        val spec = s.spec
        if (!mayAct(s, actor, action.type)) return null
        val d = s.data
        val done = s.phase == ActivityPhases.DONE

        // ---- review: no rounds to walk through, a list to pick from (round = the selected item)
        if (spec.kind == ActivityKinds.REVIEW) return stepReview(s, action, isHost(s, actor))

        // ---- controls, any kind
        when (action) {
            ActivityAction.Finish -> {
                if (done) return null
                // Numbers: a round being played is kept.
                return (if (spec.kind == ActivityKinds.NUMBERS) Numbers.finish(s) else s).copy(phase = ActivityPhases.DONE, data = ActivityRoundData())
            }
            ActivityAction.Restart -> {
                val r = goTo(dropEnglish(s.copy(results = emptyList()), null), 0)
                // Book by phone / Numbers: a fresh deal (the version is the seed the room picks).
                return if (spec.kind == ActivityKinds.BOOKING || spec.kind == ActivityKinds.NUMBERS || spec.kind == ActivityKinds.ERRAND || spec.kind == ActivityKinds.SCENARIO || spec.kind == ActivityKinds.MEET) r.copy(data = r.data.copy(deal = s.v)) else r
            }
            ActivityAction.SwapRoles -> {
                if (done) return null
                // Directions: a swap after the place was found walks to the NEXT place (TS step).
                if (spec.kind == ActivityKinds.DIRECTIONS && s.phase == ActivityPhases.REVEAL && s.round + 1 < totalRounds(spec)) {
                    return goTo(s.copy(roles = RolePair(s.roles.b, s.roles.a)), s.round + 1)
                }
                val r = dropEnglish(s, s.round).copy(roles = RolePair(s.roles.b, s.roles.a)).atRound(s.round)
                return if (spec.kind == ActivityKinds.BOOKING || spec.kind == ActivityKinds.NUMBERS || spec.kind == ActivityKinds.ERRAND || spec.kind == ActivityKinds.SCENARIO || spec.kind == ActivityKinds.MEET) r.copy(data = r.data.copy(deal = s.v)) else r
            }
            ActivityAction.ResetRound -> return if (done) null else dropEnglish(s, s.round).copy(results = s.results.filter { it.round != s.round }).atRound(s.round, s.results)
            ActivityAction.Skip -> {
                // Numbers: Skip is per number (`numbers_skip`), never the whole timed round.
                if (done || spec.kind == ActivityKinds.NUMBERS) return null
                if (s.phase == ActivityPhases.REVEAL) return goTo(s, s.round + 1)
                // Scenario games: a skipped round is "used" too (the deal never brings it back before the others).
                val variant = if (spec.kind == ActivityKinds.SCENARIO) Scenarios.dealOf(s)?.round?.id else if (spec.kind == ActivityKinds.TWENTY) Twenty.secretOf(s)?.id else if (spec.kind == ActivityKinds.GEOGRAPHY) d.geo?.let { "${it.mode}:${it.scope}" } else null
                return goTo(s.copy(results = withResult(s.results, ActivityRoundResult(round = s.round, correct = null, skipped = true, variant = variant?.ifEmpty { null }))), s.round + 1)
            }
            ActivityAction.Next -> return if (s.phase != ActivityPhases.REVEAL) null else goTo(s, s.round + 1)
            is ActivityAction.English -> {
                // Only while a round is being played, Chinese only on (TS step).
                if (s.chineseOnly != true || s.phase != ActivityPhases.PLAY) return null
                val text = action.text?.let { codePointsTake(it.trim(), GameEnglish.MAX_TEXT) } ?: ""
                val w = action.words
                if (text.isEmpty() || w == null || w != Math.floor(w) || w < 1 || w > 60) return null
                val list = s.english ?: emptyList()
                if (list.size >= MAX_ENGLISH_FLAGS) return null
                return s.copy(english = list + GameEnglishFlag("en${s.v}", s.round, actor, text, w.toInt(), now))
            }
            is ActivityAction.EnglishDismiss -> {
                val list = s.english ?: emptyList()
                val i = if (action.id != null) list.indexOfFirst { it.id == action.id } else -1
                if (i < 0 || !list[i].dismissedBy.isNullOrEmpty()) return null
                return s.copy(english = list.mapIndexed { k, f -> if (k == i) f.copy(dismissedBy = actor) else f })
            }
            else -> Unit
        }
        if (done) return null
        // A spec without content for this round (a generated one with no lines / items) takes no actions.
        if (s.round >= totalRounds(spec)) return null

        when (spec.kind) {
            ActivityKinds.ARRANGE -> return ArrangeRoom.step(s, action)
            ActivityKinds.BOOKING -> return BookByPhone.step(s, action)
            ActivityKinds.NUMBERS -> return Numbers.step(s, action, now)
            ActivityKinds.ERRAND -> return Errands.step(s, action, actor)
            ActivityKinds.HAGGLE -> return Haggle.step(s, action, actor)
            ActivityKinds.BILL -> return PayBill.step(s, action)
            ActivityKinds.SCENARIO -> return Scenarios.step(s, action, actor)
            ActivityKinds.SHOWME -> return ShowMe.step(s, action, now)
            ActivityKinds.TWENTY -> return Twenty.step(s, action)
            ActivityKinds.SHOP -> return Shop.step(s, action, actor)
            ActivityKinds.DRAW -> return Draw.step(s, action)
            ActivityKinds.MEET -> return LetsMeet.step(s, action)
            ActivityKinds.GEOGRAPHY -> return GeographyCall.step(s, action, actor, now)
            ActivityKinds.DESCRIBE -> {
                if (action !is ActivityAction.Pick || s.phase != ActivityPhases.PLAY) return null
                if (action.option !in d.options.orEmpty()) return null
                val correct = action.option == spec.itemList[s.round].hanzi
                return s.copy(
                    phase = ActivityPhases.REVEAL, data = d.copy(pick = action.option, pickBy = actor),
                    results = withResult(s.results, ActivityRoundResult(round = s.round, correct = correct, answer = action.option, by = actor)),
                )
            }
            ActivityKinds.INFO_GAP -> {
                if (action is ActivityAction.Fill) {
                    if (s.phase != ActivityPhases.PLAY) return null
                    val cell = infoGapCell(spec, action.cell) ?: return null
                    if (!holds(s, actor, otherRole(cell.owner))) return null
                    val answers = LinkedHashMap(d.answers.orEmpty())
                    val v = action.value
                    if (v == null || v == "") answers.remove(action.cell)
                    else if (spec.choices.orEmpty().any { it.hanzi == v }) answers[action.cell] = v
                    else return null
                    return s.copy(data = d.copy(answers = answers))
                }
                if (action == ActivityAction.Reveal) {
                    if (s.phase != ActivityPhases.PLAY) return null
                    val blanks = blanksFor(spec, "a") + blanksFor(spec, "b")
                    val right = blanks.count { d.answers?.get(it) == infoGapCell(spec, it)?.value }
                    val columns = spec.columns.orEmpty()
                    val detail = spec.rowList.flatMapIndexed { ri, row ->
                        row.cells.mapIndexed { ci, c ->
                            val got = d.answers?.get(cellKey(ri, ci))
                            val what = if (!got.isNullOrEmpty()) "wrote $got${if (got == c.value) " ✓" else " ✗ (right: ${c.value})"}" else "left blank (right: ${c.value})"
                            "${row.label} · ${columns.getOrNull(ci) ?: ""}: $what"
                        }
                    }
                    return s.copy(
                        phase = ActivityPhases.REVEAL,
                        results = withResult(s.results, ActivityRoundResult(round = 0, correct = right == blanks.size, answer = "$right/${blanks.size}", detail = detail, itemsRight = right, itemsTotal = blanks.size)),
                    )
                }
                return null
            }
            ActivityKinds.ROLEPLAY -> {
                if (s.phase != ActivityPhases.PLAY) return null
                if (action == ActivityAction.LineDone) {
                    val line = spec.lineList[s.round]
                    return goTo(s.copy(results = withResult(s.results, ActivityRoundResult(round = s.round, correct = null, answer = line.hanzi, by = actor))), s.round + 1)
                }
                if (action == ActivityAction.LineBack) {
                    if (s.round == 0) return null
                    return s.copy(results = s.results.filter { it.round < s.round - 1 }).atRound(s.round - 1)
                }
                return null
            }
            ActivityKinds.BUILD -> {
                val placed = d.placed.orEmpty()
                val tiles = spec.itemList[s.round].tiles.orEmpty()
                return when (action) {
                    is ActivityAction.Place ->
                        if (s.phase != ActivityPhases.PLAY || action.tile < 0 || action.tile >= tiles.size || action.tile in placed) null
                        else s.copy(data = d.copy(placed = placed + action.tile))
                    is ActivityAction.Unplace ->
                        if (s.phase != ActivityPhases.PLAY || action.tile !in placed) null
                        else s.copy(data = d.copy(placed = placed.filter { it != action.tile }))
                    ActivityAction.ClearTiles ->
                        if (s.phase != ActivityPhases.PLAY || placed.isEmpty()) null else s.copy(data = d.copy(placed = emptyList()))
                    ActivityAction.Reveal -> {
                        if (s.phase != ActivityPhases.PLAY) null
                        else {
                            val built = builtText(spec, s.round, placed)
                            s.copy(phase = ActivityPhases.REVEAL, results = withResult(s.results, ActivityRoundResult(round = s.round, correct = built == tiles.joinToString(""), answer = built)))
                        }
                    }
                    ActivityAction.Said ->
                        if (s.phase != ActivityPhases.REVEAL || actor in d.said.orEmpty()) null
                        else s.copy(data = d.copy(said = d.said.orEmpty() + actor))
                    else -> null
                }
            }
            ActivityKinds.QUIZ -> {
                val q = spec.questionList[s.round]
                return when (action) {
                    ActivityAction.Ask ->
                        if (s.phase != ActivityPhases.READY) null
                        else s.copy(phase = ActivityPhases.PLAY, data = d.copy(play = (d.play ?: 0) + (if (!q.audio.isNullOrEmpty()) 1 else 0)))
                    ActivityAction.PlayAudio ->
                        if (q.audio.isNullOrEmpty() || s.phase == ActivityPhases.READY) null
                        else s.copy(data = d.copy(play = (d.play ?: 0) + 1))
                    is ActivityAction.Pick -> {
                        // JS /^\d+$/ (ASCII digits, whole string) then Number(option).
                        val i = if (action.option.matches(Regex("[0-9]+"))) action.option.trimStart('0').ifEmpty { "0" }.toIntOrNull() else null
                        if (s.phase != ActivityPhases.PLAY || i == null || i >= q.options.size) null
                        else s.copy(data = d.copy(pick = action.option, pickBy = actor))
                    }
                    ActivityAction.Reveal -> {
                        if (s.phase != ActivityPhases.PLAY) null
                        else {
                            val pickIdx = d.pick?.let(::jsNumber)
                            val correct = pickIdx != null && pickIdx == q.answer.toDouble()
                            val answer = if (d.pick != null) q.options.getOrNull(pickIdx?.toInt() ?: -1) ?: "" else ""
                            s.copy(phase = ActivityPhases.REVEAL, data = d.copy(mark = correct), results = withResult(s.results, ActivityRoundResult(round = s.round, correct = correct, answer = answer, by = d.pickBy?.ifEmpty { null })))
                        }
                    }
                    is ActivityAction.Mark -> {
                        if (s.phase != ActivityPhases.REVEAL) null
                        else {
                            val prev = s.results.firstOrNull { it.round == s.round }
                            s.copy(data = d.copy(mark = action.correct), results = withResult(s.results, ActivityRoundResult(round = s.round, correct = action.correct, answer = prev?.answer ?: "", by = prev?.by?.ifEmpty { null })))
                        }
                    }
                    else -> null
                }
            }
            ActivityKinds.DICTATION -> {
                val item = spec.itemList[s.round]
                return when (action) {
                    ActivityAction.Ask -> if (s.phase != ActivityPhases.READY) null else s.copy(phase = ActivityPhases.PLAY)
                    ActivityAction.PlayAudio -> if (s.phase == ActivityPhases.READY) null else s.copy(data = d.copy(play = (d.play ?: 0) + 1))
                    is ActivityAction.Draft ->
                        if (s.phase != ActivityPhases.PLAY || d.submitted == true) null
                        else s.copy(data = d.copy(draft = action.text.take(MAX_DRAFT_CHARS)))
                    ActivityAction.Submit ->
                        if (s.phase != ActivityPhases.PLAY || d.submitted == true) null else s.copy(data = d.copy(submitted = true))
                    ActivityAction.Reveal -> {
                        if (s.phase != ActivityPhases.PLAY) null
                        else {
                            val draft = d.draft ?: ""
                            val correct = LessonAnswers.isHanziCorrect(draft, item.hanzi.orEmpty())
                            s.copy(phase = ActivityPhases.REVEAL, data = d.copy(submitted = true, mark = correct), results = withResult(s.results, ActivityRoundResult(round = s.round, correct = correct, answer = draft, by = s.roles.b)))
                        }
                    }
                    is ActivityAction.Mark ->
                        if (s.phase != ActivityPhases.REVEAL) null
                        else s.copy(data = d.copy(mark = action.correct), results = withResult(s.results, ActivityRoundResult(round = s.round, correct = action.correct, answer = d.draft ?: "", by = s.roles.b)))
                    else -> null
                }
            }
            else -> return null
        }
    }

    /**
     * `stepReview`: either person selects an item and plays its clips — `play` only ever goes up (select
     * keeps it), so each device plays when it sees it rise and never on a reload. Only the host marks; a
     * mark is the item's result (`answer` = status, `detail` = [comment]). Either person may finish.
     */
    private fun stepReview(s: ActivitySession, action: ActivityAction, host: Boolean): ActivitySession? {
        val d = s.data
        when (action) {
            ActivityAction.Finish -> return if (s.phase == ActivityPhases.DONE) null else s.copy(phase = ActivityPhases.DONE, data = ActivityRoundData(play = d.play ?: 0, clip = d.clip))
            ActivityAction.Restart -> return if (!host || s.phase != ActivityPhases.DONE) null else s.copy(phase = ActivityPhases.PLAY)
            else -> Unit
        }
        if (s.phase == ActivityPhases.DONE) return null
        val items = s.spec.itemList
        val item = items.getOrNull(s.round)
        return when (action) {
            is ActivityAction.Select ->
                if (action.index < 0 || action.index >= items.size || action.index == s.round) null else s.copy(round = action.index)
            is ActivityAction.PlayClip -> {
                val key = when (action.clip) { "recording" -> item?.recordingKey; "reference" -> item?.referenceKey; else -> null }
                // TS `if (!key)`: an empty key plays nothing.
                if (item == null || key.isNullOrEmpty()) null else s.copy(data = d.copy(play = (d.play ?: 0) + 1, clip = action.clip))
            }
            is ActivityAction.MarkReview -> {
                if (!host || item == null || (action.status != "listened" && action.status != "needs_work")) return null
                val comment = action.comment?.let { dev.jeromeswannack.chineselearning.lab.core.NoteSearch.jsTrim(it).take(MAX_REVIEW_COMMENT_CHARS) } ?: ""
                val prev = s.results.firstOrNull { it.round == s.round }
                if (prev != null && prev.answer == action.status && (prev.detail?.firstOrNull() ?: "") == comment) return null
                s.copy(results = withResult(s.results, ActivityRoundResult(round = s.round, correct = null, answer = action.status, detail = if (comment.isNotEmpty()) listOf(comment) else emptyList())))
            }
            else -> null
        }
    }

    /** `reviewMarkOf`: the mark made in this session for item [i] (null = none yet). */
    fun reviewMarkOf(s: ActivitySession, i: Int): ReviewMark? {
        val r = s.results.firstOrNull { it.round == i } ?: return null
        if (r.answer != "listened" && r.answer != "needs_work") return null
        return ReviewMark(r.answer, r.detail?.firstOrNull())
    }

    /**
     * Port of `reviewClipKey` (frontend ReviewView.tsx): the R2 key the last "play for both" was for —
     * [clip] `recording` / `reference` of item [round]; null when there is nothing to play.
     */
    fun reviewClipKey(spec: ActivitySpec, round: Int, clip: String?): String? {
        val it = spec.itemList.getOrNull(round) ?: return null
        return when (clip) {
            "recording" -> it.recordingKey
            "reference" -> it.referenceKey
            else -> null
        }?.takeIf { k -> k.isNotEmpty() }
    }

    /** JS `Number(s)` for the digit strings a quiz pick can hold. */
    private fun jsNumber(s: String): Double? = if (s.matches(Regex("[0-9]+"))) s.toDouble() else s.trim().toDoubleOrNull()

    /** `reduceActivity`: apply one action by [actor]. Null = refused, nothing changes. */
    fun reduce(s: ActivitySession, action: ActivityAction?, actor: String, now: Long): ActivitySession? {
        if (action == null) return null
        val next = step(s, action, actor, now) ?: return null
        return next.copy(v = s.v + 1, updatedAt = now)
    }

    // ------------------------------------------------------------------ score + summary

    data class Score(val correct: Int, val scored: Int)

    /** `scoreOf`. */
    fun scoreOf(results: List<ActivityRoundResult>): Score {
        val scored = results.filter { it.correct != null }
        return Score(scored.count { it.correct == true }, scored.size)
    }

    fun scoreOf(s: ActivitySession): Score = scoreOf(s.results)

    /** `byName`: "Jerome " — who answered, for a summary line ('' when not recorded). */
    private fun byName(s: ActivitySession, by: String?): String = if (!by.isNullOrEmpty() && !s.names[by].isNullOrEmpty()) "${s.names[by]} " else ""

    private fun mark(c: Boolean?) = when (c) { true -> " ✓"; false -> " ✗"; null -> "" }

    /** `activitySummary`: the readable record of a session. */
    fun summary(s: ActivitySession): ActivitySummary {
        val spec = s.spec
        val lines = ArrayList<String>()
        for (r in s.results) {
            if (r.skipped == true) {
                lines += "${roundTitle(spec, r.round)} — skipped"
                continue
            }
            when (spec.kind) {
                ActivityKinds.DESCRIBE -> {
                    val it = spec.itemList[r.round]
                    lines += "${it.emoji} ${it.hanzi} (${it.pinyin}, ${it.english}) — ${byName(s, r.by)}picked ${r.answer ?: "?"}${mark(r.correct)}"
                }
                ActivityKinds.INFO_GAP -> {
                    lines += r.detail.orEmpty()
                    lines += "Filled in correctly: ${r.answer ?: ""}"
                }
                ActivityKinds.ROLEPLAY -> {
                    val l = spec.lineList[r.round]
                    lines += "${spec.speakers?.of(l.speaker) ?: "undefined"} (${s.names[s.roles.of(l.speaker)] ?: l.speaker}): ${l.hanzi}"
                }
                ActivityKinds.BUILD -> {
                    val it = spec.itemList[r.round]
                    lines += "${it.tiles.orEmpty().joinToString("")} (${it.english}) — built ${r.answer.orEmpty().ifEmpty { "(nothing)" }}${mark(r.correct)}"
                }
                ActivityKinds.QUIZ -> {
                    val q = spec.questionList[r.round]
                    val heard = if (!q.audio.isNullOrEmpty()) " [heard: ${q.audio}]" else ""
                    val ans = if (r.correct == true) "" else " (answer: ${q.options.getOrNull(q.answer) ?: "undefined"})"
                    lines += "${q.prompt.ifEmpty { "🔊" }}$heard — picked ${r.answer.orEmpty().ifEmpty { "(nothing)" }}${mark(r.correct)}$ans"
                }
                ActivityKinds.DICTATION -> {
                    val it = spec.itemList[r.round]
                    lines += "${it.hanzi} (${it.pinyin}, ${it.english}) — wrote ${r.answer.orEmpty().ifEmpty { "(nothing)" }}${mark(r.correct)}"
                }
                ActivityKinds.REVIEW -> {
                    val it = spec.itemList[r.round]
                    val labels = it.labels.orEmpty()
                    val why = if (labels.isNotEmpty()) " [${labels.joinToString("; ")}]" else ""
                    val verdict = if (r.answer == "needs_work") "needs work" else "listened"
                    val note = r.detail?.firstOrNull()?.takeIf { c -> c.isNotEmpty() }?.let { c -> ": $c" } ?: ""
                    lines += "${it.hanzi} (${it.pinyin}, ${it.english})$why — $verdict$note"
                }
                ActivityKinds.ARRANGE -> {
                    lines += "${roundTitle(spec, r.round)}: ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} in the right place"
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.BOOKING -> {
                    lines += "${roundTitle(spec, r.round)}: ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} booked right"
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.NUMBERS -> {
                    lines += Numbers.roundLine(r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.ERRAND -> {
                    lines += "${roundTitle(spec, r.round)}: ${r.itemsRight ?: 0}/${r.itemsTotal ?: 0} right"
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.HAGGLE -> {
                    lines += Haggle.roundLine(spec, r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.BILL -> {
                    lines += PayBill.roundLine(spec, r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.SCENARIO -> {
                    lines += Scenarios.roundLine(spec, r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.SHOWME -> {
                    lines += ShowMe.roundLine(spec, r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.TWENTY -> {
                    lines += Twenty.roundLine(spec, r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.SHOP -> {
                    lines += Shop.roundLine(spec, r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.DRAW -> {
                    lines += Draw.roundLine(spec, r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.GEOGRAPHY -> {
                    lines += GeographyCall.roundLine(r)
                    lines += r.detail.orEmpty()
                }
                ActivityKinds.MEET -> {
                    lines += LetsMeet.roundLine(spec, r)
                    lines += r.detail.orEmpty()
                }
            }
        }
        val sc = scoreOf(s)
        return ActivitySummary(
            activityId = spec.id,
            kind = spec.kind,
            title = spec.title,
            played = s.results.count { it.skipped != true },
            scored = sc.scored,
            correct = sc.correct,
            totalRounds = totalRounds(spec),
            finished = s.phase == ActivityPhases.DONE,
            roles = listOf("a", "b").map { "$it: ${roleLabel(s, it)}" },
            lines = lines,
            arrange = if (spec.kind == ActivityKinds.ARRANGE) ArrangeRoom.summary(spec, s.results) else null,
            booking = if (spec.kind == ActivityKinds.BOOKING) BookByPhone.summary(spec, s.results) else null,
            numbers = if (spec.kind == ActivityKinds.NUMBERS) Numbers.summary(s.results) else null,
            errand = if (spec.kind == ActivityKinds.ERRAND) Errands.summary(spec, s.results) else null,
            haggle = if (spec.kind == ActivityKinds.HAGGLE) Haggle.summary(spec, s.results) else null,
            bill = if (spec.kind == ActivityKinds.BILL) PayBill.summary(spec, s.results) else null,
            scenario = if (spec.kind == ActivityKinds.SCENARIO) Scenarios.summary(spec, s.results).let { sum ->
                val lost = if (s.chineseOnly == true) CallGames.englishStarsLost(spec.kind, s.results, s.english.orEmpty()) else 0
                if (lost > 0) sum.copy(stars = Math.max(0, sum.stars - lost)) else sum
            } else null,
            showme = if (spec.kind == ActivityKinds.SHOWME) ShowMe.summary(spec, s.results) else null,
            twenty = if (spec.kind == ActivityKinds.TWENTY) Twenty.summary(spec, s.results) else null,
            shop = if (spec.kind == ActivityKinds.SHOP) Shop.summary(s.results) else null,
            draw = if (spec.kind == ActivityKinds.DRAW) Draw.summary(spec, s.results) else null,
            meet = if (spec.kind == ActivityKinds.MEET) LetsMeet.summary(s.results) else null,
            english = if (s.chineseOnly == true) englishSummary(s) else null,
        )
    }

    /** `englishSummary`. */
    private fun englishSummary(s: ActivitySession): EnglishSummary {
        val all = s.english.orEmpty()
        val kept = all.filter { it.dismissedBy.isNullOrEmpty() }
        return EnglishSummary(
            flags = kept.size,
            dismissed = all.size - kept.size,
            starsLost = CallGames.englishStarsLost(s.spec.kind, s.results, all),
            lines = kept.map { "Round ${it.round + 1} · ${s.names[it.by] ?: "Someone"}: “${it.text}”" },
        )
    }

    /** `roundTitle`: a short name for round [i]. */
    fun roundTitle(spec: ActivitySpec, i: Int): String = when (spec.kind) {
        ActivityKinds.DESCRIBE -> spec.itemList.getOrNull(i)?.hanzi ?: "Round ${i + 1}"
        ActivityKinds.INFO_GAP -> spec.title
        ActivityKinds.ROLEPLAY -> spec.lineList.getOrNull(i)?.hanzi ?: "Line ${i + 1}"
        ActivityKinds.BUILD -> spec.itemList.getOrNull(i)?.tiles?.joinToString("") ?: "Sentence ${i + 1}"
        ActivityKinds.QUIZ -> spec.questionList.getOrNull(i)?.prompt?.ifEmpty { null } ?: "Question ${i + 1}"
        ActivityKinds.DICTATION -> spec.itemList.getOrNull(i)?.hanzi ?: "Word ${i + 1}"
        ActivityKinds.REVIEW -> spec.itemList.getOrNull(i)?.hanzi ?: "Item ${i + 1}"
        ActivityKinds.ARRANGE -> spec.rounds?.getOrNull(i)?.title ?: "Round ${i + 1}"
        ActivityKinds.BOOKING -> spec.calls?.getOrNull(i)?.let { "${it.titleZh} ${it.title}" } ?: "Call ${i + 1}"
        ActivityKinds.NUMBERS -> "Round ${i + 1}"
        ActivityKinds.ERRAND -> spec.tasks?.getOrNull(i)?.let { "${it.titleZh} ${it.title}" } ?: "Task ${i + 1}"
        ActivityKinds.HAGGLE -> spec.goods.orEmpty().getOrNull(i)?.let { "${it.emoji} ${it.item.hanzi}" } ?: "Round ${i + 1}"
        ActivityKinds.BILL -> spec.situations.orEmpty().getOrNull(i)?.let { "${it.emoji} ${it.title.hanzi}" } ?: "Round ${i + 1}"
        ActivityKinds.SCENARIO -> "${spec.emoji ?: "undefined"} Round ${i + 1}"
        ActivityKinds.SHOWME -> spec.levels.orEmpty().getOrNull(i)?.let { "${spec.emoji ?: "undefined"} ${it.title.hanzi}" } ?: "Level ${i + 1}"
        ActivityKinds.TWENTY -> "${spec.emoji ?: "undefined"} Secret ${i + 1}"
        ActivityKinds.SHOP -> spec.lists.orEmpty().getOrNull(i)?.let { "${spec.emoji ?: "undefined"} ${it.title.hanzi}" } ?: "Trip ${i + 1}"
        ActivityKinds.DRAW -> spec.scenes.orEmpty().getOrNull(i)?.let { "${spec.emoji ?: "undefined"} ${it.title.hanzi}" } ?: "Scene ${i + 1}"
        ActivityKinds.MEET -> spec.meetLevels.orEmpty().getOrNull(i)?.let { "${spec.emoji ?: "undefined"} ${it.title.hanzi}" } ?: "Level ${i + 1}"
        ActivityKinds.GEOGRAPHY -> "${spec.emoji ?: "undefined"} Round ${i + 1}"
        else -> "Round ${i + 1}"
    }

    // ------------------------------------------------------------------ role badges

    /** `roleBadge`: the big "what I do" badge for a role: "You describe" / "You guess", "You ask" / "You answer"… */
    fun roleBadge(spec: ActivitySpec, role: String): String = when (spec.kind) {
        ActivityKinds.DESCRIBE -> if (role == "a") "You describe" else "You guess"
        ActivityKinds.QUIZ -> if (role == "a") "You ask" else "You answer"
        ActivityKinds.DICTATION -> if (role == "a") "You read out" else "You write"
        ActivityKinds.ROLEPLAY -> "You’re the ${spec.speakers?.of(role) ?: "undefined"}"
        ActivityKinds.INFO_GAP, ActivityKinds.BUILD -> "You: ${spec.roleNames.of(role)}"
        ActivityKinds.REVIEW -> if (role == "a") "You mark" else "You listen"
        ActivityKinds.ARRANGE -> if (role == "a") "You arrange" else "You guide"
        ActivityKinds.BOOKING -> if (role == "a") "You call to book" else "You take the booking"
        ActivityKinds.NUMBERS -> if (role == "a") "You type" else "You read out"
        ActivityKinds.ERRAND -> spec.badges?.of(role) ?: "undefined"
        ActivityKinds.HAGGLE -> if (role == "a") "You’re buying" else "You’re selling"
        ActivityKinds.BILL -> if (role == "a") "You try to pay" else "You’re the friend"
        ActivityKinds.SCENARIO -> "You’re the ${spec.roles?.of(role)?.english?.lowercase() ?: "undefined"}"
        ActivityKinds.SHOWME -> if (role == "a") "You listen and do it" else "You read it out"
        ActivityKinds.TWENTY -> if (role == "a") "You ask and guess" else "You keep the secret"
        ActivityKinds.SHOP -> if (role == "a") "You’re shopping" else "You run the shop"
        ActivityKinds.DRAW -> if (role == "a") "You describe" else "You draw"
        ActivityKinds.MEET -> if (role == "a") "You invite your friend" else "You’re the friend"
        ActivityKinds.GEOGRAPHY -> if (role == "a") "You name the places" else "You guide and give clues"
        else -> "You: ${spec.roleNames.of(role)}"
    }

    /** `rolesSwappedNotice`: said once on each side when the host swaps roles: "Roles swapped — now you guess". */
    fun rolesSwappedNotice(spec: ActivitySpec, role: String): String {
        val badge = roleBadge(spec, role)
        return "Roles swapped — now ${badge.take(1).lowercase()}${badge.drop(1)}"
    }

    // ------------------------------------------------------------------ words you needed

    /** `NeededWord`: [kind] "target" (the round's answer) or "hint" (a word the describer could use). */
    data class NeededWord(val hanzi: String, val pinyin: String, val english: String, val kind: String, val round: Int)

    /**
     * `wordsYouNeeded`: the words a describe round needed — its answer, then its hint words (reading
     * and meaning from the glossary, "" when none) — for "+ Add as card". [round] = one round; null =
     * every round played so far (not skipped), as on the summary. Each hanzi once.
     */
    fun wordsYouNeeded(s: ActivitySession, round: Int? = null): List<NeededWord> {
        val spec = s.spec
        if (spec.kind != ActivityKinds.DESCRIBE) return emptyList()
        val rounds = if (round != null) listOf(round) else s.results.filter { it.skipped != true }.map { it.round }
        val out = ArrayList<NeededWord>()
        val seen = HashSet<String>()
        fun add(w: NeededWord) {
            if (w.hanzi.isEmpty() || !seen.add(w.hanzi)) return
            out += w
        }
        for (r in rounds) {
            val it = spec.itemList.getOrNull(r) ?: continue
            add(NeededWord(it.hanzi.orEmpty(), it.pinyin, it.english, "target", r))
            for (h in it.hints.orEmpty()) {
                val g = spec.glossary?.firstOrNull { x -> x.hanzi == h }
                add(NeededWord(h, g?.pinyin ?: "", g?.english ?: "", "hint", r))
            }
        }
        return out
    }

    // ------------------------------------------------------------------ catalogue

    /** `findActivity`. */
    fun find(id: String): ActivitySpec? = ActivityCatalogue.ALL.firstOrNull { it.id == id }

    /** `ACTIVITY_KIND_INFO`. */
    val KIND_INFO: Map<String, ActivityKindInfo> = linkedMapOf(
        ActivityKinds.DESCRIBE to ActivityKindInfo("🎯", "Describe & guess", "One describes, one guesses"),
        ActivityKinds.INFO_GAP to ActivityKindInfo("🧩", "Information gap", "Each sees half — ask to fill the rest"),
        ActivityKinds.ROLEPLAY to ActivityKindInfo("🎭", "Role-play", "Read a dialogue together, turn by turn"),
        ActivityKinds.BUILD to ActivityKindInfo("🧱", "Sentence building", "Put the words in order together"),
        ActivityKinds.QUIZ to ActivityKindInfo("❓", "Quick quiz", "Tutor asks, student answers live"),
        ActivityKinds.DICTATION to ActivityKindInfo("✍️", "Dictation", "Tutor says it, student writes it"),
        ActivityKinds.REVIEW to ActivityKindInfo("🎧", "Review together", "Recordings and flagged cards — both hear them"),
        ActivityKinds.ARRANGE to ActivityKindInfo("🛋️", "Arrange the room", "Tutor guides in Chinese, student puts things in place"),
        ActivityKinds.DIRECTIONS to ActivityKindInfo("🧭", "Directions (city walk)", "One walks a 3D city, the other has the map and guides in Chinese"),
        ActivityKinds.BOOKING to ActivityKindInfo("📞", "Book by phone", "One calls to book, the other takes the booking on the console"),
        ActivityKinds.NUMBERS to ActivityKindInfo("🔢", "Numbers", "One reads numbers out, the other types them — 2 minutes"),
        ActivityKinds.ERRAND to ActivityKindInfo("🚕", "Real-life errands", "Call a Didi, check into a hotel — a task card in English, a console in Chinese"),
        ActivityKinds.HAGGLE to ActivityKindInfo("💰", "Haggling", "One buys with an aim and a tactic, the other sells with a secret lowest price"),
        ActivityKinds.BILL to ActivityKindInfo("🧾", "Fight to pay the bill", "Strategies in English, say them in Chinese — the friend has a stance"),
        ActivityKinds.SCENARIO to ActivityKindInfo("🎬", "Everyday situations", "A secret card each — ask for what you need, note it down, ✓ Check"),
        ActivityKinds.SHOWME to ActivityKindInfo("👉", "Show me", "One reads things to find or do in Chinese, the other only listens and does them"),
        ActivityKinds.TWENTY to ActivityKindInfo("❓", "Twenty questions", "One keeps a secret, the other asks yes / no questions in Chinese to guess it"),
        ActivityKinds.SHOP to ActivityKindInfo("🛒", "Shopkeeper", "One prices the real things around you in Chinese, the other shops from a list within a budget and haggles"),
        ActivityKinds.DRAW to ActivityKindInfo("✏️", "Draw what I say", "One describes a picture in Chinese, the other draws it — then compare"),
        ActivityKinds.MEET to ActivityKindInfo("📍", "Let’s meet", "One invites with a plan card, the other checks the diary, negotiates and writes the plan down"),
        ActivityKinds.MAHJONG to ActivityKindInfo("🀄", "Mahjong", "Play mahjong together — 2 hands, or 4 with two each"),
        ActivityKinds.GEOGRAPHY to ActivityKindInfo("🗺️", "China map", "Name the provinces, a province’s cities or a place’s basics — the tutor highlights places and picks clues"),
    )

    /** `validateActivitySpec`: problems with a spec (empty = fine). */
    fun validate(spec: ActivitySpec): List<String> {
        val p = ArrayList<String>()
        if (spec.id.isEmpty() || spec.title.isEmpty()) p += "id and title are required"
        if (spec.tutorRole != "a" && spec.tutorRole != "b") p += "tutor_role must be a or b"
        when (spec.kind) {
            ActivityKinds.DESCRIBE -> {
                if (spec.itemList.size < 4) p += "describe needs at least 4 items (four options a round)"
                if (spec.itemList.map { it.hanzi }.toSet().size != spec.itemList.size) p += "describe items must differ"
                for (d in spec.distractors.orEmpty()) if (spec.itemList.any { it.hanzi == d.hanzi }) p += "distractor ${d.hanzi} is also an item"
                spec.glossary?.let { glossary ->
                    for (it in spec.itemList) for (h in it.hints.orEmpty()) if (glossary.none { g -> g.hanzi == h }) p += "hint $h has no glossary entry"
                }
            }
            ActivityKinds.INFO_GAP -> {
                val hanzi = spec.choices.orEmpty().map { it.hanzi }.toSet()
                spec.rowList.forEachIndexed { ri, r ->
                    if (r.cells.size != spec.columns.orEmpty().size) p += "row ${ri + 1} needs one cell per column"
                    r.cells.forEach { c -> if (c.value !in hanzi) p += "\"${c.value}\" is not among the choices" }
                }
            }
            ActivityKinds.ROLEPLAY -> if (spec.lineList.isEmpty()) p += "a dialogue needs lines"
            ActivityKinds.BUILD -> spec.itemList.forEachIndexed { i, it -> if (it.tiles.orEmpty().size < 2) p += "sentence ${i + 1} needs at least 2 tiles" }
            ActivityKinds.QUIZ -> spec.questionList.forEachIndexed { i, q ->
                if (q.options.size < 2) p += "question ${i + 1} needs 2+ options"
                if (q.answer < 0 || q.answer >= q.options.size) p += "question ${i + 1}: answer out of range"
                if (q.prompt.isEmpty() && q.audio.isNullOrEmpty()) p += "question ${i + 1} needs a prompt or audio"
            }
            ActivityKinds.DICTATION -> if (spec.itemList.isEmpty()) p += "dictation needs words"
            ActivityKinds.REVIEW -> if (spec.itemList.map { it.id }.toSet().size != spec.itemList.size) p += "review items must have different ids"
            ActivityKinds.ARRANGE -> p += ArrangeRoom.validate(spec)
            ActivityKinds.BOOKING -> p += BookByPhone.validate(spec)
            ActivityKinds.NUMBERS -> p += Numbers.validate(spec)
            ActivityKinds.ERRAND -> p += Errands.validate(spec)
            ActivityKinds.HAGGLE -> p += Haggle.validate(spec)
            ActivityKinds.BILL -> p += PayBill.validate(spec)
            ActivityKinds.SCENARIO -> p += Scenarios.validate(spec)
            ActivityKinds.SHOWME -> p += ShowMe.validate(spec)
            ActivityKinds.TWENTY -> p += Twenty.validate(spec)
            ActivityKinds.SHOP -> p += Shop.validate(spec)
            ActivityKinds.DRAW -> p += Draw.validate(spec)
            ActivityKinds.MEET -> p += LetsMeet.validate(spec)
            ActivityKinds.GEOGRAPHY -> p += GeographyCall.validate(spec)
        }
        return p
    }
}
