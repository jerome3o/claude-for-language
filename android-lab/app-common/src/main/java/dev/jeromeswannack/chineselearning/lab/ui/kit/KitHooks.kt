package dev.jeromeswannack.chineselearning.lab.ui.kit

/**
 * What a shared kit piece tells the app it runs in. The kit lives in :app-common; each app's own services
 * (the Lab's usage analytics) plug in here at start-up. Unset = nothing happens (previews, plain tests).
 */
object KitHooks {
    /**
     * An error sentence was shown ([InlineNotice] with NoticeKind.Error) at [where]. The Lab sets it when its
     * analytics start (AnalyticsSetup.install: `error.shown` with a code + status, never the sentence).
     */
    @Volatile
    var errorShown: ((text: String, where: String) -> Unit)? = null
}
