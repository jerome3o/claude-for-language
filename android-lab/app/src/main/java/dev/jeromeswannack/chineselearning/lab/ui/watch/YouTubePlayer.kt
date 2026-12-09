package dev.jeromeswannack.chineselearning.lab.ui.watch

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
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
 * THE BLACK PICTURE (Dec 2026, Pixel, audio playing, picture black): the iframe was 0 px TALL
 * (`watch.player_ready { frame_w: 443, frame_h: 0 }`). Compose's AndroidView adds the WebView to its holder
 * with ViewGroup's default LayoutParams — WRAP_CONTENT × WRAP_CONTENT — and Chromium's WebView answers a
 * WRAP_CONTENT height with `setForceZeroLayoutHeight(true)` (AwLayoutSizer: the page is laid out in a
 * viewport 0 px tall, so its content can decide the height). The WebView itself was 443 × 249 dp on screen;
 * the page inside it was 0 px tall, so `height:100%` gave the iframe nothing and only the WebView's black
 * background showed while the audio played. Three things now keep the player's height:
 * 1. the WebView's own LayoutParams are MATCH_PARENT × MATCH_PARENT ([playerLayoutParams]) — the real fix;
 * 2. the page sizes the player in PIXELS, never percentages: `YT.Player` gets numbers, and `fit()` calls
 *    `player.setSize(w, h)` (and sets the iframe's inline px size) on `resize` and whenever Kotlin pushes
 *    the WebView's real size (`labSize(w, h)`, CSS px = dp) — on every layout change, when the page has
 *    loaded and, if the frame is still 0 tall at ready, at once;
 * 3. `watch.player_ready` carries `vh` (the page's innerHeight) and `lp` (the WebView's LayoutParams height),
 *    and `watch.player_size` samples the frame again 3 s after ready.
 * `videoLayer` (⋮ → "Picture black? Try the other video display") is kept as a spare: off — the platform's
 * usual video overlay — by default; on = the WebView draws into a hardware layer, which composites the
 * video into its own output instead. Never a SOFTWARE layer: video doesn't draw at all there.
 */

/** What the player tells the screen (called on the main thread). */
interface YouTubeListener {
    /** Ready to play: a few numbers about the player for the `watch.player_ready` diagnostics. */
    fun onReady(diag: YouTubePlayerDiag)

    /** ~3 s after ready: the player's size again (`watch.player_size`). */
    fun onSize(sample: YouTubeSizeSample) {}
    /** Every ~150 ms: position, length (0 until known), YT.PlayerState (-1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued), title. */
    fun onTick(positionMs: Long, durationMs: Long, state: Int, title: String)
    /** YT error codes: 2 bad id, 5 HTML5 error, 100 not found / private, 101 / 150 embedding off, 152 / 153 no origin. */
    fun onError(code: Int)

    /** https://www.youtube.com/iframe_api didn't load (offline, blocked). */
    fun onScriptError() {}
}

/**
 * What the player knew when it got ready (analytics `watch.player_ready`; numbers / enums only): [frameW] /
 * [frameH] = the player's size in CSS px (0 = laid out at nothing), [viewportH] = the page's innerHeight,
 * [layoutParams] = the WebView's LayoutParams height ("match" | "wrap" | "fixed" | "none"),
 * [hardwareAccelerated] = the WebView's own flag, [layer] = "hardware" | "none", [webviewMajor] = the
 * system WebView's major version (0 unknown).
 */
data class YouTubePlayerDiag(
    val frameW: Int,
    val frameH: Int,
    val viewportH: Int,
    val layoutParams: String,
    val hardwareAccelerated: Boolean,
    val layer: String,
    val webviewMajor: Int,
    val msToReady: Long,
)

/**
 * The player's size ~3 s after ready (`watch.player_size`): [frameW] / [frameH] / [viewportH] as in
 * [YouTubePlayerDiag]; [pushed] = Kotlin pushed the WebView's own size because the frame was 0 tall.
 */
data class YouTubeSizeSample(val frameW: Int, val frameH: Int, val viewportH: Int, val pushed: Boolean)

/**
 * The WebView's own LayoutParams: MATCH_PARENT both ways, never the WRAP_CONTENT a ViewGroup gives a view
 * added without any — a WRAP_CONTENT height makes Chromium lay the page out 0 px tall (the black picture).
 */
fun playerLayoutParams(): ViewGroup.LayoutParams =
    ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)

