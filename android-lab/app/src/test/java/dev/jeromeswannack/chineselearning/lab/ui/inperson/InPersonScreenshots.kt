package dev.jeromeswannack.chineselearning.lab.ui.inperson

import dev.jeromeswannack.chineselearning.lab.core.calls.ActivitySession
import dev.jeromeswannack.chineselearning.lab.core.calls.CallActivities
import dev.jeromeswannack.chineselearning.lab.core.calls.InPerson
import dev.jeromeswannack.chineselearning.lab.data.api.InPersonGameDto
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import kotlinx.serialization.json.Json
import org.junit.Test
import kotlin.test.assertEquals

/** 🤝 Games in person — the host's screens in the Lab app (docs/IN_PERSON_GAMES.md). Sessions are made by the real engine. */
class InPersonScreenshots : LabScreenshotTest() {
    private val t0 = 1_765_000_000_000L
    private val link = InPerson.guestLink("https://zh.example.com", "Qm9vay1hLXRhYmxlLWZvci10d28tYXQtc2V2ZW4tcG0")

    private fun session(id: String): ActivitySession {
        val s = CallActivities.start(
            CallActivities.find(id)!!,
            CallActivities.StartOptions("sess-$id", InPerson.GUEST, InPerson.GUEST, listOf(InPerson.HOST), mapOf(InPerson.HOST to "Jerome", InPerson.GUEST to "Li"), t0),
        )
        return s.copy(host = InPerson.HOST)
    }

    private val game = InPersonGameDto(
        id = "g1", activity_id = "booking-restaurant", kind = "booking", title = "Book a table by phone", title_zh = "打电话订位", emoji = "📞",
        status = "waiting", record = true, created_at = t0, expires_at = t0 + 4 * 3_600_000,
    )
    private val info = InPerson.GameInfo("booking-restaurant", "Book a table by phone", "打电话订位", "📞", "", "Restaurant staff", "Jerome", true)

    @Test fun roles() {
        val s = session("describe-food-1")
        // The guest takes the tutor's side; the learner hosts.
        assertEquals(InPerson.GUEST, s.roles.of(s.spec.tutorRole))
        assertEquals(InPerson.HOST, s.host)
    }

    @Test fun list() = shoot("lab-in-person-01-list") {
        InPersonListScreen(
            InPersonListUi(
                loading = false,
                games = listOf(
                    game.copy(id = "a", status = "ended", guest_name = "Li", best_stars = 3, has_audio = true),
                    InPersonGameDto(id = "b", title = "Describe & guess: food", emoji = "🎯", status = "ended", guest_name = "Wang", best_stars = 2, has_audio = true),
                ),
            ),
            InPersonListActions(),
        )
    }

    @Test fun setup() = shoot("lab-in-person-02-setup") {
        InPersonListScreen(InPersonListUi(loading = false), InPersonListActions(), initialChosen = "booking-restaurant")
    }

    @Test fun invite() = shoot("lab-in-person-03-invite-qr") {
        InPersonGameScreen(
            InPersonGameUi(game = game, info = info, link = link, connected = true, lobby = InPerson.Lobby(status = "waiting", guestHere = true, guestName = "Li", hostHere = true)),
            InPersonGameActions(),
        )
    }

    @Test fun playing() = shoot("lab-in-person-04-playing") {
        InPersonGameScreen(
            InPersonGameUi(
                game = game.copy(status = "playing"), info = info, link = link, connected = true,
                lobby = InPerson.Lobby(status = "playing", guestHere = true, guestReady = true, guestName = "Li", hostHere = true),
                session = session("booking-restaurant"), recording = true, recordingSince = t0,
            ),
            InPersonGameActions(),
            now = { t0 + 83_000 },
        )
    }

    /** 🇨🇳 Chinese only in person: a flag said by "someone", with the one-phone caveat and "That wasn't English". */
    @Test fun englishInPerson() = shoot("lab-in-person-06-english-caveat") {
        val base = CallActivities.start(
            CallActivities.find("bill-dinner")!!,
            CallActivities.StartOptions("sess-bill", InPerson.GUEST, InPerson.GUEST, listOf(InPerson.HOST), mapOf(InPerson.HOST to "Jerome", InPerson.GUEST to "Li"), t0, chineseOnly = true),
        )
        val s = base.copy(
            host = InPerson.HOST,
            names = base.names + (InPerson.SOMEONE to "someone"),
            english = listOf(dev.jeromeswannack.chineselearning.lab.core.calls.GameEnglishFlag("en3", 0, InPerson.SOMEONE, "how do you say my treat", 5, t0)),
        )
        InPersonGameScreen(
            InPersonGameUi(
                game = game.copy(status = "playing", activity_id = "bill-dinner", chinese_only = true), info = info, link = link, connected = true,
                lobby = InPerson.Lobby(status = "playing", guestHere = true, guestReady = true, guestName = "Li", hostHere = true),
                session = s, englishCheck = "listening",
            ),
            InPersonGameActions(),
            now = { t0 + 83_000 },
        )
    }

    @Test fun result() = shoot("lab-in-person-05-result") {
        val summary = Json.parseToJsonElement("""{"played":1,"scored":1,"correct":1,"total_rounds":2,"lines":["📞 Booked: 星期六 晚上七点 4位 — 6 / 7 details right"]}""")
        InPersonGameScreen(
            InPersonGameUi(game = game.copy(status = "ended", guest_name = "Li", best_stars = 2, summary = summary, has_audio = true), ended = true, canPlay = true),
            InPersonGameActions(),
        )
    }
}
