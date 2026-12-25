package dev.jeromeswannack.chineselearning.lab.ui.party

import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.jeromeswannack.chineselearning.lab.core.party.Party
import dev.jeromeswannack.chineselearning.lab.core.party.PartyAward
import dev.jeromeswannack.chineselearning.lab.core.party.PartyBetter
import dev.jeromeswannack.chineselearning.lab.core.party.PartyForbidden
import dev.jeromeswannack.chineselearning.lab.core.party.PartyGuess
import dev.jeromeswannack.chineselearning.lab.core.party.PartyHostInfo
import dev.jeromeswannack.chineselearning.lab.core.party.PartyPlayer
import dev.jeromeswannack.chineselearning.lab.core.party.PartyRemote
import dev.jeromeswannack.chineselearning.lab.core.party.PartyReveal
import dev.jeromeswannack.chineselearning.lab.core.party.PartySaid
import dev.jeromeswannack.chineselearning.lab.core.party.PartySecret
import dev.jeromeswannack.chineselearning.lab.core.party.PartySubs
import dev.jeromeswannack.chineselearning.lab.core.party.PartySubtitle
import dev.jeromeswannack.chineselearning.lab.core.party.PartyView
import dev.jeromeswannack.chineselearning.lab.core.party.PartyVote
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.theme.LabTheme
import com.github.takahirom.roborazzi.captureScreenRoboImage
import org.junit.Test
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

/** 🎉 Family party games — his screens in the Lab app (docs/PARTY_GAMES.md). */
class PartyScreenshots : LabScreenshotTest() {
    private val t0 = 1_798_200_000_000L
    private val link = Party.link("https://zh.example.com", "Qm9vay1hLXRhYmxlLWZvci10d28tYXQtc2V2ZW4tcG0")
    private val players = listOf(PartyPlayer("a", "Ana", "panda", 100), PartyPlayer("b", "Grandad", "fox", 145), PartyPlayer("c", "Zoe", "rabbit", 0, kids = true))
    private val base = PartyView(phase = "lobby", phaseAt = t0, game = "remote", round = 2, rounds = 6, host = PartyHostInfo("Jerome", 132), players = players)
    private val command = PartyReveal(
        game = "remote", round = 2, en = "Put a banana on your head.", emoji = "🍌🙆", zh = "把香蕉放在头上。", py = "Bǎ xiāngjiāo fàng zài tóu shàng.",
        hostPoints = 132, setter = "a", verdict = "yes", votes = listOf(PartyVote("a", "no"), PartyVote("b", "yes"), PartyVote("c", "yes")), ms = 16_000,
    )
    private val elephant = PartySecret("elephant", "🐘", "elephant", "大象", "dàxiàng", listOf(PartyForbidden("鼻子", "bízi", "nose")))
    private val lines = listOf(PartySubtitle(1, "this animal very big, live at Africa."), PartySubtitle(2, "it have four long-piece leg, ear also very big."))
    private val described = PartyReveal(
        game = "subs", round = 1, en = "elephant", emoji = "🐘", zh = "大象", py = "dàxiàng", hostPoints = 98, winner = "b", winnerPoints = 131, cheats = 1, ms = 28_000,
        funniest = listOf("it have four long-piece leg, ear also very big.", "it of 🚨 CHEATING very long."),
        said = listOf(PartySaid("这个动物很大，住在非洲。", ""), PartySaid("它有四条腿，耳朵也很大。", ""), PartySaid("它的鼻子很长。", "")),
        better = PartyBetter("It's a huge animal that lives in Africa, with big ears.", "这是一种生活在非洲的大动物，耳朵特别大。", "Zhè shì yì zhǒng shēnghuó zài Fēizhōu de dà dòngwù, ěrduo tèbié dà.", "Use 一种 to say what kind of thing it is."),
        betterState = "done",
    )

    private fun room(v: PartyView?, at: Long = t0, extra: PartyRoomUi.() -> PartyRoomUi = { this }): @androidx.compose.runtime.Composable () -> Unit =
        { PartyRoomScreen(PartyRoomUi(view = v, link = link).extra(), PartyRoomActions(), now = { at }) }

    @Test fun start() = shoot("lab-party-01-start") { PartyStartScreen(PartyStartUi(), {}, {}, {}) }
    @Test fun lobbyEmpty() {
        shoot("lab-party-02-lobby-empty", content = room(base.copy(game = null, players = emptyList())))
        compose.onNodeWithTag("party-start").assertIsNotEnabled()
    }
    @Test fun lobby() = shoot("lab-party-03-lobby", content = room(base.copy(game = null)))
    @Test fun plotting() = shoot("lab-party-04-plotting", content = room(base.copy(phase = "build", remote = PartyRemote(setter = "a"))))
    @Test fun countdown() = shoot("lab-party-05-countdown", content = room(base.copy(phase = "cue", remote = PartyRemote(setter = "a")), at = t0 + 900))

    /** While he listens the phone shows the ear, the clock and the prices of the hints — nothing of the command. */
    @Test fun listening() {
        shoot("lab-party-06-listening", content = room(base.copy(phase = "act", deadline = t0 + 45_000, remote = PartyRemote(setter = "a", startedAt = t0)), at = t0 + 9_000))
        compose.onNodeWithTag("party-clock").assertTextContains("36")
        compose.onNodeWithText("tap to hear it again").assertExists()
        assertEquals(0, compose.onAllNodesWithText("香蕉", substring = true).fetchSemanticsNodes().size)
    }
    @Test fun hints() = shoot("lab-party-07-hints", content = room(base.copy(phase = "act", deadline = t0 + 45_000, remote = PartyRemote(setter = "a", startedAt = t0, zh = "把香蕉放在头上。", py = "Bǎ xiāngjiāo fàng zài tóu shàng.", hints = listOf("slow", "hanzi", "pinyin"))), at = t0 + 20_000))
    @Test fun didIt() = shoot("lab-party-08-did-it", settleMs = 700, content = room(base.copy(phase = "reveal", deadline = t0 + 14_000, reveal = command), at = t0 + 6_000))
    @Test fun nope() = shoot("lab-party-09-nope", content = room(base.copy(phase = "reveal", deadline = t0 + 14_000, reveal = command.copy(verdict = "no", hostPoints = 0, setterPoints = 100, votes = listOf(PartyVote("b", "no"), PartyVote("c", "no")))), at = t0 + 6_000))