/** "match" | "wrap" | "fixed" | "none": a LayoutParams height for the diagnostics. */
internal fun layoutParamsLabel(lp: ViewGroup.LayoutParams?): String = when {
    lp == null -> "none"
    lp.height == ViewGroup.LayoutParams.MATCH_PARENT -> "match"
    lp.height == ViewGroup.LayoutParams.WRAP_CONTENT -> "wrap"
    else -> "fixed"
}

/** Kotlin → the player. Calls before the page is ready are dropped (the screen retries on the next action). */
class YouTubeController : WatchVideoController {
    @Volatile internal var web: WebView? = null

    override fun play() = js("player&&player.playVideo()")
    override fun pause() = js("player&&player.pauseVideo()")
    override fun seekTo(ms: Long) = js("player&&player.seekTo(${String.format(Locale.US, "%.3f", ms.coerceAtLeast(0) / 1000.0)},true)")
    override fun setRate(rate: Double) = js("player&&player.setPlaybackRate(${String.format(Locale.US, "%.2f", rate)})")

    /** The WebView's real size in CSS px (= dp) → the page sizes the player to it (`labSize`). */
    internal fun pushSize(web: WebView) {
        val density = web.resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
        val w = (web.width / density).toInt()
        val h = (web.height / density).toInt()
        if (w <= 0 || h <= 0) return
        web.post { runCatching { web.evaluateJavascript(YouTubePage.sizeCall(w, h), null) } }
    }

    private fun js(code: String) {
        val w = web ?: return
        w.post { runCatching { w.evaluateJavascript("try{$code}catch(e){}", null) } }
    }
}

object YouTubePage {
    /** The page's origin (YouTube checks it; must be https). */
    val BASE_URL: String = Config.LEGACY_WEB_URL.trimEnd('/') + "/"

    private val ID = Regex("^[A-Za-z0-9_-]{11}$")

    /** Kotlin → the page: "the WebView is [w] × [h] CSS px" (sizes the player in pixels). */
    fun sizeCall(w: Int, h: Int): String = "try{labSize($w,$h)}catch(e){}"

    /**
     * The page. The player is sized in PIXELS (docs/WATCH.md "The black picture"), never as a percentage of
     * a viewport that may be 0 px tall: `dims()` = Kotlin's pushed size, else the window's, else 16:9 of the
     * width; `fit()` applies it with `player.setSize` and the iframe's inline style, on `resize` and on every
     * `labSize`. The CSS (fixed, 100vw × 100vh) is only the fallback before the first fit.
     */
    fun html(videoId: String, startMs: Long, rate: Double): String {
        require(ID.matches(videoId)) { "not a video id" }
        val start = (startMs.coerceAtLeast(0) / 1000)
        val origin = Config.LEGACY_WEB_URL.trimEnd('/')
        val r = String.format(Locale.US, "%.2f", rate)
        return """<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;padding:0;background:#000;overflow:hidden}#p,iframe{position:fixed;top:0;left:0;width:100vw;height:100vh;border:0;display:block}</style>
</head><body><div id="p"></div><script>
var player=null,kw=0,kh=0;
function dims(){var w=kw>0?kw:(window.innerWidth||document.documentElement.clientWidth||0),h=kh>0?kh:(window.innerHeight||document.documentElement.clientHeight||0);if(w<2)w=320;if(h<2)h=Math.round(w*9/16);return [w,h];}
function frame(){try{if(player&&player.getIframe)return player.getIframe();}catch(e){}return document.querySelector('iframe');}
function fit(){var d=dims(),f=frame();if(f){f.style.width=d[0]+'px';f.style.height=d[1]+'px';}try{player&&player.setSize&&player.setSize(d[0],d[1]);}catch(e){}}
function labSize(w,h){kw=w;kh=h;fit();}
function sample(){var f=frame();return [f?f.clientWidth:0,f?f.clientHeight:0,window.innerHeight||0];}
window.addEventListener('resize',fit);
function tick(){try{var t=player.getCurrentTime()||0,d=player.getDuration()||0,s=player.getPlayerState(),v=player.getVideoData?player.getVideoData():null;LabWatch.onTick(Math.round(t*1000),Math.round(d*1000),s==null?-1:s,(v&&v.title)||'');}catch(e){}}
function onYouTubeIframeAPIReady(){
 var d=dims();
 player=new YT.Player('p',{host:'https://www.youtube-nocookie.com',videoId:'$videoId',width:d[0],height:d[1],
  playerVars:{playsinline:1,rel:0,cc_load_policy:0,fs:0,start:$start,origin:'$origin'},
  events:{
   onReady:function(){try{player.setPlaybackRate($r);}catch(e){}fit();var s=sample();LabWatch.onReady(s[0],s[1],s[2]);tick();setInterval(tick,150);setTimeout(function(){fit();var s=sample();LabWatch.onSize(s[0],s[1],s[2]);},3000);},
   onStateChange:function(){tick();},
   onError:function(e){LabWatch.onError(e&&e.data!=null?e.data:-1);}
  }});
 fit();
}
</script><script src="https://www.youtube.com/iframe_api" onerror="LabWatch.onScriptError()"></script></body></html>"""
    }
}

