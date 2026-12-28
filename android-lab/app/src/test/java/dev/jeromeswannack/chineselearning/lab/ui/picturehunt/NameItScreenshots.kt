package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.data.api.NameItShareDto
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import dev.jeromeswannack.chineselearning.lab.ui.nav.TabId
import dev.jeromeswannack.chineselearning.lab.ui.theme.Lab
import org.junit.Test
import org.robolectric.annotation.Config

/** 🌍 Name It — the maker's page in every state (a drawn picture, no network). */
class NameItScreenshots : LabScreenshotTest() {
    private val review = NameItMakerUi(hunt = SampleHunt.hunt("u", "My desk", "ready").copy(objects = SampleHunt.objects), image = SampleHunt.image, shareLoaded = true, out = setOf("o4"))
    private val live = review.copy(share = NameItShareDto("u", "ready", url = "https://example.test/name-it/kT7pXw4nQbR2mVhY9sLd", object_count = 6))

    @Test fun review() = shootInShell("name-it-01-review", TabId.MORE) { NameItMakerScreen(review, NameItMakerActions()) }

    /** The question as it sits over the page (drawn inline: the root capture misses dialog windows). */
    @Test fun confirm() = shoot("name-it-02-confirm") {
        Box(Modifier.fillMaxSize()) {
            NameItMakerScreen(review, NameItMakerActions())
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.45f)))
            Column(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth().clip(RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)).background(Lab.colors.card).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                ConfirmPublicContent(review)
                Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) { ConfirmPublicButtons({}, {}) }
            }
        }
    }

    @Test fun making() = shootInShell("name-it-03-making", TabId.MORE) {
        NameItMakerScreen(review.copy(share = NameItShareDto("u", "making", progress = "naming 6 things in 6 languages")), NameItMakerActions())
    }

    @Test fun live() = shootInShell("name-it-04-live", TabId.MORE) { NameItMakerScreen(live, NameItMakerActions()) }

    @Test fun liveDark() = shootInShell("name-it-05-live-dark", TabId.MORE, dark = true) { NameItMakerScreen(live.copy(share = live.share!!.copy(left_out = 1)), NameItMakerActions()) }

    @Test fun failed() = shoot("name-it-06-failed") {
        NameItMakerScreen(review.copy(share = NameItShareDto("u", "error", error = "Naming the things didn’t work this time. Nothing is public. Try again in a minute.")), NameItMakerActions())
    }

    @Config(qualifiers = UNFOLDED)
    @Test fun reviewUnfolded() = shoot("name-it-07-review-unfolded") { NameItMakerScreen(review, NameItMakerActions()) }
}
