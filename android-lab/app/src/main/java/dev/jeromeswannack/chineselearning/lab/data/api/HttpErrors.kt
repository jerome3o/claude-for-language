package dev.jeromeswannack.chineselearning.lab.data.api

import dev.jeromeswannack.chineselearning.lab.data.HttpException
import dev.jeromeswannack.chineselearning.lab.data.UnauthorizedException
import java.io.IOException

// The Lab app's error sentences for the generic helpers in Http.kt (:app-common).

/**
 * A real "no connection" failure. [HttpException] and [UnauthorizedException] extend IOException but are the SERVER's
 * answer (Claude busy / declined, signed out) — never "offline"; an [AnswerCheckUnavailable] says which it is. Use this,
 * not `is IOException`, wherever a failure picks between "needs a connection" and "couldn't".
 */
fun Throwable.isOffline(): Boolean = when (this) {
    is HttpException, is UnauthorizedException -> false
    is AnswerCheckUnavailable -> offline
    is IOException -> true
    else -> false
}

/** A sentence to show in an InlineNotice for any failure — never a stack trace. */
fun Throwable.userMessage(): String = when (this) {
    is UnauthorizedException -> "You’re signed out — tap Sign in on the banner at the top."
    is HttpException -> serverMessage() ?: when (code) {
        404 -> "That isn't there any more."
        403 -> "You don't have access to that."
        in 500..599 -> "The server had a problem ($code). Try again in a moment."
        else -> "The server said no ($code)."
    }
    is IOException -> "No connection — try again when you're online."
    else -> message ?: javaClass.simpleName
}