/** The JS bridge: every call hops to the main thread before it reaches the listener. */
private class Bridge(
    private val listener: () -> YouTubeListener?,
    private val ready: (Int, Int, Int) -> Unit,
    private val sized: (Int, Int, Int) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface fun onReady(frameW: Int, frameH: Int, viewportH: Int) { main.post { ready(frameW, frameH, viewportH) } }

    @JavascriptInterface fun onSize(frameW: Int, frameH: Int, viewportH: Int) { main.post { sized(frameW, frameH, viewportH) } }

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
 * changes speed through [controller] afterwards). Give it a definite size (the screen's 16:9 box,
 * ≥ 200 dp); draw nothing on top. [videoLayer] = draw into a hardware layer (off by default, see the top).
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
    videoLayer: Boolean = false,
) {
    val holder = remember { arrayOfNulls<YouTubeListener>(1) }
    holder[0] = listener
    val html = remember(videoId) { YouTubePage.html(videoId, startMs, rate) }
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            WebView(ctx).apply {
                val createdAt = SystemClock.elapsedRealtime()
                // BEFORE AndroidView adds it: a WRAP_CONTENT height = a page laid out 0 px tall (see the top).
                layoutParams = playerLayoutParams()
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
                    // The page has loaded: give it the WebView's size before YouTube's script makes the player.
                    override fun onPageFinished(view: WebView, url: String?) { controller.pushSize(view) }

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
                var pushed = false
                addJavascriptInterface(
                    Bridge(
                        { holder[0] },
                        ready = { w, h, vh ->
                            // Still 0 tall: size the player from the WebView's own pixels.
                            if (h <= 0) { pushed = true; controller.pushSize(web) }
                            holder[0]?.onReady(
                                YouTubePlayerDiag(
                                    frameW = w,
                                    frameH = h,
                                    viewportH = vh,
                                    layoutParams = layoutParamsLabel(web.layoutParams),
                                    hardwareAccelerated = web.isHardwareAccelerated,
                                    layer = if (web.layerType == View.LAYER_TYPE_HARDWARE) "hardware" else "none",
                                    webviewMajor = webViewMajor(),
                                    msToReady = SystemClock.elapsedRealtime() - createdAt,
                                ),
                            )
                        },
                        sized = { w, h, vh ->
                            if (h <= 0) { pushed = true; controller.pushSize(web) }
                            holder[0]?.onSize(YouTubeSizeSample(w, h, vh, pushed))
                        },
                    ),
                    "LabWatch",
                )
                // The WebView's real size → the page, on every size change (rotation, unfolding).
                addOnLayoutChangeListener { v, l, t, r, b, oldL, oldT, oldR, oldB ->
                    if (r - l != oldR - oldL || b - t != oldB - oldT) controller.pushSize(v as WebView)
                }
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
