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
            GeographyUi(screen = GeoScreen.PLAY, round = r, today = today, results = GeographySamples.provincesKnown(), lines = listOf(GeoLine("new", "✓ 成都 · 绵阳 · 乐山 · 宜宾 · 自贡 · 攀枝花 · 南充"))),
            GeographyActions(),
        )
    }

    /** The hub with known / due / new stages (nothing locked): provinces ✓ review in 7 days, major 3 of 5, … */
    @Test fun hubOpen() = shoot("geography-07-hub-stages") {
        GeographyScreen(GeographyUi(today = today, results = GeographySamples.mixedHub()), GeographyActions())
    }

    @Test fun hubStages() = shoot("geography-09-hub-stage-list") {
        GeographyScreen(GeographyUi(today = today, results = GeographySamples.mixedHub(), hubScroll = 1100), GeographyActions())
    }

    @Test fun byProvince() = shoot("geography-10-by-province") {
        GeographyScreen(GeographyUi(today = today, results = GeographySamples.mixedHub(), hubScroll = 2300), GeographyActions())
    }

    private fun national(scope: String, text: String, hint: Boolean): dev.jeromeswannack.chineselearning.lab.core.geography.GeoRound {
        var r = Geography.start("national", scope, 1_766_000_000_000L)
        r = Geography.answer(r, text, 1_766_000_010_000L).round
        if (hint) r = Geography.hint(r)
        return r
    }

    @Test fun majorCities() = shoot("geography-11-major-cities") {
        val r = national("major", "上海 北京 成都 杭州 重庆 武汉 西安 南京 天津 青岛", hint = true)
        GeographyScreen(
            GeographyUi(screen = GeoScreen.PLAY, round = r, today = today, lines = listOf(GeoLine("new", "✓ 青岛"), GeoLine("elsewhere", "洛阳 (河南) is one of the northern second-tier cities — not one of the major cities"))),
            GeographyActions(),
        )
    }

    @Test fun tier2South() = shoot("geography-12-tier2-south") {
        val r = national("tier2_south", "无锡 昆明 福州 厦门 温州 金华 南宁 常州 南昌 贵阳", hint = false)
        GeographyScreen(GeographyUi(screen = GeoScreen.PLAY, round = r, today = today, lines = listOf(GeoLine("new", "✓ 南昌 · 贵阳"))), GeographyActions())
    }

    @Test fun majorEnd() = shoot("geography-13-major-end") {
        val day = "2026-12-19"
        val past = listOf("2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17").mapIndexed { i, d -> GeographySamples.played("national", "major", d, n = i) }
        var r = Geography.start("national", "major", 1_766_000_000_000L)
        r = Geography.answer(r, Geography.roundPlaces("national", "major").joinToString(" ") { it.hanzi }, 1_766_000_090_000L).round
        val result = Geography.result(r, "x-major-end", day)
        val before = Geography.stageStatus(past, "national", "major", day)
        GeographyScreen(GeographyUi(screen = GeoScreen.END, round = r, results = listOf(result) + past, today = day, before = before), GeographyActions())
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
