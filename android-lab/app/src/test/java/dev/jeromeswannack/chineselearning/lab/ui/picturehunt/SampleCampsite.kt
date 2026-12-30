package dev.jeromeswannack.chineselearning.lab.ui.picturehunt

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import dev.jeromeswannack.chineselearning.lab.core.HuntBox
import dev.jeromeswannack.chineselearning.lab.core.HuntObject
import dev.jeromeswannack.chineselearning.lab.core.HuntRegion

/** A campsite above the sea, drawn: 32 things, from the whole sky to a spoon — what a full photo gives. */
object SampleCampsite {
    private class Thing(val o: HuntObject, val color: Long)

    private fun t(hanzi: String, pinyin: String, english: String, color: Long, vararg pts: Double): Thing {
        val points = pts.toList().chunked(2)
        val (l, r) = points.minOf { it[0] } to points.maxOf { it[0] }
        val (top, bottom) = points.minOf { it[1] } to points.maxOf { it[1] }
        // Four numbers = a box (x, y, w, h); more = an outline.
        val region = if (pts.size == 4) HuntRegion(HuntBox(pts[0], pts[1], pts[2], pts[3])) else HuntRegion(HuntBox(l, top, r - l, bottom - top), points)
        return Thing(HuntObject("", hanzi, pinyin, english, emptyList(), regions = listOf(region)), color)
    }

    private val things = listOf(
        t("天空", "tiānkōng", "sky", 0xFF9FD4F5, 0.0, 0.0, 1.0, 0.0, 1.0, 0.36, 0.72, 0.38, 0.38, 0.34, 0.0, 0.38),
        t("海", "hǎi", "sea", 0xFF3E8FC4, 0.0, 0.38, 0.38, 0.34, 0.72, 0.38, 1.0, 0.36, 1.0, 0.52, 0.0, 0.52),
        t("山", "shān", "hill", 0xFF7D9B76, 0.55, 0.40, 0.70, 0.26, 0.84, 0.30, 1.0, 0.24, 1.0, 0.46, 0.6, 0.46),
        t("草", "cǎo", "grass", 0xFF86B45A, 0.0, 0.52, 1.0, 0.50, 1.0, 1.0, 0.0, 1.0),
        t("云", "yún", "cloud", 0xFFFFFFFF, 0.10, 0.05, 0.20, 0.09), t("太阳", "tàiyang", "sun", 0xFFFFE27A, 0.82, 0.04, 0.09, 0.11),
        t("鸟", "niǎo", "bird", 0xFF444444, 0.44, 0.12, 0.04, 0.03), t("船", "chuán", "boat", 0xFFF7F7F7, 0.30, 0.38, 0.07, 0.05),
        t("树", "shù", "tree", 0xFF3F7A46, 0.86, 0.32, 0.13, 0.33), t("灌木", "guànmù", "bush", 0xFF568F4B, 0.0, 0.48, 0.13, 0.10),
        t("路", "lù", "path", 0xFFD9C49A, 0.44, 0.52, 0.52, 0.52, 0.72, 1.0, 0.46, 1.0), t("石头", "shítou", "stone", 0xFF9A9A93, 0.75, 0.88, 0.09, 0.07),
        t("花", "huā", "flower", 0xFFE86AA6, 0.90, 0.84, 0.04, 0.06), t("帐篷", "zhàngpeng", "tent", 0xFFE8743B, 0.14, 0.62, 0.26, 0.42, 0.38, 0.62),
        t("遮阳帆", "zhēyángfān", "shade sail", 0xFFF1E4C8, 0.40, 0.18, 0.86, 0.22, 0.60, 0.32), t("绳子", "shéngzi", "rope", 0xFF6B5B3E, 0.05, 0.60, 0.41, 0.18, 0.42, 0.19, 0.06, 0.61),
        t("柱子", "zhùzi", "post", 0xFF7A5A35, 0.80, 0.20, 0.02, 0.45), t("桌子", "zhuōzi", "table", 0xFF9C6B3F, 0.40, 0.66, 0.36, 0.17),
        t("椅子", "yǐzi", "chair", 0xFF2F6FA8, 0.80, 0.62, 0.11, 0.20), t("凳子", "dèngzi", "stool", 0xFF8C6239, 0.30, 0.76, 0.08, 0.12),
        t("杯子", "bēizi", "cup", 0xFFFFFFFF, 0.44, 0.60, 0.04, 0.06), t("瓶子", "píngzi", "bottle", 0xFF55B0A0, 0.50, 0.55, 0.03, 0.11),
        t("碗", "wǎn", "bowl", 0xFFEFD27A, 0.55, 0.62, 0.06, 0.04), t("勺子", "sháozi", "spoon", 0xFFC9CED3, 0.62, 0.645, 0.05, 0.015),
        t("麦片", "màipiàn", "muesli", 0xFFC2553B, 0.68, 0.56, 0.06, 0.10), t("苹果", "píngguǒ", "apple", 0xFFD7263D, 0.41, 0.635, 0.025, 0.03),
        t("帽子", "màozi", "hat", 0xFFE0C068, 0.82, 0.58, 0.07, 0.04), t("背包", "bēibāo", "backpack", 0xFF3D5A80, 0.20, 0.70, 0.08, 0.14),
        t("鞋", "xié", "shoe", 0xFF555555, 0.12, 0.90, 0.08, 0.05), t("狗", "gǒu", "dog", 0xFFB07B4A, 0.60, 0.86, 0.11, 0.10),
        t("球", "qiú", "ball", 0xFFE84855, 0.34, 0.92, 0.04, 0.055), t("毛巾", "máojīn", "towel", 0xFF8FD0C8, 0.02, 0.70, 0.12, 0.10),
    )
    val objects = things.mapIndexed { i, x -> x.o.copy(id = "o${i + 1}") }

    val image: ImageBitmap by lazy {
        val (w, h) = 1200 to 900
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        for (x in things) {
            p.color = x.color.toInt()
            val r = x.o.regions[0]
            val poly = r.polygon
            if (poly != null) {
                val path = Path()
                poly.forEachIndexed { i, (px, py) -> if (i == 0) path.moveTo((px * w).toFloat(), (py * h).toFloat()) else path.lineTo((px * w).toFloat(), (py * h).toFloat()) }
                c.drawPath(path, p)
            } else {
                val b = r.box
                c.drawRoundRect(RectF((b.x * w).toFloat(), (b.y * h).toFloat(), ((b.x + b.w) * w).toFloat(), ((b.y + b.h) * h).toFloat()), 26f, 26f, p)
            }
        }
        bmp.asImageBitmap()
    }

    fun hunt(status: String = "ready", progress: String? = null) =
        SampleHunt.hunt("u", "Camping by the sea", status, progress).copy(object_count = objects.size, objects = objects.takeIf { status == "ready" })
}
