package dev.jeromeswannack.chineselearning.lab.ui.calls

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.sp
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityAction
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityItem
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivityKinds
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySpec
import dev.jeromeswannack.chineselearning.lab.core.calls.ReviewMark
import dev.jeromeswannack.chineselearning.lab.core.calls.ReviewWeak
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.CallConnection
import dev.jeromeswannack.chineselearning.lab.core.calls.CallPeer
import dev.jeromeswannack.chineselearning.lab.core.calls.PeerMediaState
import dev.jeromeswannack.chineselearning.lab.data.calls.RoomStatus
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.kit.LabCard
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * In-call activities: every kind from both sides (tutor = 王老师, student = Jerome), the picker,
 * the done screen, a solo call and the unfolded Fold. Sessions are made by the real engine.
 */
class CallActivityScreenshots : LabScreenshotTest() {
    private val fakeVideo: VideoSlot = { handle, _, _, _, onFrameSize, modifier -> FakeVideo(handle as String, onFrameSize, modifier) }

    @Composable
    private fun FakeVideo(handle: String, onFrameSize: (Int, Int) -> Unit, modifier: Modifier) {
        LaunchedEffect(handle) { onFrameSize(720, 960) }
        val colors = if (handle == "tutor") listOf(Color(0xFF7C9A92), Color(0xFF34495E)) else listOf(Color(0xFFE0B089), Color(0xFF8E5A3C))
        Box(modifier.background(Brush.verticalGradient(colors)), contentAlignment = Alignment.Center) {
            Text(if (handle == "tutor") "👩‍🏫" else "🧑", fontSize = 40.sp)
        }
    }

    private val T = CallsSamples.TUTOR
    private val S = CallsSamples.ME
    private val t0 = CallsSamples.T0
    private val nowMs = t0 + 22 * 60_000
    private val now = { nowMs }
    private val names = mapOf(T to "王老师", S to "Jerome Swannack")

    private fun start(id: String, solo: Boolean = false): ActivitySession = CallActivities.start(
        CallActivities.find(id)!!,
        CallActivities.StartOptions("sess-$id", T, T, if (solo) listOf(T) else listOf(T, S), names, t0),
    )
    private fun ActivitySession.by(actor: String, a: ActivityAction) = CallActivities.reduce(this, a, actor, t0 + 1_000) ?: error("refused $a by $actor")
    private fun ActivitySession.byRole(role: String, a: ActivityAction) = by(roles.of(role), a)

    /** The call as [me] sees it, with [activity] on the stage. */
    private fun state(me: String, activity: ActivitySession, solo: Boolean = false): CallState {
        val other = if (me == T) S else T
        val peer = CallPeer("c-other", other, names.getValue(other), null, PeerMediaState(mic = true, cam = true))
        return CallState(
            phase = CallPhase.LIVE, mediaReady = true, hasMic = true, hasCamera = true, localVideo = if (me == T) "tutor" else "me", recordSupported = true,
            startedAt = t0, roomStatus = RoomStatus.OPEN, myUserId = me,
            remote = if (solo) null else RemoteParticipant(peer, video = if (other == T) "tutor" else "me", connection = "connected", tile = CallConnection.TileStatus.LIVE),
            activity = activity,
        )
    }

    private fun info(me: String, seed: ActivityUiSeed = ActivityUiSeed()) =
        CallScreenInfo(otherName = if (me == T) "Jerome Swannack" else "王老师", myName = names.getValue(me), relationshipId = "r1", activitySeed = seed)

    private fun shot(name: String, me: String, s: ActivitySession, solo: Boolean = false, seed: ActivityUiSeed = ActivityUiSeed()) = shoot(name) {
        CallScreen(state(me, s, solo), info(me, seed), CallActions(), fakeVideo, now, layout = CallLayoutHolder().apply { setActivity(s.sessionId) })
    }

    // ---- describe & guess (A = the student describes, B = the tutor guesses)
    private val describe = start("describe-food-1")
    private val describeWrong = describe.byRole("b", ActivityAction.Pick(describe.data.options!!.first { it != "苹果" }))

    @Test fun describeStudent() = shot("lab-act-01-describe-student", S, describe)
    @Test fun describeTutor() = shot("lab-act-02-describe-tutor", T, describe)
    @Test fun describeReveal() = shot("lab-act-03-describe-reveal-student", S, describeWrong)

    /** The guesser's reveal: the eight options marked, the verdict by name, the words the round needed. */
    @Test fun describeRevealGuesser() = shot("lab-act-28-describe-reveal-guesser", T, describeWrong)

    /** Two rounds played (the describer pressed Next), then ended: "Words you needed" from every round. */
    private val describeDone = describeWrong.byRole("a", ActivityAction.Next).let { s -> s.byRole("b", ActivityAction.Pick(s.spec.itemList[s.round].hanzi!!)) }
        .byRole("a", ActivityAction.Next).by(S, ActivityAction.Finish)

    @Test fun describeDoneWords() = shot("lab-act-29-describe-done-words", S, describeDone)

