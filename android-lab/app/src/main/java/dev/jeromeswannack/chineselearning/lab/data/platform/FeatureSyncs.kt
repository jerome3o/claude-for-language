package dev.jeromeswannack.chineselearning.lab.data.platform

import dev.jeromeswannack.chineselearning.lab.ui.nav.NavSync

/**
 * THE registry of per-feature sync steps — one line per feature, nothing else. Each step
 * runs after the core sync and the outbox drain (LabPlatform.afterSync), in this order,
 * and a failing step never fails the others.
 *
 * A feature adds `platform.register("<feature>", <Feature>Sync)` here and implements
 * `FeatureSync` in its own `data/<feature>/` or `ui/<feature>/` file.
 */
object FeatureSyncs {
    fun registerAll(platform: LabPlatform) {
        platform.register("nav", NavSync) // relationships → tab set / landing (ui/nav/NavData.kt)
        platform.register("connections", dev.jeromeswannack.chineselearning.lab.ui.connections.ConnectionsSync) // E: my id + notifications (Tutor tab badge)
        platform.register("homework", dev.jeromeswannack.chineselearning.lab.data.homework.HomeworkSync) // E: homework, "From <tutor>", onboarding
        platform.register("teaching", dev.jeromeswannack.chineselearning.lab.ui.teaching.TeachingSync) // tutor dashboard + student pages (F)
        platform.register("shell", dev.jeromeswannack.chineselearning.lab.shell.HomeworkFeed) // widget + homework notification (package I)
        platform.register("library", dev.jeromeswannack.chineselearning.lab.ui.library.LibrarySync) // lesson library list (ui/library)
        // Add yours below, one line each (keep the order: what study needs offline first).
        platform.register("study-notes", dev.jeromeswannack.chineselearning.lab.ui.study.TutorNotes.Sync) // tutor notes on the card back (A)
        platform.register("study-audio", dev.jeromeswannack.chineselearning.lab.data.audio.NoteAudioFixer.Sync) // A: missing / broken clips of the upcoming queue, offline queue (background)
        platform.register("study-mc", dev.jeromeswannack.chineselearning.lab.ui.study.MultipleChoice.Sync) // multiple-choice options for offline listen cards (A)
        platform.register("study-mc-prefetch", dev.jeromeswannack.chineselearning.lab.data.study.McPrefetch.Sync) // multiple-choice options made ahead for the coming typing cards, read back on the next sync
        platform.register("real-voices-prefetch", dev.jeromeswannack.chineselearning.lab.data.realvoices.RealVoicesPrefetch.Sync) // 🎧 real-voices searches + listening question clips of the coming cards / homework (30 min)
        platform.register("context-scenes", dev.jeromeswannack.chineselearning.lab.data.contextscenes.ContextSceneStore.Sync) // 💬 Context mode: the listening cards' conversations, then their clips and pictures (background)
        platform.register("note-images", dev.jeromeswannack.chineselearning.lab.data.noteimages.NoteImages.Sync) // pictures on cards: download the ones not on the phone yet (offline study)
        platform.register("chars", dev.jeromeswannack.chineselearning.lab.data.chars.CharDict.Sync) // character sheet: dictionary records of the upcoming queue's characters (hourly)
        platform.register("study-time", dev.jeromeswannack.chineselearning.lab.data.study.StudyDayStore.Sync) // A: active study time per day → PUT /api/me/study-time
        platform.register("revisit", dev.jeromeswannack.chineselearning.lab.data.revisit.RevisitSync) // "revisit later": the gaps + Done-for-good events of lessons / readers
        platform.register("lessons", dev.jeromeswannack.chineselearning.lab.data.lessons.LessonsSync) // B: mini lessons (+ media)
        platform.register("readers", dev.jeromeswannack.chineselearning.lab.data.readers.ReadersSync) // B: graded readers (+ media)
        platform.register("quests", dev.jeromeswannack.chineselearning.lab.ui.quests.QuestsSync) // H: levels playable offline
        platform.register("picture-hunt", dev.jeromeswannack.chineselearning.lab.data.picturehunt.PictureHuntSync) // H: finished hunts + pictures, playable offline
        platform.register("calls", dev.jeromeswannack.chineselearning.lab.data.calls.CallsSync) // J: close orphaned call-recording pieces + push them
        platform.register("board-pages", dev.jeromeswannack.chineselearning.lab.data.calls.BoardPagesSync) // J: lesson board pages per relationship, readable offline
        platform.register("chats", dev.jeromeswannack.chineselearning.lab.ui.chats.ChatsSync) // the Chats tab inbox (/api/me/chats), offline + badge
        platform.register("folders", dev.jeromeswannack.chineselearning.lab.data.folders.FolderStore.Sync) // folders of decks / lessons / readers (after library + readers: re-applies pending moves)
        platform.register("analytics", dev.jeromeswannack.chineselearning.lab.data.analytics.AnalyticsSync) // usage events queued offline → POST /api/me/usage-events
        platform.register("audio-lessons", dev.jeromeswannack.chineselearning.lab.data.audiolessons.AudioLessonsSync) // audio lessons: list + details, the MP3s kept for the train (last: downloads)
        platform.register("podcasts", dev.jeromeswannack.chineselearning.lab.data.podcasts.PodcastsSync) // 🎙 Podcasts: the list + transcripts of my episodes (audio only when opened)
        platform.register("clips", dev.jeromeswannack.chineselearning.lab.data.clips.ClipStore.Sync) // 🎬 Clips: a feed already on the phone kept fresh (hourly)
        platform.register("geography", dev.jeromeswannack.chineselearning.lab.data.geography.GeographyStore.Sync) // 🗺️ China map: the account's round results (both apps), merged in hourly
        platform.register("tone-ear-legacy", dev.jeromeswannack.chineselearning.lab.data.toneear.ToneEarLegacyUpload) // 🎧 Tone ear: the answers kept before syncing went up, once (new ones go through the outbox)
        platform.register("misheard", dev.jeromeswannack.chineselearning.lab.data.misheard.MisheardSync) // 👂 Things you misheard: the account's pairs and answers merged in, missing clips fetched
        platform.register("sentence-practice", dev.jeromeswannack.chineselearning.lab.data.sentences.SentencePracticeStore.Sync) // practice per example sentence: every device's 🎤 takes + hidden sentences, waiting "more sentences" asks
        platform.register("reader-recap", dev.jeromeswannack.chineselearning.lab.data.readers.WordRecapStore.Sync) // 📝 reader word recap: words switched to "Add to my long-term review" offline → cards
        platform.register("chat-listening", dev.jeromeswannack.chineselearning.lab.data.chat.ChatListeningStore.Sync) // listening mode settings + message clips for offline taps
        platform.register("claude-threads", dev.jeromeswannack.chineselearning.lab.data.claude.ClaudeThreads.Sync) // Claude threads started offline: server id once the outbox sent them, then their queued messages
        platform.register("watch", dev.jeromeswannack.chineselearning.lab.data.watch.WatchSync) // 📺 Watch: my videos + the transcripts of the ones opened (readable offline)
        platform.register("claude-thread-list", dev.jeromeswannack.chineselearning.lab.data.claude.ClaudeThreadList.Sync) // the Chats tab's Claude threads (?since=), listed offline
    }
}
