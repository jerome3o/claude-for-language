package dev.jeromeswannack.chineselearning.lab.ui.misheard

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.misheard.MisheardAppHost
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes

/** `/practice/tones/misheard` — 👂 Things you misheard (docs/TONES.md). */
fun NavGraphBuilder.misheardGraph(nav: LabNav) {
    composable(Routes.route(Routes.misheard())) {
        val vm: MisheardViewModel = viewModel(factory = MisheardViewModel.Factory(nav.app))
        MisheardPage(vm.state, onBack = nav::back)
    }
}

/** Keeps the round and the open comparison across configuration changes (folding / unfolding). */
class MisheardViewModel(app: LabApp) : ViewModel() {
    val state = MisheardPageState(MisheardAppHost(app))

    override fun onCleared() = state.dispose()

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = MisheardViewModel(app) as T
    }
}