    /** The tutor swapped roles: the student now guesses — the banner and the new badge. */
    @Test fun swapBanner() = shot("lab-act-30-swap-banner-student", S, describe.by(T, ActivityAction.SwapRoles), seed = ActivityUiSeed(swapNotice = true))

    // ---- information gap (tutor A, student B)
    private val gap = start("info-gap-weekend-1")
        .byRole("a", ActivityAction.Fill("0:1", "去超市"))
        .byRole("a", ActivityAction.Fill("1:0", "游泳"))
        .byRole("b", ActivityAction.Fill("0:0", "打篮球"))
    private val gapReveal = gap.byRole("b", ActivityAction.Fill("1:1", "学中文")).by(T, ActivityAction.Reveal)

    @Test fun infoGapTutor() = shot("lab-act-04-info-gap-tutor", T, gap)
    @Test fun infoGapStudent() = shot("lab-act-05-info-gap-student", S, gap)
    @Test fun infoGapReveal() = shot("lab-act-06-info-gap-reveal-student", S, gapReveal)

    // ---- role-play (tutor = 服务员 A)
    private val roleplay = start("roleplay-restaurant-1").let { s -> (0 until 3).fold(s) { acc, i -> acc.byRole(acc.spec.lineList[i].speaker, ActivityAction.LineDone) } }

    @Test fun roleplayStudent() = shot("lab-act-07-roleplay-student", S, roleplay)
    @Test fun roleplayTutor() = shot("lab-act-08-roleplay-tutor", T, roleplay.byRole("b", ActivityAction.LineDone))

    // ---- sentence building
    private val build = start("build-sentences-1").let { s -> s.by(S, ActivityAction.Place(0)).by(T, ActivityAction.Place(1)) }
    private val buildReveal = build.by(S, ActivityAction.Place(3)).by(S, ActivityAction.Place(2)).by(S, ActivityAction.Place(4)).by(T, ActivityAction.Reveal).by(T, ActivityAction.Said)

    @Test fun buildStudent() = shot("lab-act-09-build-student", S, build)
    @Test fun buildTutor() = shot("lab-act-10-build-tutor", T, build)
    @Test fun buildReveal() = shot("lab-act-11-build-reveal-student", S, buildReveal)

    // ---- quick quiz (tutor asks)
    private val quizMw = start("quiz-measure-words-1").by(T, ActivityAction.Ask).by(S, ActivityAction.Pick("1"))
    private val tones = start("quiz-tones-1")

    @Test fun quizTutorLivePick() = shot("lab-act-12-quiz-tutor", T, quizMw)
    @Test fun quizStudent() = shot("lab-act-13-quiz-student", S, quizMw)
    @Test fun quizTonesReadyTutor() = shot("lab-act-14-quiz-ready-tutor", T, tones)
    @Test fun quizTonesListenStudent() = shot("lab-act-15-quiz-listen-student", S, tones.by(T, ActivityAction.Ask))
    @Test fun quizRevealTutor() = shot("lab-act-16-quiz-reveal-tutor", T, quizMw.by(T, ActivityAction.Reveal))

    // ---- dictation (tutor reads, student writes)
    private val dictation = start("dictation-everyday-1").by(T, ActivityAction.Ask).by(S, ActivityAction.Draft("你号"))

    @Test fun dictationTutor() = shot("lab-act-17-dictation-tutor", T, dictation)
    @Test fun dictationStudent() = shot("lab-act-18-dictation-student", S, dictation)
    @Test fun dictationReadyTutor() = shot("lab-act-19-dictation-ready-tutor", T, start("dictation-everyday-1"))
    @Test fun dictationReveal() = shot("lab-act-20-dictation-reveal-student", S, dictation.by(T, ActivityAction.Reveal))

    // ---- done, solo, unfolded, picker
    private val done = (0 until 5).fold(start("quiz-measure-words-1")) { acc, i ->
        acc.by(T, ActivityAction.Ask).by(S, ActivityAction.Pick(if (i % 2 == 0) acc.spec.questionList[acc.round].answer.toString() else "3")).by(T, ActivityAction.Reveal).by(T, ActivityAction.Next)
    }.by(S, ActivityAction.Finish)

    @Test fun doneTutor() = shot("lab-act-21-done-tutor", T, done)
    @Test fun doneStudent() = shot("lab-act-22-done-student", S, done)
    @Test fun soloViewingAsB() = shot("lab-act-23-solo-viewing-as-b", T, start("describe-animals-1", solo = true), solo = true, seed = ActivityUiSeed(viewAs = "b"))

    @Config(qualifiers = UNFOLDED)
    @Test fun infoGapUnfolded() = shot("lab-act-24-info-gap-unfolded-tutor", T, gap)

    @Config(qualifiers = UNFOLDED)
    @Test fun describeUnfolded() = shot("lab-act-25-describe-unfolded-tutor", T, describe)

    /** ⋯ → 🎲 Activities (the sheet's content; the sheet itself is a dialog window). */
    @Test fun picker() = shoot("lab-act-26-picker") {
        LabCard { Column(Modifier.verticalScroll(rememberScrollState())) { ActivityPickerSheet(roleplay) {} } }
    }

