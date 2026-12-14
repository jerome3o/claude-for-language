package dev.jeromeswannack.chineselearning.lab.data

import android.content.Context
import android.provider.Settings

/**
 * Google's automated test devices never try to sign in (Dec 2026).
 *
 * Every Lab build on main goes to Play's internal testing track (android-lab/PLAY.md), and Play runs its
 * pre-launch report on each one: a robot on Firebase Test Lab devices (Google LLC addresses, the app's
 * okhttp user agent) taps through the sign-in screen, types made-up addresses ("test@example.com", …) into
 * "Sign in with e-mail", then six random digits, and opens Google sign-in with the device's generated Google
 * account. None of it can get in (the app is invite-only), but it filled the weekly security report with
 * "36 wrong codes for one address" / "one IP, several accounts" and left a pending access request per address.
 *
 * Firebase Test Lab sets the system setting [SETTING] to "true" on its devices — Google's documented way for an
 * app to tell it is running there. On such a device the app sends no sign-in request at all: e-mail sign-in
 * answers [REASON] without the network ([EmailSignIn]) and the Google button shows [MESSAGE] instead of opening
 * the browser (MainActivity). Only ever a refusal: a phone without the setting is untouched, and the server's
 * gate is unchanged.
 */
object TestLabDevice {
    const val SETTING = "firebase.test.lab"
    const val REASON = "test_device"
    const val MESSAGE = "Sign-in is turned off on Google's automated test devices."

    /** Set once at start-up (LabApp.onCreate) from [detect]. */
    @Volatile var active: Boolean = false

    fun detect(context: Context): Boolean =
        runCatching { Settings.System.getString(context.contentResolver, SETTING) == "true" }.getOrDefault(false)
}
