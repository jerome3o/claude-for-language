package dev.jeromeswannack.chineselearning.lab.ui.dates

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.dates.DatesAppHost
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes

/** `/practice/dates` — 📅 Dates by ear (docs/DATES_GAME.md). Immersive (NavRules): the round has its own chrome. */
fun NavGraphBuilder.datesGraph(nav: LabNav) {
    composable(Routes.route(Routes.datesGame())) {
        val vm: DatesViewModel = viewModel(factory = DatesViewModel.Factory(nav.app))
        DatesGame(vm.state, onBack = nav::back)
    }
}

/** Keeps the round across configuration changes (folding / unfolding the Fold mid-round). */
class DatesViewModel(app: LabApp) : ViewModel() {
    val state = DatesGameState(DatesAppHost(app))

    override fun onCleared() = state.dispose()

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = DatesViewModel(app) as T
    }
}