    /** 🎲 The games menu with his bests: recently played, the categories' ★; then 吃饭 opened; then a search. */
    private val bests = listOf(
        dev.jeromeswannack.chineselearning.lab.core.calls.CallGames.GameBest("booking-restaurant", 2, 75, 3, 300),
        dev.jeromeswannack.chineselearning.lab.core.calls.CallGames.GameBest("bill-dinner", 3, 100, 1, 200),
        dev.jeromeswannack.chineselearning.lab.core.calls.CallGames.GameBest("errand-didi", 1, 50, 2, 100),
    ).associateBy { it.activityId }

    @Test fun gamesMenu() = shoot("lab-act-26b-games-menu") {
        LabCard { Column(Modifier.verticalScroll(rememberScrollState())) { ActivityPickerSheet(null, bests = bests) {} } }
    }

    @Test fun gamesMenuCategory() = shoot("lab-act-26c-games-category") {
        LabCard { Column(Modifier.verticalScroll(rememberScrollState())) { ActivityPickerSheet(null, bests = bests, initialCategory = "food") {} } }
    }

    @Test fun gamesMenuSearch() = shoot("lab-act-26d-games-search") {
        LabCard { Column(Modifier.verticalScroll(rememberScrollState())) { ActivityPickerSheet(null, bests = bests, initialQuery = "滴滴") {} } }
    }

    @Test fun moreMenu() = shoot("lab-act-27-more-menu") {
        LabCard { Column { CallMoreMenu(state(S, describe), info(S), CallActions(), close = {}) } }
    }

    // ---- review together (built per call by the room: the "Needs your ear" queue, flags, needs-work marks)
    private fun reviewItem(id: String, hanzi: String, pinyin: String, english: String, source: String = "recording", labels: List<String>, transcript: String? = null,
                           weak: List<ReviewWeak> = emptyList(), flag: String? = null, mark: ReviewMark? = null, rec: Boolean = true, ref: Boolean = true) = ActivityItem(
        id = id, source = source, eventId = id.takeIf { source != "flag" }, flagId = id.takeIf { source == "flag" }, noteId = "n-$id", hanzi = hanzi, pinyin = pinyin, english = english,
        recordingKey = if (rec) "recordings/$id.webm" else null, referenceKey = if (ref) "generated/$id.mp3" else null, labels = labels, transcript = transcript,
        weak = weak, flagMessage = flag, mark = mark, recordedAt = "2026-10-04T09:12:00Z",
    )
    private val reviewSpec = ActivitySpec(
        id = CallActivities.REVIEW_ACTIVITY_ID, kind = ActivityKinds.REVIEW, title = "Review together", titleZh = "一起听", level = "beginner", topic = "pronunciation",
        summary = "4 to go through", roleNames = dev.jeromeswannack.chineselearning.lab.core.calls.RolePair("Tutor", "Student"), tutorRole = "a",
        items = listOf(
            reviewItem("e1", "银行", "yínháng", "bank", labels = listOf("Heard: 音行", "Sounded off: 银 (tone)"), transcript = "音行", weak = listOf(ReviewWeak("银", "tone"))),
            reviewItem("f1", "已经", "yǐjīng", "already", source = "flag", labels = listOf("Flagged"), flag = "Is the tone on 已 right? It sounds like yí to me", rec = false),
            reviewItem("e2", "十四", "shísì", "fourteen", source = "needs_work", labels = listOf("Needs work since 2 Oct"), transcript = "四十", weak = listOf(ReviewWeak("十", "sound"), ReviewWeak("四", "sound")), mark = ReviewMark("needs_work", "shí, not sì — tongue back")),
            reviewItem("e3", "买东西", "mǎi dōngxi", "to go shopping", labels = listOf("Rated Again"), ref = false),
        ),
    )
    private val review = CallActivities.start(reviewSpec, CallActivities.StartOptions("sess-review", S, T, listOf(S, T), names, t0))
        .by(S, ActivityAction.PlayClip("recording"))
        .by(T, ActivityAction.MarkReview("needs_work", "Second tone on 银: yín"))

    @Test fun reviewTutor() = shot("lab-act-28-review-tutor", T, review)
    @Test fun reviewStudent() = shot("lab-act-29-review-student", S, review)
    @Test fun reviewFlagStudent() = shot("lab-act-30-review-flag-student", S, review.by(S, ActivityAction.Select(1)))
    @Test fun reviewEmpty() = shot("lab-act-31-review-empty-tutor", T, CallActivities.start(reviewSpec.copy(items = emptyList()), CallActivities.StartOptions("sess-review-0", T, T, listOf(T, S), names, t0)))

    @Config(qualifiers = UNFOLDED)
    @Test fun reviewUnfolded() = shot("lab-act-32-review-unfolded-tutor", T, review.by(T, ActivityAction.Select(2)))

    @Test fun reviewDone() = shot("lab-act-33-review-done-student", S, review.by(T, ActivityAction.Select(2)).by(T, ActivityAction.MarkReview("listened", "Much better")).by(S, ActivityAction.Finish))

