package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import dev.jeromeswannack.chineselearning.lab.data.api.NameItShareDto
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import org.junit.Test
import org.robolectric.annotation.Config

/** 🌍 Name It — from the photo to the link, and the maker's page in every state (a drawn picture, no network). */
class NameItScreenshots : LabScreenshotTest() {
    private val link = "https://example.test/name-it/kT7pXw4nQbR2mVhY9sLd"
    private val offer = NameItMakerUi(hunt = SampleCampsite.hunt(), image = SampleCampsite.image, shareLoaded = true)
    private val ids = SampleCampsite.objects.map { it.id }
    private val making = offer.copy(hunt = SampleCampsite.hunt("generating", "looking for things"), share = NameItShareDto("u", "making", url = link))
    private val live = offer.copy(share = NameItShareDto("u", "ready", url = link, object_count = ids.size, kept_ids = ids))
    private val editing = live.copy(editing = true, out = setOf("o3", "o30"))

    @Test fun photo() = shoot("name-it-01-photo") {
        PictureHuntsScreen(PictureHuntsUi(hunts = Loadable(emptyList()), photo = PickedPhoto("Camera photo", SampleCampsite.image)), PictureHuntsActions(onBack = {}))
    }

    /** The very next screen. */
    @Test fun making() = shootInShell("name-it-02-making", TabId.MORE) { NameItMakerScreen(making, NameItMakerActions()) }

    @Test fun live() = shootInShell("name-it-03-live", TabId.MORE) { NameItMakerScreen(live, NameItMakerActions()) }

    @Test fun takeOut() = shootInShell("name-it-04-take-out", TabId.MORE) { NameItMakerScreen(editing, NameItMakerActions()) }

    @Test fun offer() = shootInShell("name-it-05-offer-dark", TabId.MORE, dark = true) { NameItMakerScreen(offer, NameItMakerActions()) }

    @Test fun failed() = shoot("name-it-06-failed") {
        NameItMakerScreen(offer.copy(share = NameItShareDto("u", "error", url = link, error = "Naming the things didn’t work this time. Try again in a minute.")), NameItMakerActions())
    }

    @Config(qualifiers = UNFOLDED)
    @Test fun takeOutUnfolded() = shoot("name-it-07-take-out-unfolded") { NameItMakerScreen(editing, NameItMakerActions()) }
}
