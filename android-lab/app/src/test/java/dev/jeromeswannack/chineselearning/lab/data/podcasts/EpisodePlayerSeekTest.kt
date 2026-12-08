package dev.jeromeswannack.chineselearning.lab.data.podcasts

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.FileDataSource
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mp3.Mp3Extractor
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.EOFException
import java.io.File

/**
 * The podcast player seeks EXACTLY on a variable-bitrate MP3 (docs/PODCASTS.md "Checking the timing"):
 * Jerome heard the speech running ahead of the highlighted text. MediaPlayer seeked a VBR MP3 by
 * bitrate arithmetic and reported the time it was asked for; the player now reads episodes with
 * Media3's Mp3Extractor in index-seeking mode. Here the very extractor the player builds reads a
 * synthetic VBR MP3 (32 kbps "pauses", 96–192 kbps "speech", no Xing table) and its seek map must
 * take every time to the byte where that frame really starts.
 */
@OptIn(UnstableApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class EpisodePlayerSeekTest {
    private val context = ApplicationProvider.getApplicationContext<android.app.Application>()

    /** MPEG-1 Layer III, 48 kHz, mono: 1152 samples = 24 ms a frame, 3 × kbps bytes. */
    private val frameUs = 24_000L
    private val indexOf = mapOf(32 to 1, 96 to 7, 128 to 9, 160 to 10, 192 to 11)
    private fun kbpsAt(k: Int) = if ((k shr 6) % 5 == 0) 32 else listOf(96, 128, 160, 192)[(k shr 3) % 4]

    /** The file and each frame's byte offset. */
    private fun synthVbr(frames: Int): Pair<File, LongArray> {
        val offsets = LongArray(frames)
        val out = java.io.ByteArrayOutputStream()
        for (k in 0 until frames) {
            val kbps = kbpsAt(k)
            offsets[k] = out.size().toLong()
            val f = ByteArray(3 * kbps)
            f[0] = 0xFF.toByte()
            f[1] = 0xFB.toByte()
            f[2] = ((indexOf.getValue(kbps) shl 4) or (1 shl 2)).toByte()
            f[3] = 0xC0.toByte()
            out.write(f)
        }
        val file = File(context.cacheDir, "vbr-${System.nanoTime()}.mp3").apply { writeBytes(out.toByteArray()) }
        return file to offsets
    }

    private class Track : TrackOutput {
        override fun format(format: Format) {}
        override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int): Int {
            val n = input.read(ByteArray(length), 0, length)
            if (n == C.RESULT_END_OF_INPUT) {
                if (allowEndOfInput) return C.RESULT_END_OF_INPUT
                throw EOFException()
            }
            return n
        }
        override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) = data.skipBytes(length)
        override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {}
    }

    private class Output : ExtractorOutput {
        var seekMap: SeekMap? = null
        override fun track(id: Int, type: Int): TrackOutput = Track()
        override fun endTracks() {}
        override fun seekMap(seekMap: SeekMap) { this.seekMap = seekMap }
    }

    /** Read the whole file with [extractor] (as playing it through would) and return its seek map. */
    private fun readAll(extractor: Extractor, file: File): SeekMap {
        val output = Output()
        extractor.init(output)
        val source = FileDataSource()
        var position = 0L
        var length = source.open(DataSpec.Builder().setUri(Uri.fromFile(file)).setPosition(position).build())
        var input = DefaultExtractorInput(source, position, length)
        val holder = PositionHolder()
        while (true) {
            when (extractor.read(input, holder)) {
                Extractor.RESULT_END_OF_INPUT -> break
                Extractor.RESULT_SEEK -> {
                    source.close()
                    position = holder.position
                    length = source.open(DataSpec.Builder().setUri(Uri.fromFile(file)).setPosition(position).build())
                    input = DefaultExtractorInput(source, position, if (length == C.LENGTH_UNSET.toLong()) C.LENGTH_UNSET.toLong() else position + length)
                }
            }
        }
        source.close()
        return output.seekMap ?: error("the extractor gave no seek map")
    }

    @Test fun theFlagsAreIndexSeekingNeverConstantBitrate() {
        assertTrue(EpisodePlayer.MP3_FLAGS and Mp3Extractor.FLAG_ENABLE_INDEX_SEEKING != 0)
        assertEquals(0, EpisodePlayer.MP3_FLAGS and Mp3Extractor.FLAG_ENABLE_CONSTANT_BITRATE_SEEKING)
        assertEquals(0, EpisodePlayer.MP3_FLAGS and Mp3Extractor.FLAG_ENABLE_CONSTANT_BITRATE_SEEKING_ALWAYS)
    }

    @Test fun everySeekLandsOnTheFrameThatReallyStartsThere() {
        val (file, offsets) = synthVbr(frames = 12_500) // 5 minutes
        val mp3 = EpisodePlayer.extractors().createExtractors().filterIsInstance<Mp3Extractor>().single()
        val map = readAll(mp3, file)
        assertTrue("seekable", map.isSeekable)
        for (ms in listOf(0L, 7_340L, 61_230L, 150_000L, 240_010L, 299_000L)) {
            val p = map.getSeekPoints(ms * 1000).first
            assertTrue("a point at or before $ms ms", p.timeUs <= ms * 1000)
            assertTrue("within 150 ms of $ms ms (the rest is decoded and dropped)", ms * 1000 - p.timeUs < 150_000)
            assertEquals("frame starts on a frame boundary", 0L, p.timeUs % frameUs)
            val frame = (p.timeUs / frameUs).toInt()
            assertEquals("the byte of frame $frame for $ms ms", offsets[frame], p.position)
        }
        // What a constant-bitrate seek from the first frame (32 kbps) would have said for 4 minutes in:
        // far too early in the file (MediaPlayer then reported 4:00 while playing earlier audio).
        val cbrByte = 240_000L * 32 / 8
        val real = offsets[(240_000_000L / frameUs).toInt()]
        assertFalse(cbrByte == real)
        assertTrue(real - cbrByte > 1_000_000)
    }

    /** ▶ on a segment arms a stop at the player's position; anything else that moves or plays on drops it. */
    @Test fun aSegmentOnlyPlayArmsAStopThatPausingMovingOrPlayingOnDrops() {
        val (file, _) = synthVbr(frames = 500) // 12 s
        val player = EpisodePlayer(CoroutineScope(Dispatchers.Unconfined), context)
        assertTrue(player.load(file))
        player.play(1_000, 1.0, stopAtMs = 4_120)
        assertEquals(4_120L, player.pendingStopMs)
        assertTrue(player.state.value.playing)
        player.pause()
        assertNull(player.pendingStopMs)
        player.play(1_000, 0.75, stopAtMs = 4_120)
        player.resume(1.0) // the bar's ▶ plays on
        assertNull(player.pendingStopMs)
        player.play(1_000, 1.0, stopAtMs = 4_120)
        player.seek(6_000)
        assertNull(player.pendingStopMs)
        player.play(1_000, 1.0) // continuous
        assertNull(player.pendingStopMs)
        player.play(5_000, 1.0, stopAtMs = 4_120) // a stop behind it is never armed
        assertNull(player.pendingStopMs)
        player.release()
    }

    @Test fun loadsAFileWithoutPlaying() {
        val (file, _) = synthVbr(frames = 100)
        val player = EpisodePlayer(CoroutineScope(Dispatchers.Unconfined), context)
        assertTrue(player.load(file))
        assertTrue(player.state.value.loaded)
        assertFalse(player.state.value.playing)
        assertFalse(player.load(File(context.cacheDir, "missing.mp3")))
        player.release()
    }
}