    // ---- arrange the room (摆一摆): the student arranges (A), the tutor guides (B)
    private val arrange = start("arrange-bedroom-1")
        .byRole("a", ActivityAction.ArrangeMove("book", 84.0, 30.0))
        .byRole("a", ActivityAction.ArrangeMove("lamp", 31.0, 11.0))
        .byRole("a", ActivityAction.ArrangeMove("cup", 22.0, 58.0))
    private val arrangeChecked = arrange.byRole("b", ActivityAction.Reveal)

    @Test fun arrangeArranger() = shot("lab-act-40-arrange-arranger-student", S, arrange)
    @Test fun arrangeGuide() = shot("lab-act-41-arrange-guide-tutor", T, arrange)

    @Config(qualifiers = TALL)
    @Test fun arrangeGuideTall() = shot("lab-act-42-arrange-guide-tutor-whole", T, arrange)

    @Config(qualifiers = TALL)
    @Test fun arrangeCheckArranger() = shot("lab-act-43-arrange-check-student", S, arrangeChecked)

    @Config(qualifiers = TALL)
    @Test fun arrangeCheckGuide() = shot("lab-act-44-arrange-check-tutor", T, arrangeChecked)

    /** A solo test call: both sides at once, side by side on the unfolded Fold. */
    @Config(qualifiers = UNFOLDED)
    @Test fun arrangeSoloUnfolded() = shot(
        "lab-act-45-arrange-solo-unfolded", T,
        start("arrange-market-1", solo = true).by(T, ActivityAction.ArrangeMove("bananas", 50.0, 8.0)).by(T, ActivityAction.ArrangeMove("watermelon", 16.0, 29.0)),
        solo = true,
    )

    // ---- the newer scenes: a slanting sofa + two identical chairs swapped (still right), cars pointing a way
    private val living = start("arrange-living-room-1")
        .byRole("b", ActivityAction.Reveal).byRole("b", ActivityAction.Next)
        .byRole("b", ActivityAction.Reveal).byRole("b", ActivityAction.Next)
        .byRole("a", ActivityAction.ArrangeMove("sofa", 17.0, 55.0, 45.0))
        .byRole("a", ActivityAction.ArrangeMove("chair2", 28.0, 34.0, 90.0))
        .byRole("a", ActivityAction.ArrangeMove("chair1", 72.0, 34.0, 270.0))
        .byRole("a", ActivityAction.ArrangeMove("dog", 60.0, 60.0))

    @Config(qualifiers = TALL)
    @Test fun arrangeLivingRoomChecked() = shot("lab-act-46-arrange-living-room-check-tutor", T, living.byRole("b", ActivityAction.Reveal))

    @Test fun arrangeStreetArranger() = shot(
        "lab-act-47-arrange-street-arranger-student", S,
        start("arrange-street-1").byRole("b", ActivityAction.Reveal).byRole("b", ActivityAction.Next)
            .byRole("a", ActivityAction.ArrangeMove("bus", 54.0, 58.0))
            .byRole("a", ActivityAction.ArrangeMove("taxi1", 72.0, 34.0, 270.0)),
    )

    @Config(qualifiers = UNFOLDED)
    @Test fun arrangeBookcaseSoloUnfolded() = shot(
        "lab-act-48-arrange-bookcase-solo-unfolded", T,
        start("arrange-bookcase-1", solo = true).by(T, ActivityAction.Reveal).by(T, ActivityAction.Next)
            .by(T, ActivityAction.ArrangeMove("red_book", 12.0, 39.0)).by(T, ActivityAction.ArrangeMove("yellow_book", 62.0, 44.0, 90.0)),
        solo = true,
    )

    /** On a phone: tap a thing in the tray (it lifts), then tap its spot — the shoes are lifted, two things already placed. */
    @Test fun arrangeTraySelected() = shot(
        "lab-act-49-arrange-tray-selected-student", S,
        start("arrange-bedroom-1").byRole("a", ActivityAction.ArrangeMove("lamp", 31.0, 11.0)).byRole("a", ActivityAction.ArrangeMove("book", 84.0, 30.0)),
        seed = ActivityUiSeed(arrangeSelected = "shoes"),
    )

    // ---- 📞 book by phone (打电话预订): the student calls (A), the tutor takes the booking (B)
    /** The second call (seven details), the staff's form filled from the card — the first choice, or the alternative when it is full; the phone one digit off. */
    private fun bookingFilled(base: ActivitySession, wrongPhone: Boolean = true): ActivitySession {
        val deal = dev.jeromeswannack.chineselearning.lab.core.calls.BookByPhone.dealOf(base)!!
        val first = deal.wants.associate { it.field to it.ok[0] }
        val full = dev.jeromeswannack.chineselearning.lab.core.calls.BookByPhone.checks(base.spec, deal, first).filter { it.verdict == "full" }.map { it.field }.toSet()
        var s = base
        for (w in deal.wants) {
            var v = if (w.field in full) w.ok[1] else w.ok[0]
            if (w.field == "surname") v += "先生"
            if (w.field == "phone" && wrongPhone) v = v.dropLast(1) + ((v.last() - '0' + 1) % 10)
            s = s.byRole("b", ActivityAction.BookingSet(w.field, v))
        }
        return s
    }
    private val booking = start("booking-restaurant").byRole("b", ActivityAction.Skip)
    private val bookingChecked = bookingFilled(booking).byRole("b", ActivityAction.Reveal)

