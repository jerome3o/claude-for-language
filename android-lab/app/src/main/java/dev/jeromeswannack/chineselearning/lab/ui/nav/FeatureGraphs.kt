package dev.jeromeswannack.chineselearning.lab.ui.nav

import dev.jeromeswannack.chineselearning.lab.ui.inperson.inPersonGraph
import dev.jeromeswannack.chineselearning.lab.ui.party.partyGraph
import dev.jeromeswannack.chineselearning.lab.ui.mahjong.mahjongGraph
import dev.jeromeswannack.chineselearning.lab.ui.conversation.conversationGraph
import dev.jeromeswannack.chineselearning.lab.ui.cardcontrols.heldCardsGraph
import androidx.navigation.NavGraphBuilder
import dev.jeromeswannack.chineselearning.lab.ui.catalogue.catalogueGraph
import dev.jeromeswannack.chineselearning.lab.ui.today.todayGraph
import dev.jeromeswannack.chineselearning.lab.ui.cards.cardsGraph
import dev.jeromeswannack.chineselearning.lab.ui.chat.chatGraph
import dev.jeromeswannack.chineselearning.lab.ui.chats.chatsGraph
import dev.jeromeswannack.chineselearning.lab.ui.add.addGraph
import dev.jeromeswannack.chineselearning.lab.ui.connections.connectionsGraph
import dev.jeromeswannack.chineselearning.lab.ui.decks.decksGraph
import dev.jeromeswannack.chineselearning.lab.ui.editor.editorGraph
import dev.jeromeswannack.chineselearning.lab.ui.home.homeGraph
import dev.jeromeswannack.chineselearning.lab.ui.homework.homeworkGraph
import dev.jeromeswannack.chineselearning.lab.ui.lessons.lessonsGraph
import dev.jeromeswannack.chineselearning.lab.ui.lessons.lessonReplayGraph
import dev.jeromeswannack.chineselearning.lab.ui.lessons.revisionPoolGraph
import dev.jeromeswannack.chineselearning.lab.ui.library.libraryGraph
import dev.jeromeswannack.chineselearning.lab.ui.more.moreGraph
import dev.jeromeswannack.chineselearning.lab.ui.placeholder.placeholderGraph
import dev.jeromeswannack.chineselearning.lab.ui.progress.progressGraph
import dev.jeromeswannack.chineselearning.lab.ui.readers.readersGraph
import dev.jeromeswannack.chineselearning.lab.ui.settings.settingsGraph
import dev.jeromeswannack.chineselearning.lab.ui.study.studyGraph
import dev.jeromeswannack.chineselearning.lab.ui.study.tutorNotesGraph
import dev.jeromeswannack.chineselearning.lab.ui.teaching.teachingGraph
import dev.jeromeswannack.chineselearning.lab.ui.teaching.homeworkLibraryGraph
import dev.jeromeswannack.chineselearning.lab.ui.strokes.strokesGraph
import dev.jeromeswannack.chineselearning.lab.ui.dates.datesGraph
import dev.jeromeswannack.chineselearning.lab.ui.toneear.toneEarGraph
import dev.jeromeswannack.chineselearning.lab.ui.misheard.misheardGraph
import dev.jeromeswannack.chineselearning.lab.ui.geography.geographyGraph
import dev.jeromeswannack.chineselearning.lab.ui.quests.questsGraph
import dev.jeromeswannack.chineselearning.lab.ui.coach.coachGraph
import dev.jeromeswannack.chineselearning.lab.ui.claude.claudeThreadGraph
import dev.jeromeswannack.chineselearning.lab.ui.analyze.analyzeGraph
import dev.jeromeswannack.chineselearning.lab.ui.calendar.calendarGraph
import dev.jeromeswannack.chineselearning.lab.ui.calls.callsGraph
import dev.jeromeswannack.chineselearning.lab.ui.materials.materialsGraph
import dev.jeromeswannack.chineselearning.lab.ui.profile.profileGraph
import dev.jeromeswannack.chineselearning.lab.ui.picturehunt.pictureHuntGraph
import dev.jeromeswannack.chineselearning.lab.ui.audiolessons.audioLessonsGraph
import dev.jeromeswannack.chineselearning.lab.ui.idioms.idiomsGraph
import dev.jeromeswannack.chineselearning.lab.ui.memereview.memeReviewGraph
import dev.jeromeswannack.chineselearning.lab.ui.clips.clipsGraph
import dev.jeromeswannack.chineselearning.lab.ui.upnext.upNextGraph
import dev.jeromeswannack.chineselearning.lab.ui.podcasts.podcastsGraph
import dev.jeromeswannack.chineselearning.lab.ui.phone.phoneGraph
import dev.jeromeswannack.chineselearning.lab.ui.watch.watchGraph
import dev.jeromeswannack.chineselearning.lab.ui.myaudio.myAudioGraph
import dev.jeromeswannack.chineselearning.lab.ui.admin.adminGraph

/**
 * THE registry of screens — one line per feature, nothing else. Each feature registers its
 * routes in its own `ui/<feature>/<Feature>Nav.kt` (`fun NavGraphBuilder.<feature>Graph(nav: LabNav)`),
 * using web-shaped patterns (`Routes.route("/decks/{id}")`). A path no graph registers opens
 * the placeholder, so adding a line here is all it takes to go native.
 */
