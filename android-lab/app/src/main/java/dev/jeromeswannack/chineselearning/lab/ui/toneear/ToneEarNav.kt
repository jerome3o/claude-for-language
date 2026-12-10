package dev.jeromeswannack.chineselearning.lab.ui.toneear

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import dev.jeromeswannack.chineselearning.lab.LabApp
import dev.jeromeswannack.chineselearning.lab.data.toneear.ToneEarAppHost
import dev.jeromeswannack.chineselearning.lab.ui.nav.LabNav
import dev.jeromeswannack.chineselearning.lab.ui.nav.Routes

/** `/practice/tones` — 🎧 Tone ear (docs/TONES.md). Immersive (NavRules): the round has its own chrome. */
fun NavGraphBuilder.toneEarGraph(nav: LabNav) {
    composable(Routes.route(Routes.toneEar())) {
        val vm: ToneEarViewModel = viewModel(factory = ToneEarViewModel.Factory(nav.app))
        ToneEarGame(vm.state, onBack = nav::back)
    }
}

/** Keeps the round across configuration changes (folding / unfolding the Fold mid-round). */
class ToneEarViewModel(app: LabApp) : ViewModel() {
    val state = ToneEarState(ToneEarAppHost(app))

    override fun onCleared() = state.dispose()

    class Factory(private val app: LabApp) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T = ToneEarViewModel(app) as T
    }
}