    @Test fun bookingCaller() = shot("lab-act-50-booking-caller-student", S, booking)
    @Test fun bookingStaff() = shot("lab-act-51-booking-staff-tutor", T, bookingFilled(booking))

    @Config(qualifiers = TALL)
    @Test fun bookingStaffTall() = shot("lab-act-52-booking-staff-tutor-whole", T, bookingFilled(booking))

    @Config(qualifiers = TALL)
    @Test fun bookingCheckCaller() = shot("lab-act-53-booking-check-student", S, bookingChecked)

    /** A solo test call (the hotel): the card and the console side by side on the unfolded Fold. */
    @Config(qualifiers = UNFOLDED)
    @Test fun bookingSoloUnfolded() = shot("lab-act-54-booking-solo-unfolded", T, start("booking-hotel", solo = true), solo = true)

    // ---- 🔢 numbers (听数字): the tutor reads (B), the student types (A); the clock runs on real time here
    private val numT = System.currentTimeMillis()
    private fun ActivitySession.at(role: String, a: ActivityAction, dt: Long = 0) =
        CallActivities.reduce(this, a, roles.of(role), numT + dt) ?: error("refused $a")
    private val numbersReady = start("numbers")
    private val numbersPlay: ActivitySession by lazy {
        var s = numbersReady.at("a", ActivityAction.NumbersGo(120.0))
        s = s.at("a", ActivityAction.NumbersAnswer(dev.jeromeswannack.chineselearning.lab.core.calls.Numbers.itemAt(s, 0).shown), 9_000)
        s = s.at("a", ActivityAction.NumbersAnswer(dev.jeromeswannack.chineselearning.lab.core.calls.Numbers.itemAt(s, 1).answer), 14_000)
        s.at("a", ActivityAction.NumbersAnswer("3508"), 20_000)
    }
    private val numbersSummary: ActivitySession by lazy {
        numbersPlay.at("b", ActivityAction.NumbersSkip, 30_000)
            .at("a", ActivityAction.NumbersAnswer(dev.jeromeswannack.chineselearning.lab.core.calls.Numbers.itemAt(numbersPlay, 3).answer), 40_000)
            .at("a", ActivityAction.NumbersAnswer("12"), 50_000)
            .at("a", ActivityAction.NumbersEnd, 121_000)
    }

    @Test fun numbersReadyStudent() = shot("lab-act-60-numbers-ready-student", S, numbersReady)
    @Test fun numbersReaderTutor() = shot("lab-act-61-numbers-reader-tutor", T, numbersPlay)
    @Test fun numbersTyperStudent() = shot("lab-act-62-numbers-typer-student", S, numbersPlay)

    @Config(qualifiers = TALL)
    @Test fun numbersSummaryStudent() = shot("lab-act-63-numbers-summary-student", S, numbersSummary)

    /** A solo test call: the reader and the typer side by side on the unfolded Fold. */
    @Config(qualifiers = UNFOLDED)
    @Test fun numbersSoloUnfolded() = shot("lab-act-64-numbers-solo-unfolded", T, start("numbers", solo = true).at("a", ActivityAction.NumbersGo(120.0)), solo = true)

    // ---- 🚕 / 🏨 errands: the student (A) has the English card + his notes, the tutor (B) the console
    /** Both forms filled from the deal — one of the student's notes wrong (the colour / a digit). */
    private fun errandFilled(base: ActivitySession, oneWrong: Boolean = true): ActivitySession {
        val deal = dev.jeromeswannack.chineselearning.lab.core.calls.Errands.dealOf(base)!!
        var s = base
        for (f in deal.fields) {
            var v = f.want
            if (oneWrong && f.by == "a" && f.type == "choice") v = f.options.firstOrNull { it.id != f.want }?.id ?: v
            s = s.byRole(f.by, ActivityAction.ErrandSet(f.id, v))
        }
        return s
    }
    private val didi = start("errand-didi").byRole("b", ActivityAction.Skip)
    private val didiChecked = errandFilled(didi).byRole("a", ActivityAction.Reveal)
    private val hotelOut = start("errand-hotel").byRole("b", ActivityAction.Skip).byRole("b", ActivityAction.Skip).byRole("b", ActivityAction.Skip)

    @Test fun errandDidiStudent() = shot("lab-act-80-errand-didi-student", S, didi)

    @Config(qualifiers = TALL)
    @Test fun errandDidiTutorTall() = shot("lab-act-81-errand-didi-tutor-whole", T, didi)

    @Config(qualifiers = TALL)
    @Test fun errandDidiCheckStudent() = shot("lab-act-82-errand-didi-check-student", S, didiChecked)

