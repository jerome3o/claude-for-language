package dev.jeromeswannack.chineselearning.lab.ui.geography

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.geography.GeographyAppHost
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes

/** `/practice/geography` — 🗺️ China map (docs/GEOGRAPHY.md). Immersive (NavRules): the game has its own chrome. */
fun NavGraphBuilder.geographyGraph(nav: LabNav) {
    composable(Routes.route(Routes.geography())) {
        val vm: GeographyViewModel = viewModel(factory = GeographyViewModel.Factory(nav.app))
        GeographyGame(vm.state, onBack = nav::back)
    }
}

/** Keeps the round across configuration changes (folding / unfolding the Fold mid-round). */
class GeographyViewModel(app: LabApp) : ViewModel() {
    val state = GeographyState(GeographyAppHost(app))

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = GeographyViewModel(app) as T
    }
}
