package dev.jeromeswannack.chineselearning.lab.ui.watch

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import dev.jeromeswannack.chineselearning.lab.Config
import java.util.Locale

/*
 * 📺 Watch: YouTube's own player (docs/WATCH.md "YouTube's rules"). A WebView loads a tiny page
 * that runs the official IFrame Player API (https://www.youtube.com/iframe_api) on the
 * youtube-nocookie.com host — no third-party library, nothing downloaded, proxied or cached, and
 * nothing drawn over the player (the screen keeps every control below / beside it).
 *
 * The page is loaded with the app's web origin as its base URL: YouTube's embed needs an origin /
 * referrer (error 152 / 153 without one). JS → Kotlin through one bridge object ([Bridge]): ready,
 * a tick every 150 ms (time, duration, state, title), errors, the IFrame API script failing to load.
 * Kotlin → JS through [YouTubeController] (play, pause, seekTo(seconds, true), setPlaybackRate).
 *
 * THE BLACK PICTURE (Dec 2026, Pixel, audio playing, picture black): Android's WebView normally shows
 * a playing <video> as a system overlay UNDER the app's window (HWUI WebViewFunctor: a SurfaceControl at
 * z −1) and punches a transparent hole in its own drawing for it. That path is skipped when the WebView
 * draws into a layer (`drawInfo.isLayer` → OverlaysMode::Disabled), and the video frames are then
 * composited into the WebView's own output like any other part of the page. So the WebView gets a
 * HARDWARE layer by default (`videoLayer`); ⋮ → "Picture black? Switch video display" flips back to the
 * overlay path in case a device does better with it. Never a SOFTWARE layer: video doesn't draw at all there.
 */

/** What the player tells the screen (called on the main thread). */
interface YouTubeListener {
    /** Ready to play: a few numbers about the player for the `watch.player_ready` diagnostics. */
    fun onReady(diag: YouTubePlayerDiag)
    /** Every ~150 ms: position, length (0 until known), YT.PlayerState (-1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued), title. */
    fun onTick(positionMs: Long, durationMs: Long, state: Int, title: String)
    /** YT error codes: 2 bad id, 5 HTML5 error, 100 not found / private, 101 / 150 embedding off, 152 / 153 no origin. */
    fun onError(code: Int)

    /** https://www.youtube.com/iframe_api didn't load (offline, blocked). */
    fun onScriptError() {}
}

/**
 * What the player knew when it got ready (analytics `watch.player_ready`; numbers / enums only): [frameW] /
 * [frameH] = the player's size in CSS px (0 = laid out at nothing), [hardwareAccelerated] = the WebView's
 * own flag, [layer] = "hardware" | "none", [webviewMajor] = the system WebView's major version (0 unknown).
 */
data class YouTubePlayerDiag(
    val frameW: Int,
    val frameH: Int,
    val hardwareAccelerated: Boolean,
    val layer: String,
    val webviewMajor: Int,
    val msToReady: Long,
)

/** Kotlin → the player. Calls before the page is ready are dropped (the screen retries on the next action). */
class YouTubeController {
    @Volatile internal var web: WebView? = null

    fun play() = js("player&&player.playVideo()")
    fun pause() = js("player&&player.pauseVideo()")
    fun seekTo(ms: Long) = js("player&&player.seekTo(${String.format(Locale.US, "%.3f", ms.coerceAtLeast(0) / 1000.0)},true)")
    fun setRate(rate: Double) = js("player&&player.setPlaybackRate(${String.format(Locale.US, "%.2f", rate)})")

    private fun js(code: String) {
        val w = web ?: return
        w.post { runCatching { w.evaluateJavascript("try{$code}catch(e){}", null) } }
    }
}

object YouTubePage {
    /** The page's origin (YouTube checks it; must be https). */
    val BASE_URL: String = Config.WEB_URL.trimEnd('/') + "/"

    private val ID = Regex("^[A-Za-z0-9_-]{11}$")

    fun html(videoId: String, startMs: Long, rate: Double): String {
        require(ID.matches(videoId)) { "not a video id" }
        val start = (startMs.coerceAtLeast(0) / 1000)
        val origin = Config.WEB_URL.trimEnd('/')
        val r = String.format(Locale.US, "%.2f", rate)
        return """<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;padding:0;background:#000;width:100%;height:100%;overflow:hidden}#p{position:absolute;top:0;left:0;width:100%;height:100%}</style>
</head><body><div id="p"></div><script>
var player=null;
function tick(){try{var t=player.getCurrentTime()||0,d=player.getDuration()||0,s=player.getPlayerState(),v=player.getVideoData?player.getVideoData():null;LabWatch.onTick(Math.round(t*1000),Math.round(d*1000),s==null?-1:s,(v&&v.title)||'');}catch(e){}}
function onYouTubeIframeAPIReady(){
 player=new YT.Player('p',{host:'https://www.youtube-nocookie.com',videoId:'$videoId',width:'100%',height:'100%',
  playerVars:{playsinline:1,rel:0,cc_load_policy:0,fs:0,start:$start,origin:'$origin'},
  events:{
   onReady:function(){try{player.setPlaybackRate($r);}catch(e){}var f=document.querySelector('iframe');LabWatch.onReady(f?f.clientWidth:0,f?f.clientHeight:0);tick();setInterval(tick,150);},
   onStateChange:function(){tick();},
   onError:function(e){LabWatch.onError(e&&e.data!=null?e.data:-1);}
  }});
}
</script><script src="https://www.youtube.com/iframe_api" onerror="LabWatch.onScriptError()"></script></body></html>"""
    }
}