    @Config(qualifiers = TALL)
    @Test fun errandHotelCheckoutTutor() = shot("lab-act-83-errand-hotel-checkout-tutor", T, errandFilled(hotelOut, oneWrong = false))

    /** A solo test call (the hotel, checking in): the card and the console side by side on the unfolded Fold. */
    @Config(qualifiers = UNFOLDED)
    @Test fun errandHotelSoloUnfolded() = shot("lab-act-84-errand-hotel-solo-unfolded", T, start("errand-hotel", solo = true), solo = true)

    // ---- 🎬 scenario games: the student (A) has the English-only card + his notes, the tutor (B) the Chinese console
    /** Both forms filled with the answers — one of the tutor's choices wrong. */
    private fun scenarioFilled(base: ActivitySession): ActivitySession {
        val deal = dev.jeromeswannack.chineselearning.lab.core.calls.Scenarios.dealOf(base)!!
        var s = base
        var wrong = false
        for (f in deal.round.fields) {
            var v = dev.jeromeswannack.chineselearning.lab.core.calls.Scenarios.answerIds(f).joinToString(",")
            if (!wrong && f.by == "b" && f.type == "choice") {
                v = f.options.orEmpty().firstOrNull { it.id != v }?.id ?: v
                wrong = true
            }
            s = s.byRole(f.by, ActivityAction.ScenarioSet(f.id, v))
        }
        return s
    }
    private val tea = start("sc-milk-tea")
    private val teaChecked = scenarioFilled(tea).byRole("a", ActivityAction.Reveal)

    @Test fun scenarioStudent() = shot("lab-act-90-scenario-student-en", S, tea)

    @Config(qualifiers = TALL)
    @Test fun scenarioTutorTall() = shot("lab-act-91-scenario-tutor-zh-whole", T, scenarioFilled(tea))

    @Config(qualifiers = TALL)
    @Test fun scenarioCheckStudent() = shot("lab-act-92-scenario-check-student", S, teaChecked)

    @Test fun scenarioDone() = shot("lab-act-93-scenario-done", S, teaChecked.by(T, ActivityAction.Finish))

    /** A solo test call: the card and the console side by side on the unfolded Fold. */
    @Config(qualifiers = UNFOLDED)
    @Test fun scenarioSoloUnfolded() = shot("lab-act-94-scenario-solo-unfolded", T, start("sc-milk-tea", solo = true), solo = true)

    // ---- 💰 haggling (讨价还价): the student buys (A), the tutor sells (B)
    private val haggle = start("haggle-night-market")
        .byRole("b", ActivityAction.HaggleOfferAct("b", 120.0))
        .byRole("a", ActivityAction.HaggleOfferAct("a", 40.0))
        .byRole("b", ActivityAction.HaggleOfferAct("b", 90.0))
    private val haggleDeal = haggle.byRole("a", ActivityAction.HaggleOfferAct("a", 55.0)).byRole("b", ActivityAction.HaggleOfferAct("b", 60.0)).byRole("a", ActivityAction.HaggleDeal)

    @Test fun haggleBuyer() = shot("lab-act-70-haggle-buyer-student", S, haggle)
    @Config(qualifiers = TALL)
    @Test fun haggleVendor() = shot("lab-act-71-haggle-vendor-tutor-whole", T, haggle)
    @Config(qualifiers = TALL)
    @Test fun haggleDealBuyer() = shot("lab-act-72-haggle-deal-student", S, haggleDeal)

    @Config(qualifiers = UNFOLDED)
    @Test fun haggleSoloUnfolded() = shot("lab-act-73-haggle-solo-unfolded", T, start("haggle-antiques", solo = true).byRole("b", ActivityAction.HaggleOfferAct("b", 260.0)), solo = true)

    // ---- 🧾 paying the bill (抢着买单): the student tries to pay (A), the tutor plays the friend (B)
    private val bill = start("bill-dinner").byRole("b", ActivityAction.BillTick("thanks", true))
    private val billEnded = bill.byRole("b", ActivityAction.BillTick("insist", true)).byRole("b", ActivityAction.BillEnd("a"))

    @Config(qualifiers = TALL)
    @Test fun billGuest() = shot("lab-act-74-bill-guest-student", S, bill)
    @Config(qualifiers = TALL)
    @Test fun billFriend() = shot("lab-act-75-bill-friend-tutor", T, bill)
    @Config(qualifiers = TALL)
    @Test fun billResult() = shot("lab-act-76-bill-result-student", S, billEnded)
    @Config(qualifiers = TALL)
    @Test fun billDone() = shot("lab-act-77-bill-done-student", S, billEnded.byRole("a", ActivityAction.Finish))

    // ---- 🇨🇳 Chinese only: English heard during the bill round (the student asked in English), the −1 ⭐, the menu switch
    private val billCn = CallActivities.start(CallActivities.find("bill-dinner")!!, CallActivities.StartOptions("sess-bill-cn", S, T, listOf(T, S), names, t0, chineseOnly = true))
        .byRole("a", ActivityAction.English("how do you say it's my treat", 6.0))
        .byRole("b", ActivityAction.BillTick("thanks", true))
    private val billCnEnded = billCn.byRole("b", ActivityAction.BillTick("insist", true)).byRole("b", ActivityAction.BillTick("grab", true))
        .byRole("b", ActivityAction.BillTick(CallActivities.find("bill-dinner")!!.situations!![0].strategies.first { it !in setOf("thanks", "insist", "grab") }, true))
        .byRole("b", ActivityAction.BillEnd("a"))

