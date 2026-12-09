package dev.jeromeswannack.chineselearning.lab.ui.kit

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.jeromeswannack.chineselearning.lab.data.platform.Loadable

/**
 * Renders a [Loadable] (from CachedResource) the Lab way: cached data at once with a notice
 * above it when the refresh failed or the phone is offline; a spinner only when there is no
 * data yet; [ErrorState] when nothing could be loaded. [isEmpty] decides when [empty] shows.
 */
@Composable
fun <T> LoadableContent(
    state: Loadable<T>,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    isEmpty: (T) -> Boolean = { false },
    empty: @Composable () -> Unit = {},
    content: @Composable (T) -> Unit,
) {
    val data = state.data
    Column(modifier, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        when {
            data != null -> {
                if (state.offline) OfflineNotice(updatedAt = state.updatedAt)
                else if (state.error != null) InlineNotice(state.error, kind = NoticeKind.Error, actionLabel = "Retry", onAction = onRetry)
                if (isEmpty(data)) empty() else content(data)
            }
            state.loading -> LoadingState()
            state.offline -> EmptyState("📴", "You're offline", body = "This hasn't been downloaded to this phone yet.", actionLabel = "Try again", onAction = onRetry)
            else -> ErrorState(state.error ?: "Something went wrong.", onRetry = onRetry)
        }
    }
}