/** The JS bridge: every call hops to the main thread before it reaches the listener. */
private class Bridge(private val listener: () -> YouTubeListener?, private val ready: (Int, Int) -> Unit) {
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface fun onReady(frameW: Int, frameH: Int) { main.post { ready(frameW, frameH) } }

    @JavascriptInterface fun onScriptError() { main.post { listener()?.onScriptError() } }

    @JavascriptInterface fun onTick(positionMs: Double, durationMs: Double, state: Int, title: String?) {
        val p = positionMs.toLong()
        val d = durationMs.toLong()
        val t = title.orEmpty()
        main.post { listener()?.onTick(p, d, state, t) }
    }

    @JavascriptInterface fun onError(code: Int) { main.post { listener()?.onError(code) } }
}

/**
 * The player itself. [startMs] / [rate] are read once, when the page loads (the screen seeks and
 * changes speed through [controller] afterwards). Size it ≥ 200 dp; draw nothing on top.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun YouTubePlayerView(
    videoId: String,
    startMs: Long,
    rate: Double,
    controller: YouTubeController,
    listener: YouTubeListener,
    modifier: Modifier = Modifier,
    videoLayer: Boolean = true,
) {
    val holder = remember { arrayOfNulls<YouTubeListener>(1) }
    holder[0] = listener
    val html = remember(videoId) { YouTubePage.html(videoId, startMs, rate) }
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            WebView(ctx).apply {
                val createdAt = SystemClock.elapsedRealtime()
                setBackgroundColor(AndroidColor.BLACK)
                setLayerType(if (videoLayer) View.LAYER_TYPE_HARDWARE else View.LAYER_TYPE_NONE, null)
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                // ⏮ 🔁 ⏭ start playback from our buttons, not a tap inside the frame.
                settings.mediaPlaybackRequiresUserGesture = false
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                webChromeClient = object : WebChromeClient() {
                    // No poster of our own: a transparent pixel instead of the platform's grey play icon
                    // (a null poster draws nothing on some devices).
                    override fun getDefaultVideoPoster(): Bitmap =
                        Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888).apply { eraseColor(AndroidColor.TRANSPARENT) }
                }
                webViewClient = object : WebViewClient() {
                    // A TAP on the YouTube logo / title / "Watch on YouTube" opens the YouTube app or browser.
                    // A main-frame navigation nobody tapped for (a redirect while loading) is refused —
                    // never a surprise trip out of the app.
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                        if (!request.isForMainFrame) return false
                        if (request.hasGesture()) {
                            dev.jeromeswannack.chineselearning.lab.ui.homework.openExternal(view.context, request.url.toString())
                        }
                        return true
                    }
                }
                val web = this
                addJavascriptInterface(
                    Bridge({ holder[0] }) { w, h ->
                        holder[0]?.onReady(
                            YouTubePlayerDiag(
                                frameW = w,
                                frameH = h,
                                hardwareAccelerated = web.isHardwareAccelerated,
                                layer = if (web.layerType == View.LAYER_TYPE_HARDWARE) "hardware" else "none",
                                webviewMajor = webViewMajor(),
                                msToReady = SystemClock.elapsedRealtime() - createdAt,
                            ),
                        )
                    },
                    "LabWatch",
                )
                loadDataWithBaseURL(YouTubePage.BASE_URL, html, "text/html", "utf-8", null)
                controller.web = this
            }
        },
        update = { web ->
            val want = if (videoLayer) View.LAYER_TYPE_HARDWARE else View.LAYER_TYPE_NONE
            if (web.layerType != want) web.setLayerType(want, null)
        },
        onRelease = { web ->
            if (controller.web === web) controller.web = null
            runCatching {
                web.evaluateJavascript("try{player&&player.pauseVideo()}catch(e){}", null)
                web.stopLoading()
                web.destroy()
            }
        },
    )
    DisposableEffect(Unit) { onDispose { holder[0] = null } }
}


/** The system WebView's major version ("142.0.7444.102" → 142), 0 when unknown. */
private fun webViewMajor(): Int = runCatching {
    WebView.getCurrentWebViewPackage()?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0
}.getOrDefault(0)