    @Config(qualifiers = TALL)
    @Test fun englishFlagPlaying() = shot("lab-act-95-english-flag-student", S, billCn)
    @Config(qualifiers = TALL)
    @Test fun englishFlagResult() = shot("lab-act-96-english-result-tutor", T, billCnEnded)
    @Test fun englishMenuSwitch() = shoot("lab-act-97-games-chinese-only") {
        LabCard { Column(Modifier.verticalScroll(rememberScrollState())) { ActivityPickerSheet(null, bests = bests, chineseOnly = true, onChineseOnly = {}) {} } }
    }

    // ---- 👉 show me (指一指): the tutor calls (B), the student only listens (A); the clock started 30 s before "now"
    private fun ActivitySession.atNow(role: String, a: ActivityAction, dt: Long) = CallActivities.reduce(this, a, roles.of(role), nowMs + dt) ?: error("refused $a")
    private val showMe = start("showme-beginner").atNow("b", ActivityAction.ShowMeGo, -30_000)
        .atNow("b", ActivityAction.ShowMeMark(true), -20_000).atNow("b", ActivityAction.ShowMeMark(false), -10_000)
    private val showMeEnded: ActivitySession by lazy {
        var s = showMe
        repeat(5) { s = s.atNow("b", ActivityAction.ShowMeMark(true), -5_000) }
        s
    }

    @Test fun showMeCaller() = shot("lab-act-98-showme-caller-tutor", T, showMe)
    @Test fun showMeDoer() = shot("lab-act-99-showme-doer-student", S, showMe)
    @Config(qualifiers = TALL)
    @Test fun showMeResult() = shot("lab-act-100-showme-result-student", S, showMeEnded)

    // ---- ❓ twenty questions (猜猜我是谁): the student guesses (A), the tutor keeps the secret (B)
    private val twenty = start("twenty-animals-things").byRole("b", ActivityAction.TwentyReply("yes")).byRole("b", ActivityAction.TwentyReply("no"))
        .byRole("b", ActivityAction.TwentyReply("maybe")).byRole("a", ActivityAction.TwentyGuess("飞机")).byRole("b", ActivityAction.TwentyReply("yes"))
    private val twentyGuessed = twenty.byRole("a", ActivityAction.TwentyGuess(dev.jeromeswannack.chineselearning.lab.core.calls.Twenty.secretOf(twenty)!!.hanzi))

    @Test fun twentyGuesser() = shot("lab-act-101-twenty-guesser-student", S, twenty)
    @Test fun twentyAnswerer() = shot("lab-act-102-twenty-answerer-tutor", T, twenty)
    @Test fun twentyResult() = shot("lab-act-103-twenty-guessed-student", S, twentyGuessed)

    // ---- 🛒 shopkeeper (卖东西): the student buys (A), the tutor sells (B)
    private val shop: ActivitySession by lazy {
        var s = start("shop-little-shop").byRole("b", ActivityAction.ShopItemAct("矿泉水", 5.0)).byRole("b", ActivityAction.ShopItemAct("饼干", 12.0))
        val water = s.data.items!!.first { it.name == "矿泉水" }.id
        val cookie = s.data.items!!.first { it.name == "饼干" }.id
        s = s.byRole("a", ActivityAction.ShopOffer(water, "a", 3.0)).byRole("b", ActivityAction.ShopOffer(water, "b", 4.0)).byRole("a", ActivityAction.ShopDeal(water))
        s.byRole("a", ActivityAction.ShopAssign(water, 0.0)).byRole("a", ActivityAction.ShopOffer(cookie, "a", 8.0))
    }

    @Config(qualifiers = TALL)
    @Test fun shopBuyer() = shot("lab-act-104-shop-buyer-student", S, shop)
    @Config(qualifiers = TALL)
    @Test fun shopSeller() = shot("lab-act-105-shop-seller-tutor", T, shop)

    // ---- ✏️ draw what I say (我说你画): the student describes (A), the tutor draws (B)
    private val draw = start("draw-things-places").byRole("b", ActivityAction.DrawStrokeAct(1.0, listOf(780.0, 60.0, 880.0, 80.0, 900.0, 180.0, 800.0, 200.0, 780.0, 60.0)))
        .byRole("b", ActivityAction.DrawStrokeAct(3.0, listOf(120.0, 520.0, 140.0, 640.0, 180.0, 700.0)))
    private val drawn = draw.byRole("a", ActivityAction.Reveal).byRole("a", ActivityAction.DrawTick("sun:what", true)).byRole("a", ActivityAction.DrawTick("sun:where", true))