fun NavGraphBuilder.featureGraphs(nav: LabNav) {
    homeGraph(nav)          // "/"            A study home · F tutor home
    studyGraph(nav)         // "/study"       A
    tutorNotesGraph(nav)    // "/tutor-notes", "/tutor-notes/practice"  A
    decksGraph(nav)         // "/decks"       C
    upNextGraph(nav)        // "/up-next", "/connections/:relId/up-next"  (Up next)
    heldCardsGraph(nav)     // "/cards/held"  (Suspend & snooze)
    progressGraph(nav)      // "/progress"    D
    connectionsGraph(nav)   // "/connections" E (+ F dashboard)
    editorGraph(nav)        // editors, Try it, catalogue trials, print views  G
    catalogueGraph(nav)     // "/library/catalogue" G (above /library/{id})
    libraryGraph(nav)       // "/library"     G
    moreGraph(nav)          // "/more"        shell
    homeworkGraph(nav)      // "/homework"    E
    settingsGraph(nav)      // "/settings"   D
    teachingGraph(nav)      // "/connections/{relId}/…" F (tutor side)
    cardsGraph(nav)         // "/cards/:noteId" C (card hub)
    chatGraph(nav)          // "/connections/:relId/chat/:convId" E
    strokesGraph(nav)       // "/practice/strokes" H
    datesGraph(nav)         // "/practice/dates"  📅 Dates by ear
    toneEarGraph(nav)       // "/practice/tones"  🎧 Tone ear
    misheardGraph(nav)      // "/practice/tones/misheard"  👂 Things you misheard
    geographyGraph(nav)     // "/practice/geography"  🗺️ China map
    lessonsGraph(nav)       // "/lessons", "/lesson-attempts"  B
    lessonReplayGraph(nav)  // "/lessons/:id/play" (▶ Do it again / ▶ Start)
    revisionPoolGraph(nav)  // "/revision" (🔁 Today's revision)
    readersGraph(nav)       // "/readers", "/readers/generate", "/readers/:id"  B
    questsGraph(nav)        // "/quests"     H
    coachGraph(nav)         // "/coach"      H
    analyzeGraph(nav)       // "/analyze"    H
    callsGraph(nav)         // "/calls", "/calls/:id/review"  J
    inPersonGraph(nav)      // "/in-person", "/in-person/:id" — 🤝 Games in person (docs/IN_PERSON_GAMES.md)
    partyGraph(nav)         // "/party-games", "/party-games/:id" — 🎉 Family party games (docs/PARTY_GAMES.md)
    mahjongGraph(nav)       // "/mahjong" — 🀄 solo practice against bots (docs/MAHJONG.md)
    profileGraph(nav)       // "/profile"     D
    pictureHuntGraph(nav)   // "/picture-hunt", "/picture-hunt/:id"  H
    todayGraph(nav)         // "/today/lessons[/:id]", "/today/reader" — Lab-only today split
    materialsGraph(nav)     // "/materials", "/materials/:id"  J (calls round 4 PR 5)
    chatsGraph(nav)         // "/chats"       the Chats tab inbox
    addGraph(nav)           // "/add"         the learner's ＋ Add tab (docs/ADD_TAB.md)
    homeworkLibraryGraph(nav) // "/homework-library", "/connections/:relId/homework" F
    audioLessonsGraph(nav)  // "/audio-lessons", "/audio-lessons/:id" (player: background playback, AudioLessonService)
    idiomsGraph(nav)        // "/idioms", "/idioms/:hanzi" — 成语 Idioms (beta)
    memeReviewGraph(nav)    // "/meme-review", "/meme-review/:month" — 梗 Meme review (prototype)
    clipsGraph(nav)         // "/clips", "/clips/:id" — 🎬 Clips (experimental)
    podcastsGraph(nav)      // "/podcasts", "/podcasts/feed", "/podcasts/episodes/:id" — 🎙 Podcasts (Lab only for now)
    conversationGraph(nav)  // "/conversation", "/conversation/history[/:id]" — 💬 Conversation helper (beta)
    phoneGraph(nav)         // "/phone", "/phone/:id" — 📱 Phone practice (simulated Chinese phone)
    claudeThreadGraph(nav)  // "/chats/claude/:id" (+ /recap) — one screen for every Claude chat (docs/CHAT.md "Claude thread view")
    watchGraph(nav)         // "/watch", "/watch/share?text=", "/watch/:id" — 📺 Watch (YouTube + a timed transcript)
    myAudioGraph(nav)       // "/my-audio", "/real-voices/source" — 🎧 My audio + Real voices' source page
    adminGraph(nav)         // "/admin" hub + sub-screens, "/admin/audio" — admins only (docs/AUTH.md "Admin")
    calendarGraph(nav)      // "/calendar", "/calendar/:relId" — 🗓️ the lesson calendar with a tutor / student (docs/CALENDAR.md)
    // Add yours above this line, one line each.
    placeholderGraph(nav)   // everything else → main app (keep last)
}
