import type { ComponentType } from 'react';
import type { SettingIdOf } from '@shared/nav/menu';
import { NavRow } from '../../components/nav/NavRow';
import { NotificationsSection } from '../../components/NotificationsSection';
import { ChatSettingsSection, ClaudeTutorVisibilitySetting } from '../../components/ChatSettingsSection';
import { CardCheckSettingsSection } from '../../components/CardCheckSettingsSection';
import { ChatListeningSettings } from '../../components/chat/ChatListeningSettings';
import { CardControlsSettings } from '../../components/cardControls/CardControlsSettings';
import { AskClaudeLanguageSection } from '../../components/settings/AskClaudeLanguageSection';
import { DayRolloverSetting } from '../../components/settings/DayRolloverSetting';
import { FeedbackSettingsSection } from '../../components/settings/FeedbackSettingsSection';
import { ListeningSpeedSetting } from '../../components/settings/ListeningSpeedSetting';
import { DailyPlanSetting } from '../../components/settings/DailyPlanSetting';
import { MiniGoalSetting } from '../../components/settings/MiniGoalSetting';
import { NewCardOrderSection } from '../../components/settings/NewCardOrderSection';
import { PodcastFeedSection } from '../../components/settings/PodcastFeedSection';
import { RealVoicesSetting } from '../../components/settings/RealVoicesSetting';
import { RevisionBoxSetting } from '../../components/settings/RevisionBoxSetting';
import { SentenceStyleSetting } from '../../components/settings/SentenceStyleSetting';
import { SignOutSection } from '../../components/settings/SignOutSection';
import { SkipHandwritingSetting } from '../../components/settings/SkipHandwritingSetting';
import { StackRevisionsSetting } from '../../components/settings/StackRevisionsSetting';
import { ToneCheckSetting } from '../../components/settings/ToneCheckSetting';
import {
  AppModeSection, AudioQualitySections, BackupSection, CardPicturesSetting, DailyBudgetSection, DebugRows, FeatureRequestsSection, FullSyncRow,
  HardModeSetting, NewCharShimmerSetting, OfflineAudioLine, PassHardModeSetting, SentencesByEarSetting, SpokenAnswerSetting, StartOnSection,
  StudyFeelSetting, UpdateAppRow, UsageDataSection, WordTagsSetting,
} from './sections';

/** `card`: the control has no card of its own, the page draws one around it. */
export interface SettingView {
  View: ComponentType;
  card?: boolean;
}

/** The control of every setting the web app has (shared/nav/menu.ts SETTINGS decides where it shows). */
export const SETTING_VIEWS: Record<SettingIdOf<'web'>, SettingView> = {
  'new-cards': { View: DailyBudgetSection },
  'new-card-order': { View: NewCardOrderSection },
  'day-start': { View: DayRolloverSetting, card: true },
  'daily-plan': { View: DailyPlanSetting, card: true },
  'mini-goal': { View: MiniGoalSetting, card: true },
  'bury-siblings': { View: CardControlsSettings, card: true },

  'hard-mode': { View: HardModeSetting, card: true },
  'sentences-by-ear': { View: SentencesByEarSetting, card: true },
  'spoken-answers': { View: SpokenAnswerSetting, card: true },
  'tone-check': { View: ToneCheckSetting, card: true },
  'sentence-style': { View: SentenceStyleSetting, card: true },
  'word-tags': { View: WordTagsSetting, card: true },
  'card-pictures': { View: CardPicturesSetting, card: true },
  'new-characters': { View: NewCharShimmerSetting, card: true },
  'study-feel': { View: StudyFeelSetting, card: true },
  'card-check': { View: CardCheckSettingsSection, card: true },

  'homework-hard-mode': { View: PassHardModeSetting, card: true },
  revision: { View: RevisionBoxSetting, card: true },
  'stack-revisions': { View: StackRevisionsSetting, card: true },
  handwriting: { View: SkipHandwritingSetting, card: true },

  'listening-speed': { View: ListeningSpeedSetting, card: true },
  'real-voices': { View: RealVoicesSetting, card: true },
  'conversation-voices': {
    View: () => <NavRow icon="🗣️" label="Conversation voices" desc="Hear and choose the voices in lesson conversations" to="/settings/voices" />,
  },
  'podcast-feed': { View: PodcastFeedSection },

  'ask-claude-language': { View: AskClaudeLanguageSection },
  'chat-listening': { View: ChatListeningSettings, card: true },
  'chat-check': { View: ChatSettingsSection, card: true },
  'tutor-visibility': { View: ClaudeTutorVisibilitySetting, card: true },

  notifications: { View: NotificationsSection },

  'app-mode': { View: AppModeSection },
  'start-on': { View: StartOnSection },
  'offline-audio': { View: OfflineAudioLine },
  shake: { View: FeedbackSettingsSection, card: true },
  update: { View: UpdateAppRow },
  about: { View: () => <NavRow icon="ℹ️" label="About and licences" desc="Dictionaries and data the app uses" to="/about/licences" /> },

  backup: { View: BackupSection },
  'sign-out': { View: SignOutSection },

  'full-sync': { View: FullSyncRow },
  'sentence-coverage': {
    View: () => <NavRow icon="💬" label="Sentence coverage" desc="How many words have example sentences · make more now" to="/settings/sentences" />,
  },
  'audio-quality': { View: AudioQualitySections },
  'feature-requests': { View: FeatureRequestsSection },
  'usage-data': { View: UsageDataSection },
  debug: { View: DebugRows },
};