    @Test fun drawDescriber() = shot("lab-act-106-draw-describer-student", S, draw)
    @Test fun drawDrawer() = shot("lab-act-107-draw-drawer-tutor", T, draw)
    @Config(qualifiers = TALL)
    @Test fun drawResult() = shot("lab-act-108-draw-result-student", S, drawn)

    // ---- 📍 let's meet (约个时间见面): the student invites (A), the tutor is the friend (B)
    private val LM = dev.jeromeswannack.chineselearning.lab.core.calls.LetsMeet
    private fun ActivitySession.write(form: Map<String, String>): ActivitySession {
        var s = this
        for ((f, v) in form) s = s.byRole("b", ActivityAction.BookingSet(f, v))
        return s
    }
    private val meet = start("meet-friend")
    /** Level 2 (always a diary clash): the friend writes the busy first suggestion — the ⚠ shows. */
    private val meetClash: ActivitySession by lazy {
        val s = meet.write(LM.solution(LM.dealOf(meet)!!)).byRole("b", ActivityAction.Reveal).byRole("b", ActivityAction.Next)
        val d = LM.dealOf(s)!!
        val first = d.combos.first()
        s.write(mapOf("day" to "${first.day}", "time" to first.times.first(), "place" to d.place))
    }
    /** …then picks the wrong spot and confirms: ✗ busy, ✗ spot, ✓ the rest. */
    private val meetChecked: ActivitySession by lazy {
        val d = LM.dealOf(meetClash)!!
        val other = LM.place(meetClash.spec, d.place)!!.spots.first { it.id != d.spot }.id
        meetClash.write(mapOf("spot" to other)).byRole("b", ActivityAction.Reveal)
    }

    @Test fun meetInviter() = shot("lab-act-110-meet-inviter-student", S, meet)
    @Config(qualifiers = TALL)
    @Test fun meetFriend() = shot("lab-act-111-meet-friend-tutor", T, meet.write(mapOf("day" to LM.solution(LM.dealOf(meet)!!).getValue("day"))))
    @Config(qualifiers = TALL)
    @Test fun meetClashFriend() = shot("lab-act-112-meet-clash-friend-tutor", T, meetClash)
    @Config(qualifiers = TALL)
    @Test fun meetResult() = shot("lab-act-113-meet-result-student", S, meetChecked)
    @Test fun meetMenu() = shoot("lab-act-114-meet-games-search") {
        LabCard { Column(Modifier.verticalScroll(rememberScrollState())) { ActivityPickerSheet(null, bests = bests, initialQuery = "见面") {} } }
    }

    // ---- 🗺️ China map (中国地图): the student names (A), the tutor guides (B). The student's shots use the room's
    // filtered view (GeographyCall.viewFor) — what his socket gets: the outline, never the name.
    private val geoPlaying: ActivitySession by lazy {
        start("china-map").byRole("a", ActivityAction.GeoPick("provinces", "china"))
            .byRole("a", ActivityAction.GeoAnswer("北京 上海 四川 浙江 江苏 重庆 新疆 西藏 山东"))
            .byRole("b", ActivityAction.GeoHintAct(id = "fujian"))
            .byRole("b", ActivityAction.GeoClueAct("char"))
            .byRole("b", ActivityAction.GeoClueAct("capital"))
            .byRole("b", ActivityAction.GeoClueAct("neighbours"))
    }
    private val geoFacts: ActivitySession by lazy {
        val claims = kotlinx.serialization.json.Json.parseToJsonElement(
            """[{"claim":"Its capital is Chengdu","quote":"省会是成都","verdict":"accurate","correction":null,"fact_id":"sichuan.capital"},
               {"claim":"Sichuan food is very spicy","quote":"川菜很辣","verdict":"accurate","correction":null,"fact_id":"sichuan.food"},
               {"claim":"It is in the northeast","quote":"在东北","verdict":"inaccurate","correction":"Sichuan is in the southwest.","fact_id":null}]""",
        )
        start("china-map").byRole("b", ActivityAction.GeoPick("facts", "sichuan"))
            .byRole("a", ActivityAction.GeoCheck("四川的省会是成都。川菜很辣。四川在东北。", claims))
    }

    @Test fun geoPick() = shot("lab-act-120-geo-pick-student", S, start("china-map"))
    @Config(qualifiers = TALL)
    @Test fun geoGuide() = shot("lab-act-121-geo-guide-tutor", T, geoPlaying)
    @Config(qualifiers = TALL)
    @Test fun geoNamer() = shot("lab-act-122-geo-namer-student", S, dev.jeromeswannack.chineselearning.lab.core.calls.GeographyCall.viewFor(geoPlaying, S))
    @Config(qualifiers = TALL)
    @Test fun geoFactsGuide() = shot("lab-act-123-geo-facts-tutor", T, geoFacts)
    @Config(qualifiers = TALL)
    @Test fun geoEnd() = shot("lab-act-124-geo-end-student", S, geoPlaying.byRole("a", ActivityAction.GeoEnd))

    private companion object {
        /** A tall phone, to see a whole tile in one picture. */
        const val TALL = "w412dp-h1900dp-xxhdpi"
    }
}
