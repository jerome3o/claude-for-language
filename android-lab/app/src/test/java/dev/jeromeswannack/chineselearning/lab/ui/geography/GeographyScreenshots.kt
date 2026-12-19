package dev.jeromeswannack.chineselearning.lab.ui.geography

import dev.jeromeswannack.chineselearning.lab.core.geography.Geography
import dev.jeromeswannack.chineselearning.lab.testing.LabScreenshotTest
import org.junit.Test

/** 🗺️ China map — `./gradlew :app:recordRoborazziDebug` → app/screenshots/geography-*.png (the PR's Lab shots). */
class GeographyScreenshots : LabScreenshotTest() {
    private val today = "2026-12-19"
    private fun provinces(text: String, hints: Int = 0): GeoUi {
        var r = Geography.start("provinces", "china", 1_766_000_000_000L)
        if (text.isNotEmpty()) r = Geography.answer(r, text, 1_766_000_010_000L).round
        repeat(hints) { r = Geography.hint(r) }
        return GeoUi(r)
    }

    data class GeoUi(val round: dev.jeromeswannack.chineselearning.lab.core.geography.GeoRound)

    @Test fun hub() = shoot("geography-01-hub") {
        GeographyScreen(GeographyUi(today = today), GeographyActions())
    }

    @Test fun emptyMap() = shoot("geography-02-empty") {
        GeographyScreen(GeographyUi(screen = GeoScreen.PLAY, round = provinces("").round, today = today), GeographyActions())
    }

    @Test fun midRound() = shoot("geography-03-mid-round") {
        val r = provinces("广东 四川 北京 浙江 江苏 新疆 西藏 云南 山东 湖南 黑龙江").round
        GeographyScreen(
            GeographyUi(
                screen = GeoScreen.PLAY, round = r, today = today,
                lines = listOf(GeoLine("new", "✓ 广东 · 四川 · 北京 · 浙江 · 江苏 · 新疆 · 西藏 · 云南 · 山东 · 湖南 · 黑龙江"), GeoLine("elsewhere", "广州 is a city in 广东 — name the provinces")),
            ),
            GeographyActions(),
        )
    }

    @Test fun hint() = shoot("geography-04-hint") {
        val r = provinces("广东 四川 北京 浙江 江苏 新疆 西藏 云南 山东 湖南 黑龙江 上海", hints = 1).round
        GeographyScreen(GeographyUi(screen = GeoScreen.PLAY, round = r, today = today, shakeKey = 0), GeographyActions())
    }

    @Test fun end() = shoot("geography-05-end") {
        var r = provinces("广东 四川 北京 浙江 江苏 新疆 西藏 云南 山东 湖南 黑龙江 上海 天津 重庆 河北 河南 湖北 福建 广西 海南 陕西 甘肃 辽宁 吉林", hints = 1).round
        r = Geography.answer(r, "香港", 1_766_000_020_000L).round
        r = Geography.end(r, 1_766_000_090_000L, gaveUp = true)
        val result = Geography.result(r, "x-1-abcdef", today)
        GeographyScreen(GeographyUi(screen = GeoScreen.END, round = r, results = listOf(result), today = today), GeographyActions())
    }

    @Test fun cityRound() = shoot("geography-06-sichuan") {
        var r = Geography.start("cities", "sichuan", 1_766_000_000_000L)
        r = Geography.answer(r, "成都 绵阳 乐山 宜宾 自贡 攀枝花 南充", 1_766_000_010_000L).round
        r = Geography.hint(r)
        GeographyScreen(
            GeographyUi(screen = GeoScreen.PLAY, round = r, today = today, results = GeographySamples.provincesMastered(), lines = listOf(GeoLine("new", "✓ 成都 · 绵阳 · 乐山 · 宜宾 · 自贡 · 攀枝花 · 南充"))),
            GeographyActions(),
        )
    }

    @Test fun hubOpen() = shoot("geography-07-hub-open") {
        GeographyScreen(GeographyUi(today = today, results = GeographySamples.provincesMastered()), GeographyActions())
    }

    @Test fun midRoundDark() = shoot("geography-08-mid-round-dark", dark = true) {
        var r = provinces("广东 四川 北京 浙江 江苏 新疆 西藏 云南 山东 湖南 黑龙江 上海", hints = 1).round
        GeographyScreen(GeographyUi(screen = GeoScreen.PLAY, round = r, today = today, lines = listOf(GeoLine("new", "✓ 上海"))), GeographyActions())
    }

    @Test fun factsLearn() = shoot("geography-facts-01-learn") {
        GeographyScreen(GeographyUi(screen = GeoScreen.FACTS, factsRegion = "sichuan", sessionSaid = listOf("sichuan.capital"), today = today), GeographyActions())
    }

    @Test fun factsRecall() = shoot("geography-facts-02-recall") {
        GeographyScreen(
            GeographyUi(screen = GeoScreen.FACTS, factsRegion = "sichuan", factsMode = "recall", checks = listOf(GeographySamples.sichuanCheck), today = today),
            GeographyActions(),
        )
    }

    @Test fun factsRecallDark() = shoot("geography-facts-03-recall-dark", dark = true) {
        GeographyScreen(
            GeographyUi(screen = GeoScreen.FACTS, factsRegion = "sichuan", factsMode = "recall", checks = listOf(GeographySamples.sichuanCheck), today = today),
            GeographyActions(),
        )
    }

    @Test fun hubRound3() = shoot("geography-facts-04-hub") {
        GeographyScreen(GeographyUi(today = today), GeographyActions())
    }
}