    @Test fun secret() = shoot("lab-party-10-secret", content = room(base.copy(phase = "ready", game = "subs", round = 1, rounds = 5, subs = PartySubs(secret = elephant, swapsLeft = 2))))
    @Test fun talking() = shoot(
        "lab-party-11-talking",
        content = room(
            base.copy(
                phase = "talk", game = "subs", round = 1, rounds = 5, deadline = t0 + 75_000,
                subs = PartySubs(secret = elephant, startedAt = t0, lines = lines, guesses = listOf(PartyGuess(1, "a", "lion"), PartyGuess(2, "c", "🐴 horse"), PartyGuess(3, "b", "baby elephant seal", warm = true)), cheats = 1),
            ),
            at = t0 + 24_000,
        ) { copy(mic = "listening", live = PartySubtitle(3, "it of 🚨 CHEATING very", cheat = true, final = false)) },
    )
    @Test fun micDenied() = shoot("lab-party-12-type-instead", content = room(base.copy(phase = "talk", game = "subs", round = 1, rounds = 5, deadline = t0 + 75_000, subs = PartySubs(secret = elephant, startedAt = t0)), at = t0 + 4_000) { copy(mic = "denied") })
    @Test fun guessed() = shoot("lab-party-13-guessed", settleMs = 700, content = room(base.copy(phase = "reveal", game = "subs", round = 1, rounds = 5, reveal = described, deadline = t0 + 18_000), at = t0 + 5_000))
    @Test fun scores() = shoot(
        "lab-party-14-scores", settleMs = 700,
        content = room(
            base.copy(
                phase = "end", log = listOf(command, described),
                awards = listOf(PartyAward("evil", "😈", "Evil genius", "b", "Jerome failed 2 of their commands."), PartyAward("judge", "🧑‍⚖️", "Toughest judge", "a", "Said “Nope” 4 times."), PartyAward("sport", "🧦", "Good sport", "host", "Did 4 very silly things on command.")),
            ),
        ),
    )
    @Test fun over() = shoot("lab-party-15-over", content = room(base) { copy(gone = "over") })
    @Config(qualifiers = UNFOLDED) @Test fun unfolded() = shoot("lab-party-16-unfolded", content = room(base.copy(phase = "act", deadline = t0 + 45_000, remote = PartyRemote(setter = "a", startedAt = t0)), at = t0 + 9_000))

    /** ⋯ in the middle of a game: who is in (a tap removes), and the QR with a new link. */
    @Test fun menuInAGame() {
        val did = ArrayList<String>()
        val a = PartyRoomActions(onKick = { did += "kick $it" }, onNewLink = { did += "new link" })
        val renewing = androidx.compose.runtime.mutableStateOf<String?>(null)
        compose.setContent {
            LabTheme { PartyRoomScreen(PartyRoomUi(view = base.copy(phase = "build", remote = PartyRemote(setter = "a")), link = link, renewing = renewing.value), a, now = { t0 }) }
        }
        fun shot(name: String) {
            compose.waitForIdle()
            compose.mainClock.advanceTimeBy(2_000)
            compose.waitForIdle()
            captureScreenRoboImage("screenshots/$name.png")
        }
        compose.onNodeWithTag("party-menu").performClick()
        shot("lab-party-18-menu")
        compose.onAllNodesWithTag("party-player")[1].performClick()
        compose.onNodeWithText("Remove Grandad?").assertExists()
        compose.onNodeWithText("Remove").performClick()
        compose.onNodeWithTag("party-invite-more").performClick()
        compose.onNodeWithTag("party-renew-link").performClick()
        assertEquals(listOf("kick b", "new link"), did)
        shot("lab-party-19-invite")
        renewing.value = "failed"
        compose.onNodeWithText("Couldn’t make a new link. Try again.").assertExists()
        renewing.value = "done"
        compose.onNodeWithText("✓ New link. Phones already in stay in.").assertExists()
    }

    /** What the buttons send. */
    @Test fun actions() {
        val sent = ArrayList<String>()
        val a = PartyRoomActions(send = { sent += it }, onHint = { sent += "hint $it" }, onReplay = { sent += "replay" }, onStart = { g, l -> sent += "$g $l" })
        var v = androidx.compose.runtime.mutableStateOf(base.copy(phase = "act", deadline = t0 + 45_000, remote = PartyRemote(setter = "a", startedAt = t0)))
        shoot("lab-party-17-actions") { PartyRoomScreen(PartyRoomUi(view = v.value, link = link), a, now = { t0 + 5_000 }) }
        compose.onNodeWithTag("party-replay").performClick()
        compose.onNodeWithTag("party-hint-hanzi").performClick()
        compose.onNodeWithTag("party-done").performClick()
        v.value = base.copy(phase = "reveal", reveal = command)
        compose.onNodeWithTag("party-next").performClick()
        v.value = base.copy(game = null)
        compose.onNodeWithTag("party-start").performClick()
        assertEquals(listOf("replay", "hint hanzi", "done", "next", "remote easy"), sent)
    }
}
