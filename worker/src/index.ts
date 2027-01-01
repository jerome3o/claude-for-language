import { sweepBoardImages } from './services/calls/board-images';
import { Hono } from 'hono';
import oneChatRoutes, { mountMergedConversations } from './routes/one-chat';
import coachRoutes from './routes/coach';
import idiomsRoutes from './routes/idioms';
import phoneRoutes from './routes/phone';
import toneEarRoutes from './routes/tone-ear';
import misheardRoutes from './routes/misheard';
import contextSceneRoutes from './routes/context-scenes';
import { runContextSceneCron, runSceneJob, type ContextSceneMessage } from './services/context-scenes';
import geographyRoutes from './routes/geography';
import { runToneSentenceJob, type ToneEarJobMessage } from './services/tone-ear';
import conversationHelpRoutes, { conversationAudioPublic } from './routes/conversation-help';
import addWordsRoutes from './routes/add-words';
import { runLessonRequest, type LessonRequestQueueMessage } from './services/lesson-requests';
import memeReviewRoutes from './routes/meme-review';
import clipsRoutes from './routes/clips';
import { handleClipMessage, type ClipQueueMessage } from './services/clips/job';
import { ensureMonthlyMemeIssue, handleMemeIssueMessage, type MemeReviewQueueMessage } from './services/meme-review/job';
import { runMemeLessonJob } from './services/meme-review/lesson';
import { runIdiomJob, type IdiomQueueMessage } from './services/idioms';
import messageTranslateRoutes from './routes/message-translate';
import youSaidEnglishRoutes from './routes/you-said-english';
import { cors } from 'hono/cors';
import Anthropic from '@anthropic-ai/sdk';
import { Env, Rating, User, CardQueue, SentenceBriefExplanation, SentenceSetMessage, QuestGenerationMessage, PictureHuntJobMessage, TutorNotesJobMessage, CreateConversationRequest, CLAUDE_AI_USER_ID, ConversationTTSRequest, ConversationTTSResponse, CheckMessageResponse, GenerateReaderRequest, DifficultyLevel, ImageGenerationMessage, CustomLessonImageMessage, StoryGenerationMessage, VocabularyItem } from './types';
import * as db from './db/queries';
import { reconcileCardSentencesForUser } from './db/card-sentence';
import * as content from './services/content';
import { enqueueSentenceSet, enqueueSentenceTopUp, ensureSentenceClueAudio, enqueueClueAudio, ContentError } from './services/content';
import { listenTopUpCounts, listenTopUpPlan, needsSentenceTopUp, topUpCount } from '@shared/study/listenContext';
import { appOf } from '@shared/es/app';
import { APP_MODES, parseAppMode } from '@shared/nav/appMode';
import { handleEsJobsBatch, type EsJobMessage } from './services/es/jobs';
import esRoutes from './routes/es';
import esVoiceSamplesPublic from './routes/es/samples';
import { naturalSentenceCount } from '@shared/study/sentenceFocus';
import { sentenceLearnerContext } from './services/sentence-learner-context';
import { SENTENCE_TOPUP_MAX, SENTENCE_TOPUP_MIN, freshTopUpCount } from '@shared/study/sentenceHistory';

/** An older app's "every sentence known" ask (reason 'known') gets this many more. */
const SENTENCE_KNOWN_TOPUP_COUNT = 4;
/**
 * The "Listen in context" / "Or say a sentence" top-ups stop once a word holds this many sentences (card
 * sentence + set) — they use sentences up (each showing wants fresh ones), so the cap is generous.
 */
const SENTENCE_SET_MAX_TOTAL = 120;
import { DEFAULT_STUDY_BUDGET, pickStudyBudgetUpdate, pickNewCardOrderUpdate, daysToIntroduce, isSourceDeckKey, SOURCE_DECK_KEYS } from '@shared/decks';
import { parseVoiceGender, chatReadAloudVoice, chatReadAloudSpeed } from '@shared/chats';
import { cachedConversationTTS, practiceClipStored } from './services/tts-cache';
import { geographyClipsCron } from './services/geography-clips';
import { enqueueClip, enqueueNoteClips, handleTtsBatch, type TtsQueueMessage } from './services/tts/queue';
import { ensureClip } from './services/tts/clips';
import { discardSentencePreview, previewSentenceClip, remakeSentenceClip, sentenceAudioChoices, useSentencePreview } from './services/tts/remake';
import { storedClipPolicy } from './services/tts/config';
import { runAudioCron } from './services/tts/cron';
import { calculateSM2 } from './services/sm2';
import {
  scheduleCard,
  getIntervalPreview,
  DEFAULT_DECK_SETTINGS,
  parseLearningSteps,
} from './services/anki-scheduler';
import { fakeGeneratedDeck } from './services/generate-deck-fake';
import { generateDeck, suggestCards, checkUserMessage, generateIDontKnowOptions } from './services/ai';
import { ClaudeContextError, discussTurns, proposedFlashcards, runClaudeTurn } from './services/claude-agent';
import { analyzeSentence } from './services/sentence';
import { coachSentence } from './services/sentence-coach';
import { StructuredCallError } from './services/structured-call';
import { PLAYABLE_LESSON_VOICE_IDS } from '@shared/lesson';
import { ensureMcOptions, loadOwnNotes, mcCharacters, MC_PREFETCH_MAX, notesNeedingMc, runMcPrefetch } from './services/multiple-choice';
import { SONNET_MODEL } from './services/models';
import { explainSentence } from './services/sentence-explain';
import { generateSentenceSet } from './services/sentence-set';
import { generateQuestWorld } from './services/quest';
import pictureHuntRoutes from './routes/picture-hunts';
import nameItRoutes, { mountNameItPublic } from './routes/name-it';
import noteImageRoutes from './routes/note-images';
import { generateNoteImage, handleNoteImageMessage, type NoteImageMessage } from './services/note-images';
import audioLessonRoutes from './routes/audio-lessons';
import audioLessonFeedbackRoutes from './routes/audio-lesson-feedback';
import { podcastPublic, podcastMe } from './routes/podcast';
import { podcastsRoutes, podcastSourcePublic, handlePodcastQueueMessage } from './routes/podcasts';
import { watchRoutes, handleWatchQueueMessage } from './routes/watch';
import { runHuntJob, runNameItJob } from './services/name-it';
import type { QuestDifficulty } from './services/quest';
import type { QuestWorld } from '@shared/quest';
import { explainSentenceBriefly } from './services/sentence-explain-brief';
import { repairSentencePinyin, repairUserSentencePinyinSoon, SENTENCE_PINYIN_CHECK_VERSION } from './services/sentence-pinyin';

/** Repair passes (≤ 1,000 rows each) one cron run makes over stored sentence rows. */
const SENTENCE_PINYIN_CRON_PASSES = 5;
import { runCoachReply, type CoachReplyMessage } from './services/coach-replies';
import { runThreadTurn, type ClaudeTurnQueueMessage } from './services/claude-agent/thread-turn';
import { syncDiscussionThread } from './services/claude-agent/backfill';
import { rememberInBackground, rememberThread, runClaudeMemoryCron } from './services/claude-agent/memory';
import { normalizeHanzi } from '@shared/import/parse';
import { generatePracticeSession } from './services/practice';
import type { PracticeSessionContent, GrammarPoint } from './services/practice';
import { generateStory, generatePageImage, getDailyStoryLens } from './services/graded-reader';
import { pickStoryDecks, resolveStoryWords, retriesAsDueWords } from './services/story-words';
import { chinesePunctuation } from '@shared/chinese/punctuation';
import { fakeStory, fakeStoryWordsClient } from './services/graded-reader-fake';
import { TIMED_OUT_MESSAGE, atMost, handleReaderPicture, healWrittenReaders, markReadyIfWritten, waitForQueuedPicture } from './services/reader-pictures';
import { fixSpecPinyin, logPinyinFixes, pinyinSources, type PinyinFix } from './services/pinyin-check';
import { createCustomLessonFromSpec, updateCustomLessonFromSpec } from './services/custom-lesson';
import askClaudeRoutes from './routes/ask-claude';
import claudeThreadsRoutes from './routes/claude-threads';
import myClaudeThreadsRoutes from './routes/my-claude-threads';
import claudeTutorViewRoutes from './routes/claude-tutor-view';
import { parseTutorVisibility } from '@shared/claude/visibility';
import { shapeNoteQuestion } from './services/ask-claude';
import { noteQuestionRows } from './services/claude-agent/card-questions';
import { parseAskLanguage, parseAskListening } from '@shared/study/askClaude';
import { runStorageCleanup, DEFAULT_MIN_AGE_DAYS } from './services/admin/storage-cleanup';
import { handleLessonImageMessage, lessonImageHash, normalizeImagePrompt, LESSON_IMAGE_PREFIX, type LessonImageMessage } from './services/lesson-images';
import lessonEditor from './routes/lesson-editor';
import readerEditor from './routes/reader-editor';
import readerQueueRoutes from './routes/reader-queue';
import { placeNewReader, readerQueuePositions, withQueuePositions } from './services/reader-queue';
import { isReaderQueuePlacement } from '@shared/reader/queue';
import { loadMessageForMember, touchMessage, ChatMessageError } from './services/chat/messages';
import { storeAudio, getAudio, deleteAudio, getRecordingKey, ownRecordingKey, generateTTS, parseByteRange, resolveServedRange, classifyMp3, DEFAULT_TTS_SPEED, DEFAULT_MINIMAX_VOICE } from './services/audio';
import {
  getGoogleAuthUrl,
  exchangeCodeForTokens,
  getGoogleUserInfo,
  encodeOAuthState,
  authAppFor,
  parseOAuthState,
  parseNativeAuthClient,
  authRedirectUrl,
  updateRequiredPage,
  createAuthCode,
  parseAuthChallenge,
  isVerifiedGoogleEmail,
  createSessionCookie,
  parseSessionCookie,
  getSessionWithUser,
  createStateCookie,
  clearStateCookie,
  parseStateCookie,
  generateState,
  getAllUsersWithStats,
} from './services/auth';
import { notifyNewUser, notifyAccessRequest } from './services/notifications';
import { authMiddleware, adminMiddleware } from './middleware/auth';
import { mediaRoutes, mediaPathFor, serveAudio } from './routes/media';
import { costGuard } from './middleware/cost-guard';
import testAuth from './routes/test-auth';
import invitesRoutes from './routes/invites';
import onboardingRoutes from './routes/onboarding';
import { signInGoogleUser } from './services/google-sign-in';
import { isPlausibleInviteToken, userMayInvite, normalizeEmail } from './db/invite-queries';
import insightsRoutes from './routes/insights';
import scheduledLessonsRoutes from './routes/scheduled-lessons';
import calendarRoutes from './routes/calendar';
import recordingNotesRoutes from './routes/recording-notes';
import cardFlagsRoutes from './routes/card-flags';
import claudeChatsRoutes from './routes/claude-chats';
import tutorDashboardRoutes from './routes/tutor-dashboard';
import sharedReadersRoutes from './routes/shared-readers';
import homeworkRemovalRoutes from './routes/homework-removal';
import materialsRoutes from './routes/materials';
import readerWordsRoutes from './routes/reader-words';
import charsRoutes from './routes/chars';
import { segmentReader, PATIENT_RETRY_WAITS_MS, repairStoryPunctuation } from './services/reader-words';
import wordImportRoutes from './routes/word-import';
import callsRoutes, { mountCallSocket } from './routes/calls';
import guestLinkRoutes, { mountGuestCallPublic } from './routes/guest-calls';
import groupClassesRoutes, { mountGroupSocket } from './routes/group-classes';
import inPersonRoutes, { mountPlayPublic } from './routes/in-person';
import partyRoutes, { mountPartyPublic } from './routes/party';
import gameHistoryRoutes from './routes/game-history';
import boardPagesRoutes from './routes/board-pages';
import pushRoutes from './routes/push';
import { emailPublic, emailPrefs } from './routes/email-prefs';
import { HOMEWORK_EMAIL_CRON, runAssignedEmail, runHomeworkEmailCron, type HomeworkEmailMessage } from './services/homework-emails';
import linkPreview from './routes/link-preview';
import chatLiveRoutes, { mountLiveSocket } from './routes/chat-live';
import retiredPracticeChatRoutes from './routes/retired-practice-chat';
import chatListeningRoutes from './routes/chat-listening';
import chatMessagesRoutes from './routes/chat-messages';
import chatLearningRoutes from './routes/chat-learning';
import profileRoutes from './routes/profile';
import { handleCallQueueMessage, sweepStaleCallProcessing } from './services/calls/processing';
import type { CallProcessingMessage } from './types';
import noteSearchRoutes from './routes/note-search';
import transcriptionRoutes from './routes/transcription';
import { tutorNotesRoutes } from './routes/tutor-notes';
import debugReportsRoutes from './routes/debug-reports';
import lessonImagesRoutes from './routes/lesson-images';
import conversationVoicesRoutes from './routes/conversation-voices';
import { getConversationVoiceSettings } from './services/conversation-voices';
import { conversationAudioSource, getConversationAudioPrefs } from './services/conversation-audio';
import { conversationVoiceProvider, isConversationDelivery, removedVoiceReason } from '@shared/tts';
import studentProfileRoutes from './routes/student-profile';
import preparedActivitiesRoutes from './routes/prepared-activities';
import studentStudyBudgetRoutes from './routes/student-study-budget';
import cardCheckRoutes from './routes/card-checks';
import { cardCheckEnabled, runDeckCheckJob, runNotesCheck, type CardCheckMessage } from './services/card-check';
import wordTagsRoutes from './routes/word-tags';
import { maybeBackfillWordTags, runWordTags } from './services/word-tags-ai';
import { polishExplanations, runRewriteJob, writeExplanation } from './services/explanation-rewrite';
import { explanationRewriteRoutes } from './routes/explanation-rewrite';
import { runCommaJob } from './services/sentence-commas/job';
import { sentenceScriptProblem } from '@shared/cards/sentenceScript';
import { sentenceCommaRoutes } from './routes/sentence-commas';
import { prepareNightly } from './services/prepared-activities/run';
import { enqueueRecordingCheck, runRecordingCheck, RetryLater, type RecordingCheckMessage } from './services/recording-checks';
import lessonAttemptsRoutes from './routes/lesson-attempts';
import instantFeedbackRoutes from './routes/instant-feedback';
import { insertLessonAttempt } from './db/lesson-attempt-queries';
import { sanitizeAttemptData } from '@shared/lesson';
import { homeworkRoutes } from './routes/homework';
import { homeworkLibraryRoutes } from './routes/homework-library';
import { homeworkDraftRoutes } from './routes/homework-drafts';
import adminRoutes from './routes/admin';
import audioBackfillRoutes from './routes/audio-backfill';
import transcriptTimingRoutes from './routes/transcript-timing';
import realVoicesRoutes from './routes/real-voices';
import userAudioRoutes, { userAudioMediaPublic, userAudioSourcePublic, userVideoMediaPublic } from './routes/user-audio';
import recordingCardsRoutes from './routes/recording-cards';
import { isRecordingCardsMessage, runRecordingCardsJob } from './services/recording-cards';
import { isUserAudioMessage, runUserAudioJob } from './services/user-audio';
import { isRealVoicesIndexMessage, runRealVoicesIndex, runRealVoicesBackfillCron, REAL_VOICES_BACKFILL_CRON } from './services/real-voices/job';
import { realVoicesEnabled, realVoicesSetting } from './services/real-voices/setting';
import { runTimingCheckJob } from './services/transcript-timing/job';
import { runCalibration, type CalibrationMessage } from './services/pronunciation/calibration';
import toneCheckAdminRoutes from './routes/tone-check-admin';
import audioSettingsRoutes from './routes/audio-settings';
import studyTimeRoutes from './routes/study-time';
import foldersRoutes from './routes/folders';
import studyBumpsRoutes from './routes/study-bumps';
import cardHoldsRoutes from './routes/card-holds';
import skipHandwritingRoutes from './routes/skip-handwriting';
import revisionBoxRoutes from './routes/revision-box';
import { getRevisionBoxMinutes, getStackRevisions } from './services/revision-box';
import miniGoalRoutes from './routes/mini-goal';
import dailyPlanRoutes from './routes/daily-plan';
import { getDailyPlan } from './services/daily-plan';
import { getMiniGoal } from './services/mini-goal';
import dayRolloverRoutes from './routes/day-rollover';
import listeningSpeedRoutes from './routes/listening-speed';
import { getListeningSpeed } from './services/listening-speed';
import { pickClipChoice } from '@shared/tts/clipChoice';
import sentenceStyleRoutes from './routes/sentence-style';
import { getSentenceStyle } from './services/sentence-style';
import pronunciationRoutes from './routes/pronunciation';
import { getToneCheckMode } from './services/pronunciation/setting';
import cardForgetsRoutes from './routes/card-forgets';
import studyQueueRoutes from './routes/study-queue';
import sentencePracticeRoutes from './routes/sentence-practice';
import { listForgets } from './services/card-forgets';
import { checkCardStatesIfDue, recomputeCards } from './services/card-state';
import reviewEventRoutes from './routes/review-events';
import revisitRoutes from './routes/revisit';
import { LEGACY_REVISIT_SETTINGS, listRevisitEvents } from './services/revisit';
import { backfillCompletionOutcomes, outcomeForUpload, setCompletionOutcome } from './services/lesson-revision';
import { parseRunOutcome } from '@shared/study/lessonRevision';
import { getNewCardOrderInfo, setNewCardOrder } from './services/new-card-order';
import { listActiveBumps } from './services/study-bumps';
import { accessRequestSpamReason } from '@shared/security/accessRequestSpam';
import { getBurySiblings, listActiveHolds } from './services/card-holds';
import { getSkipHandwriting } from './services/skip-handwriting';
import { getDayRolloverHour, getStudyDayUser, userProgressShiftMinutes } from './services/study-day';
import { parseTzOffset } from './services/tutor-dashboard';
import upNextRoutes from './routes/up-next';
import { listUpNext } from './services/up-next';
import { FolderError, fileItem, listFolders, resolveFolderId } from './services/folders';
import analyticsRoutes from './routes/analytics';
import pinyinScanRoutes from './routes/pinyin-scan';
import { requestLog, bindAnalyticsScope } from './services/analytics/request-log';
import { runInScope } from './services/analytics/scope';
import { installAiUsageCapture } from './services/analytics/ai-usage';
import { trackServer } from './services/analytics/server-events';
import { pruneUsageEvents } from './services/analytics/usage';
import { runTutorNotesJob } from './services/tutor-notes-agent';
import { runAudioLessonJob, type AudioLessonJobMessage } from './services/audio-lessons/job';
import { runCompanionJob } from './services/companion-lesson';
import { queueRerendersOnce, RERENDER_FORMATS, rerenderAudioLesson } from './services/audio-lessons/rerender';
import { applyLessonUnlocks, lessonUnlockFields, validateUnlockForUser, MAX_UNLOCK_EVENTS } from './services/lesson-unlock';
import { deleteReaderWithImages } from './services/shared-readers';
import {
  createRelationship,
  getMyRelationships,
  acceptRelationship,
  removeRelationship,
  getRelationshipById,
  getStudentProgress,
  getStudentDailyProgress,
  getStudentDayCards,
  getStudentCardReviews,
  getMyDailyProgress,
  getMyDayCards,
  getMyCardReviews,
  ensureClaudeRelationship,
  getOtherUserId,
  cancelPendingInvitation,
  processPendingInvitations,
} from './services/relationships';
import { sendInvitationEmail, sendConnectionRequestEmail } from './services/email';
import {
  getConversations,
  migratedPracticeChatIds,
  createConversation,
  getConversationById,
  getMessages,
  sendMessage,
  shareDeck,
  getSharedDecks,
  studentShareDeck,
  getStudentSharedDecks,
  unshareStudentDeck,
  getDeckTutorShares,
  getChatContext,
  buildFlashcardPrompt,
  buildResponseOptionsPrompt,
  getMessageDiscussion,
  saveMessageDiscussion,
} from './services/conversations';
import { getSharedDeckProgress, getStudentSharedDeckProgress, getOwnDeckProgress } from './services/shared-deck-progress';
import { fireFeatureRequestRoutine, ownScreenshotUrl, screenshotImageType, serveScreenshot } from './services/feature-requests';
import { lessonNoteFileType, LESSON_NOTE_FILE_TYPES } from './services/lesson-note-files';
import { applyStoredFileHeaders } from './services/stored-file-headers';
import { allowedCorsOrigin, corsExtraOrigins } from './services/cors-origins';
import { googleRedirectUri, knownWebOrigin, signInFallbackUrl, webAppUrl } from './services/hosts';
import { cleanupExpiredSessions, cleanupExpiredAuthCodes } from './services/auth';
import { cleanupEmailLogin } from './services/email-login';
import authSessionRoutes from './routes/auth-session';
import authEmailRoutes from './routes/auth-email';
import cspReportRoutes from './routes/csp-report';
import feedbackRoutes from './routes/feedback';
import securityRoutes from './routes/security';
import { securityLog } from './services/security/middleware';
import { pruneSecurityEvents, recordFromContext } from './services/security/log';
import { runWeeklySecurityReport, securityReportDue } from './services/security/report';
import { shapeFeatureRequest } from './services/feedback';
import { CreateRelationshipRequest, ShareDeckRequest, StudentShareDeckRequest, GenerateFlashcardRequest, LandingPage, LANDING_PAGES } from './types';

// Extend Hono context to include user
declare module 'hono' {
  interface ContextVariableMap {
    user: User;
  }
}

const app = new Hono<{ Bindings: Env }>();

// Usage analytics (docs/ANALYTICS.md): every Anthropic / Gemini call's tokens + cost,
// and one structured log line per request for Workers Observability.
installAiUsageCapture();
app.use('*', requestLog);
// The security log's status-based half (docs/ANALYTICS.md "Security log & weekly report"): request /
// 5xx counters + 401 / 403 / 404-probe / 429 events, written in waitUntil after the response.
app.use('*', securityLog);

/** A content-service refusal (bad input, not yours, not found) as an HTTP response. */
function contentErrorResponse(c: { json: (body: unknown, status: number) => Response }, err: unknown): Response | null {
  if (err instanceof ContentError) {
    return c.json({ error: err.message, ...(err.problems ? { problems: err.problems } : {}) }, err.status);
  }
  return null;
}

// CORS middleware - credentials for cookie-based auth, only for the apps' own origins
// (services/cors-origins.ts); any other origin gets no Access-Control-Allow-Origin.
app.use('/api/*', cors({
  origin: (origin, c) => allowedCorsOrigin(origin, corsExtraOrigins(c.env as Env)),
  credentials: true,
}));

// Health check (public)
app.get('/api/health', (c) => c.json({ status: 'ok' }));

// ============ Auth Routes (public) ============

app.get('/api/auth/login', (c) => {
  // An invite token from /join/<token> rides along in the state so the callback
  // can admit a brand-new account and bind it to the inviter.
  const inviteParam = c.req.query('invite');
  const inviteToken = isPlausibleInviteToken(inviteParam) ? inviteParam : null;
  // A native app (android-lab, desktop) gets the result back on its own URL scheme.
  const native = parseNativeAuthClient(c.req.query('client'), c.req.query('nonce'));
  // PKCE challenge of a verifier the app kept: the sign-in then ends with a one-time
  // code for /api/auth/exchange, never the session token in a URL (services/auth.ts).
  const challenge = parseAuthChallenge(c.req.query('challenge'));
  const isSecure = c.req.url.startsWith('https');
  // The web app this sign-in started from (it has two addresses, services/hosts.ts): its
  // `return_to`, else the Referer's origin — only a known one; never an open redirect.
  const webOrigin = native ? null
    : knownWebOrigin(c.req.query('return_to'), c.env, c.req.url) ?? knownWebOrigin(c.req.header('Referer'), c.env, c.req.url);
  // Which app's account (docs/SPANISH_APP.md "Accounts"): `app=es` from the Spanish app's client;
  // nothing = the Chinese app, as before. A contradiction is refused before Google is involved.
  const signInApp = authAppFor(c.req.query('app'), native);
  if (!signInApp) {
    if (!native) return c.json({ error: 'This sign-in is for another app' }, 400);
    return Response.redirect(authRedirectUrl(signInFallbackUrl(c.env, c.req.url), native, { error: 'wrong_app' }), 302);
  }
  // Required (Nov 2026): without it the old hand-off put the session token in a URL.
  // An app too old to send one is told to update instead of being signed in.
  if (!challenge) {
    const frontendUrl = webOrigin ?? signInFallbackUrl(c.env, c.req.url);
    // A web page from before the code exchange can't show `error=update_required` (an empty red
    // box and a sign-in that loops): it gets a page of its own on this origin instead.
    if (!native) return updateRequiredPage(frontendUrl);
    return Response.redirect(authRedirectUrl(frontendUrl, native, { error: 'update_required' }), 302);
  }
  const state = encodeOAuthState(generateState(), inviteToken, native, challenge, webOrigin, signInApp);

  // Google comes back to the API host this sign-in started on, if it is a known one.
  const redirectUri = googleRedirectUri(c.req.url, c.env);

  const authUrl = getGoogleAuthUrl(c.env, state, redirectUri);

  return new Response(null, {
    status: 302,
    headers: {
      'Location': authUrl,
      'Set-Cookie': createStateCookie(state, isSecure),
    },
  });
});

app.get('/api/auth/callback', async (c) => {
  const code = c.req.query('code');
  const state = c.req.query('state');
  const error = c.req.query('error');

  const isSecure = c.req.url.startsWith('https');
  // Only decides WHERE the result goes (web app or native app scheme); the state
  // itself is verified against the cookie below before anything is trusted, and the
  // web origin it carries is re-checked against the allowlist (services/hosts.ts).
  const { native, webOrigin } = parseOAuthState(state);
  const frontendUrl = knownWebOrigin(webOrigin, c.env, c.req.url) ?? signInFallbackUrl(c.env, c.req.url);
  const redirectTo = (params: Record<string, string>) => authRedirectUrl(frontendUrl, native, params);

  console.log('[Auth Callback] Starting callback handler', { isSecure, frontendUrl, native: native?.client ?? null });

  // Handle OAuth errors
  if (error) {
    console.error('[Auth Callback] OAuth error:', error);
    recordFromContext(c, { kind: 'oauth.error', pathClass: 'oauth_error' });
    return Response.redirect(redirectTo({ error: 'oauth_error' }), 302);
  }

  if (!code || !state) {
    console.error('[Auth Callback] Missing code or state');
    recordFromContext(c, { kind: 'oauth.error', pathClass: 'missing_params' });
    return Response.redirect(redirectTo({ error: 'missing_params' }), 302);
  }

  // Verify state
  // Never log the cookie or the state: the state carries the invite token.
  const cookieHeader = c.req.header('Cookie') || null;
  const cookieState = parseStateCookie(cookieHeader);
  if (state !== cookieState) {
    console.error('[Auth Callback] State mismatch');
    recordFromContext(c, { kind: 'oauth.state_mismatch', pathClass: cookieState ? 'mismatch' : 'no_cookie' });
    return Response.redirect(redirectTo({ error: 'invalid_state' }), 302);
  }

  try {
    // Determine redirect URI (must match what was used in login: the same function)
    const redirectUri = googleRedirectUri(c.req.url, c.env);
    console.log('[Auth Callback] Redirect URI:', redirectUri);

    // Exchange code for tokens
    const tokens = await exchangeCodeForTokens(c.env, code, redirectUri);
    console.log('[Auth Callback] Got tokens');

    // Get user info from Google
    const googleUser = await getGoogleUserInfo(tokens.access_token);
    console.log('[Auth Callback] Got Google user');

    // Create or update user in database — sign-up is invite-only.
    // Every email-based decision (admin, the email match, email-bound invites) needs
    // Google to have verified the address; the google_id match doesn't.
    const emailVerified = isVerifiedGoogleEmail(googleUser);
    const isAdminEmail = emailVerified && !!c.env.ADMIN_EMAIL && normalizeEmail(googleUser.email) === normalizeEmail(c.env.ADMIN_EMAIL);
    console.log('[Auth Callback] Is admin?', isAdminEmail);
    const { inviteToken, challenge } = parseOAuthState(state);
    // /api/auth/login refuses a sign-in without a challenge, so one missing here is a
    // state from before that rule: nothing is created, the app is told to update.
    if (!challenge) {
      if (!native) return updateRequiredPage(frontendUrl);
      return Response.redirect(redirectTo({ error: 'update_required' }), 302);
    }

    // Which app's account (the state carries it, checked against the cookie above): the same
    // Google account has one account per app (docs/SPANISH_APP.md "Accounts").
    const signInApp = parseOAuthState(state).app;
    if (!signInApp || authAppFor(signInApp, native) !== signInApp) {
      recordFromContext(c, { kind: 'oauth.error', pathClass: 'wrong_app' });
      return Response.redirect(redirectTo({ error: 'wrong_app' }), 302);
    }

    const outcome = await signInGoogleUser(c.env.DB, googleUser, {
      app: signInApp,
      inviteToken,
      adminEmail: c.env.ADMIN_EMAIL,
      isAdminEmail,
      emailVerified,
    });
    if (outcome.kind === 'refused') {
      // The security log: a refused sign-in (= an access request, or an invite whose last use was taken).
      recordFromContext(c, { kind: 'signin.refused', pathClass: outcome.params.signup ?? 'refused', email: googleUser.email, app: signInApp, detail: { email_verified: emailVerified, first_request: outcome.firstAccessRequest } });
      // No ping for a request of the generated bot shape (shared/security/accessRequestSpam.ts): it is still listed, under "Likely bots".
      if (outcome.firstAccessRequest && c.env.NTFY_TOPIC && !accessRequestSpamReason({ email: googleUser.email })) {
        c.executionCtx.waitUntil(notifyAccessRequest(c.env.NTFY_TOPIC, { email: googleUser.email, name: googleUser.name }, signInApp));
      }
      const headers = new Headers();
      headers.set('Location', redirectTo(outcome.params));
      headers.append('Set-Cookie', clearStateCookie(isSecure));
      return new Response(null, { status: 302, headers });
    }
    const { user, isNewUser, joinPath } = outcome;
    console.log('[Auth Callback] User:', { id: user.id, isNewUser });
    recordFromContext(c, { kind: 'signin.success', pathClass: `google:${native?.client ?? 'web'}`, userId: user.id, email: user.email, app: signInApp, detail: { new_user: isNewUser } });

    // Send notification for new users (in background)
    if (isNewUser && c.env.NTFY_TOPIC) {
      c.executionCtx.waitUntil(notifyNewUser(c.env.NTFY_TOPIC, user));
    }

    // The Chinese app's tutoring (relationships, the Claude tutor) is not part of the Spanish app.
    if (signInApp === 'zh') {
      // Process pending invitations on every login (auto-connect with inviters)
      // This handles: new signups, existing users who were invited later,
      // and re-invites where a new pending_invitation was created after the user already existed.
      c.executionCtx.waitUntil(
        processPendingInvitations(c.env.DB, user).then(count => {
          if (count > 0) {
            console.log(`[Auth Callback] Created ${count} relationship(s) from pending invitations for user ${user.id}`);
          }
        }).catch(err => {
          console.error('[Auth Callback] Failed to process pending invitations:', err);
        })
      );

      // Ensure user has a Claude AI tutor relationship (in background)
      c.executionCtx.waitUntil(
        ensureClaudeRelationship(c.env.DB, user.id).catch(err => {
          console.error('[Auth Callback] Failed to create Claude relationship:', err);
        })
      );
    }

    // The app gets a one-time code bound to its PKCE challenge and trades it for the
    // session at POST /api/auth/exchange (the token itself never travels in a URL).
    const authCode = await createAuthCode(c.env.DB, user.id, challenge, native?.client ?? 'web');
    // The Spanish app has no /join page: it always lands on its own scheme with the code.
    const redirectUrl = authRedirectUrl(frontendUrl, native, { code: authCode }, signInApp === 'zh' ? joinPath : '');
    console.log('[Auth Callback] Redirecting with a one-time code');

    const headers = new Headers();
    headers.set('Location', redirectUrl);
    headers.append('Set-Cookie', clearStateCookie(isSecure));

    return new Response(null, {
      status: 302,
      headers,
    });
  } catch (error) {
    console.error('[Auth Callback] Error:', error);
    recordFromContext(c, { kind: 'oauth.error', pathClass: 'auth_failed' });
    return Response.redirect(redirectTo({ error: 'auth_failed' }), 302);
  }
});

// POST /api/auth/exchange, /api/auth/logout (revokes the Bearer session), /api/auth/logout-all.
app.route('/api', authSessionRoutes);
// POST /api/auth/email/start, /api/auth/email/verify: sign in with an e-mail code (Google is blocked in
// mainland China) — the same invite-only gate, ending in the same /api/auth/exchange (docs/AUTH.md).
app.route('/api', authEmailRoutes);
// POST /api/csp-report: the web app's CSP violation reports (frontend/public/_headers), public.
app.route('/api', cspReportRoutes);

app.get('/api/auth/me', async (c) => {
  // Try Authorization header first (preferred for cross-origin)
  const authHeader = c.req.header('Authorization');
  let sessionId: string | null = null;

  if (authHeader?.startsWith('Bearer ')) {
    sessionId = authHeader.slice(7);
    console.log('[Auth Me] Got session from Authorization header');
  } else {
    // Fallback to cookie (for same-origin or when cookies work)
    const cookieHeader = c.req.header('Cookie') || null;
    sessionId = parseSessionCookie(cookieHeader);
  }
  console.log('[Auth Me] Session ID:', sessionId ? 'found' : 'not found');

  if (!sessionId) {
    console.log('[Auth Me] No session ID found, returning 401');
    return c.json({ error: 'Not authenticated' }, 401);
  }

  const result = await getSessionWithUser(c.env.DB, sessionId);
  console.log('[Auth Me] Session lookup result:', result ? 'found' : 'not found');

  if (!result) {
    console.log('[Auth Me] Session not found in DB, returning 401');
    return c.json({ error: 'Not authenticated' }, 401);
  }

  // Return user without sensitive fields
  const { user } = result;
  return c.json({
    id: user.id,
    email: user.email,
    name: user.name,
    picture_url: user.picture_url,
    role: user.role,
    is_admin: !!user.is_admin,
    can_invite: userMayInvite(user),
    bio: user.bio || null,
    // Profile screen fields (routes/profile.ts); name / picture_url above are already the edited ones.
    about: user.about || null,
    time_zone: user.time_zone || null,
    // Whose voice reads my chat messages aloud (shared/chats/voice.ts).
    voice_gender: parseVoiceGender(user.voice_gender),
    picture_source: user.picture_source || 'google',
    landing_page: user.landing_page || null,
    // "Use the app as": 'learner' | 'teacher', null = automatic (shared/nav/appMode.ts).
    app_mode: parseAppMode(user.app_mode),
    // Video-call alerts: 'ring' (ring in the app + push) or 'silent' (banner only).
    call_alerts: (user as { call_alerts?: string | null }).call_alerts === 'silent' ? 'silent' : 'ring',
    // A new chat message also sends an e-mail (Settings → Notifications; the e-mail's own "Turn off" link).
    email_chat_messages: (user as { email_chat_messages?: number | null }).email_chat_messages !== 0,
    // Homework e-mails: "<tutor> sent you homework" + "due tomorrow" (docs/HOMEWORK.md §12; Settings → Notifications).
    email_homework: (user as { email_homework?: number | null }).email_homework !== 0,
    // "Check my Chinese automatically" in the chat: true / false, null = the default (on for the learner side).
    chat_auto_check: (() => {
      const v = (user as { chat_auto_check?: number | null }).chat_auto_check;
      return v === null || v === undefined ? null : v !== 0;
    })(),
    // "Ask Claude answers in": 'zh' | 'en', null = the default (Chinese; shared/study/askClaude.ts).
    ask_claude_language: parseAskLanguage((user as { ask_claude_language?: string | null }).ask_claude_language),
    // Ask Claude 🎧 Listen first: Claude's Chinese answers arrive hidden — tap plays, hold reveals.
    ask_claude_listening: parseAskListening((user as { ask_claude_listening?: number | null }).ask_claude_listening),
    // What my tutor can read of my chats with Claude: 'card_only' (default) | 'all' | 'none' (shared/claude/visibility.ts).
    claude_tutor_visibility: parseTutorVisibility((user as { claude_tutor_visibility?: string | null }).claude_tutor_visibility),
    // "Check new words for mistakes" (services/card-check.ts): the stored choice (null = default)
    // and what applies now (the default is on for tutors).
    card_check_setting: (() => {
      const v = (user as { card_check?: number | null }).card_check;
      return v === null || v === undefined ? null : v !== 0;
    })(),
    card_check: await cardCheckEnabled(c.env.DB, user.id).catch(() => false),
    // Settings → Advanced → "Share usage data to help improve the app" (docs/ANALYTICS.md).
    share_usage: Number((user as { analytics_opt_out?: number | null }).analytics_opt_out) !== 1,
    // The learner's daily new-card budget across all decks (NULL = default).
    new_cards_per_day: user.new_cards_per_day ?? DEFAULT_STUDY_BUDGET.new_cards_per_day,
    secondary_cards_per_day: user.secondary_cards_per_day ?? DEFAULT_STUDY_BUDGET.secondary_cards_per_day,
    // The same with who set it (the learner or their tutor; shared/decks/tutor-budget.ts).
    study_budget: await db.getStudyBudgetInfo(c.env.DB, user.id).catch(() => null),
    // "Order new cards by" (Settings → New cards; shared/decks/new-card-order.ts) — cached on the device.
    new_card_order: await getNewCardOrderInfo(c.env.DB, user.id).catch(() => null),
    // "Don't show a word's other card types on the same day" (shared/decks/holds.ts) — cached on the device.
    bury_siblings: await getBurySiblings(c.env.DB, user.id).catch(() => false),
    // "Skip handwriting exercises" (shared/lesson/handwriting.ts) — cached on the device.
    skip_handwriting: await getSkipHandwriting(c.env.DB, user.id).catch(() => false),
    // "Revision a day" (minutes of Today's revision, 0 = Off; shared/study/revisionPool.ts) — cached on the device.
    revision_box_minutes: await getRevisionBoxMinutes(c.env.DB, user.id).catch(() => null),
    // "Revisions in the homework stack a day" (0 = Off; shared/homework/stack.ts) — cached on the device.
    stack_revisions_a_day: await getStackRevisions(c.env.DB, user.id).catch(() => null),
    // 🎯 "Mini goal" (every 10 / 20 / 30 cards, 0 = Off; shared/study/miniGoal.ts) — cached on the device.
    mini_goal: await getMiniGoal(c.env.DB, user.id).catch(() => null),
    // 🗒️ Today's plan (shared/study/dailyPlan.ts) — cached on the device.
    daily_plan: await getDailyPlan(c.env.DB, user.id).catch(() => null),
    // Settings → "🎧 Real voices (experimental)" (docs/REAL_VOICES.md): what applies (default on for admins) + the stored choice.
    real_voices: realVoicesEnabled(user as { is_admin?: number; real_voices?: number | null }),
    real_voices_setting: realVoicesSetting(user as { real_voices?: number | null }),
    // "New day starts at" (0–6, default 4 am; shared/study/studyDay.ts) — cached on the device.
    day_rollover_hour: await getDayRolloverHour(c.env.DB, user.id).catch(() => null),
    // "Example sentence style" (standard / everyday / casual; shared/study/sentenceStyle.ts) — cached on the device.
    sentence_style: await getSentenceStyle(c.env.DB, user.id).catch(() => null),
    // "Tone check" (fussy / normal / off; shared/pronunciation/toneCheck.ts) — cached on the device.
    tone_check: await getToneCheckMode(c.env.DB, user.id).catch(() => null),
    // "Listening speed" (a fraction of natural speech, null = as made; shared/study/listeningSpeed.ts) — cached on the device.
    listening_speed: await getListeningSpeed(c.env.DB, user.id).catch(() => null),
    // Legacy "revisit later" settings (gone Oct 2026): fixed defaults for older app builds that still read them.
    revisit_settings: LEGACY_REVISIT_SETTINGS,
    // The voices this account's conversation exercises use (its own selection,
    // else the admin's, else the shipped defaults) — cached on the device.
    conversation_voices: (await getConversationVoiceSettings(c.env.DB, user.id).catch(() => null))?.enabled ?? null,
    // How many voices new sentence clips are spread over (docs/AUDIO.md "Voice pool"; 1 = the house voice only):
    // 🔁 New audio says "· another voice" with 2+ (it then picks another pool voice) — cached on the device.
    sentence_voice_pool: await storedClipPolicy(c.env).then((p) => Math.max(1, p.pool?.length ?? 1)).catch(() => 1),
    // Speed / delivery / voices of conversation exercises + where clips come from now
    // (docs/AUDIO.md "Conversation audio") — cached on the device for offline playback.
    conversation_audio: await (async () => {
      try {
        const [prefs, source] = await Promise.all([getConversationAudioPrefs(c.env.DB, user.id), conversationAudioSource(c.env)]);
        return { prefs, ...source };
      } catch {
        return null;
      }
    })(),
  });
});

// E2E test auth routes (only enabled when E2E_TEST_MODE=true)
app.route('/api/test', testAuth);

// Apply auth middleware to all /api/* routes except auth routes
// Video-call WebSocket: authenticated by a short-lived join ticket, not the session (see routes/calls.ts).
mountCallSocket(app);
// Group classes (EXPERIMENTAL prototype): the GroupRoom WebSocket + leave beacon (see routes/group-classes.ts).
mountGroupSocket(app);
// 🤝 In-person games (docs/IN_PERSON_GAMES.md): the guest's join (by the link's token), the PlayRoom socket (a ticket),
// the owner-only recording — public routes (routes/in-person.ts).
mountPlayPublic(app);
// 🎉 Party games (docs/PARTY_GAMES.md): the family's join (by the link's token, or a phone's own seat key) and the
// PartyRoom socket (a ticket) — public routes (routes/party.ts).
mountPartyPublic(app);
// 🌍 Name It (docs/NAME_IT.md): a public game's JSON and picture, by its unguessable id (routes/name-it.ts).
mountNameItPublic(app);
// 🔗 Video-call guests (no account): peek / join the lobby by the link's token (in the BODY), then their own
// credential for the room ticket, TURN (once let in) and their invite (routes/guest-calls.ts, docs/VIDEO_CALLS.md "Guest links").
mountGuestCallPublic(app);
// Chat live socket: authenticated by a one-minute `live` ticket (see routes/chat-live.ts).
mountLiveSocket(app);
// "Turn off chat emails" links: the signed token in the URL is the credential (routes/email-prefs.ts).
app.route('/api/email', emailPublic);
// The private podcast feed of audio lessons: the token in the path is the credential (routes/podcast.ts).
app.route('/api/podcast', podcastPublic);
// Podcasts (docs/PODCASTS.md): an episode's audio for the transcription service, by a signed, expiring link.
app.route('/api/podcast-source', podcastSourcePublic);
// 🎧 My audio (docs/REAL_VOICES.md): the transcription service's signed link + the owner's file (media token / Bearer).
app.route('/api/user-audio-source', userAudioSourcePublic);
app.route('/api/user-audio-media', userAudioMediaPublic);
app.route('/api/user-video-media', userVideoMediaPublic);
app.route('/api/conversation-audio', conversationAudioPublic); // 💬 a kept conversation, owner only (docs/CONVERSATION_HELPER.md)
// The Spanish app's voice samples: one fixed public line per es-ES voice (routes/es/samples.ts, docs/SPANISH_APP.md "Audio").
app.route('/api/es-voice-samples', esVoiceSamplesPublic);

app.use('/api/*', authMiddleware);
// Hand the signed-in user + route pattern to analytics (server events, AI calls).
app.use('/api/*', bindAnalyticsScope);
// Per-user rate limits + the daily AI cost cap on costly endpoints (middleware/cost-guard.ts).
app.use('/api/*', costGuard);

// One chat per pair: merged-away conversation ids answer as the chat they became,
// and the conversation get / create / rename routes (routes/one-chat.ts).
mountMergedConversations(app);
// The Spanish app (docs/SPANISH_APP.md): its own sub-router and error handler; es accounts only
// (the auth middleware above already kept them to their allowlist, services/es/app-guard.ts).
app.route('/api/es', esRoutes);
app.route('/api', reviewEventRoutes); // review events + the card-state replay (services/card-state.ts)
app.route('/api', oneChatRoutes);
app.route('/api', coachRoutes);
app.route('/api', claudeThreadsRoutes); // Claude threads (docs/CHAT.md "Claude threads"): /api/claude/threads*
app.route('/api', claudeTutorViewRoutes); // What the tutor can read of them: /api/relationships/:relId/claude-threads*, PUT /api/profile/claude-tutor-visibility
app.route('/api', myClaudeThreadsRoutes); // My own Claude chats, read-only (MCP list_my_claude_chats / get_my_claude_thread): GET /api/me/claude-threads[/:id]
// GET /api/media/token, POST /api/media/sign — credentials for private media (routes/media.ts).
app.route('/api', mediaRoutes);
// POST /api/feedback — in-app feedback / bug reports with a screenshot (routes/feedback.ts, docs/FEEDBACK.md).
app.route('/api', feedbackRoutes);
app.route('/api', instantFeedbackRoutes); // Instant feedback (docs/INSTANT_FEEDBACK.md): POST /api/instant-feedback — Jev's ~0.1 s read, a router never a grade
app.route('/api', idiomsRoutes); // 成语 Idioms (beta): GET|POST /api/idioms, GET /api/idioms/:hanzi
app.route('/api', clipsRoutes); // 🎬 Clips (experimental): GET|POST /api/clips, /generate, /events, /:id/learn-more
app.route('/api', addWordsRoutes); // ＋ Add tab (docs/ADD_TAB.md): POST /api/ocr/words (photo → Chinese lines), POST /api/ai/english-words
app.route('/api', phoneRoutes); // 📱 Phone practice (docs/PHONE_PRACTICE.md): POST /api/phone/persona-reply
app.route('/api', geographyRoutes); // 🗺️ China map (docs/GEOGRAPHY.md): GET|POST /api/me/geography/results — round results (both apps' progress)
app.route('/api', contextSceneRoutes); // 💬 Context mode (docs/STUDY_SESSION.md): /api/me/context-scenes
app.route('/api', misheardRoutes); // 👂 Things you misheard (docs/TONES.md): /api/me/misheard, /api/me/misheard/prepare
app.route('/api', toneEarRoutes); // 🎧 Tone ear (docs/TONES.md): GET|POST /api/tone-ear/sentences — In a sentence frames for his tone mates
app.route('/api', conversationHelpRoutes); // 💬 Conversation helper (docs/CONVERSATION_HELPER.md): POST /api/conversation-help/struggle, /api/conversation-sessions
app.route('/api', memeReviewRoutes); // 梗 Meme review (prototype): GET /api/meme-review[/:month], POST …/generate (admin), …/:month/lesson
app.route('/api', messageTranslateRoutes);
app.route('/api', youSaidEnglishRoutes); // "You said" in English (docs/STUDY_SESSION.md): POST /api/you-said/english — what a spoken sentence said, in English

// Lesson library, lesson editor and its Claude side-chat (routes/lesson-editor.ts)
app.route('/api', lessonEditor);

// Reader editor: whole-reader spec, import, exports, text assist (routes/reader-editor.ts)
app.route('/api', readerEditor);
// The reader queue ("Up next"): GET /api/readers/queue, POST /api/readers/:id/move, PUT /api/readers/reorder
// (routes/reader-queue.ts) — before the /api/readers/:id routes below.
app.route('/api', readerQueueRoutes);
// Pinyin check of stored lessons / library lessons / readers: POST /api/me/pinyin-scan (routes/pinyin-scan.ts)
app.route('/api', pinyinScanRoutes);
// Card explanations in plain reference style: /api/me/notes/rewrite-explanations (routes/explanation-rewrite.ts)
app.route('/api', explanationRewriteRoutes);
// Admin: putting clause commas back into stored sentences — /api/admin/sentence-commas/* (routes/sentence-commas.ts)
app.route('/api', sentenceCommaRoutes);

// Invite-only sign-up: invites, access requests, can_invite (see routes/invites.ts)
app.route('/api', invitesRoutes);
// Editable profile: name, picture (R2), bio, about, time zone (routes/profile.ts)
app.route('/api', profileRoutes);
app.route('/api', onboardingRoutes); // GET /api/me/onboarding, POST /api/decks/starter (see routes/onboarding.ts)

// Tutor "Student Insights" (lesson log, insights, summaries, recording marks, history)
app.route('/api', insightsRoutes);
// Scheduled lessons: the "📞 Lesson with <name> now · Join" banner (routes/scheduled-lessons.ts, docs/VIDEO_CALLS.md)
app.route('/api', scheduledLessonsRoutes);
// The shared calendar: free times, trips, asking for a lesson time (routes/calendar.ts, docs/CALENDAR.md)
app.route('/api', calendarRoutes);

// Student side of recording marks: unseen tutor notes on my recordings (routes/recording-notes.ts)
app.route('/api', recordingNotesRoutes);

// Flag a card for the tutor (routes/card-flags.ts) and Ask-Claude history + the card hub (routes/claude-chats.ts)
app.route('/api', cardFlagsRoutes);
app.route('/api', claudeChatsRoutes);
// Ask Claude on the study card: POST /api/notes/:id/ask, /api/note-questions/:id[/words|/translate], PUT /api/profile/ask-claude-language|-listening
app.route('/api', askClaudeRoutes);
// Tutor dashboard, student overview, message/how-to, shared-deck update, client-state report
app.route('/api', tutorDashboardRoutes);
// Tutor → student sharing of graded readers (routes/shared-readers.ts)
app.route('/api', sharedReadersRoutes);
// Take homework back: remove the student's copy of a shared deck / assigned lesson / shared reader (routes/homework-removal.ts)
app.route('/api', homeworkRemovalRoutes);
// POST /api/ai/gloss-words, GET /api/decks/:id/student-shares (see routes/word-import.ts)
app.route('/api', wordImportRoutes);

// Video calls (experimental): rooms, recording uploads, transcripts, lesson report
app.route('/api', callsRoutes);
app.route('/api', guestLinkRoutes); // 🔗 Guest links: /api/calls/:id/guest-link, /api/calls/:id/guests/:guestId/invite (routes/guest-calls.ts)
// Group classes (EXPERIMENTAL web prototype, docs/GROUP_CLASSES.md)
app.route('/api', groupClassesRoutes);
app.route('/api', inPersonRoutes); // 🤝 In-person games (docs/IN_PERSON_GAMES.md): /api/in-person*
app.route('/api', partyRoutes); // 🎉 Party games with family (docs/PARTY_GAMES.md): /api/party*
app.route('/api', gameHistoryRoutes); // 🕘 Game history: GET /api/me/game-history, POST /api/me/game-feedback/:id/resolve, GET /api/relationships/:relId/game-history
app.route('/api', boardPagesRoutes);
// Web Push subscriptions + the call-alerts setting (routes/push.ts).
app.route('/api', pushRoutes);
app.route('/api', emailPrefs);
app.route('/api', linkPreview);
// Chat: messages, read markers, inbox, native push tokens, live ticket (docs/CHAT.md)
app.route('/api', chatLiveRoutes);
// The old Claude practice chat's endpoints answer 410 (role-plays are Claude threads now).
app.route('/api', retiredPracticeChatRoutes);
app.route('/api', chatListeningRoutes);
// Rich messages: photo / voice upload + serving, edit, delete, pin, reactions (docs/CHAT.md PR 2)
app.route('/api', chatMessagesRoutes);
// Learning tools in the chat (docs/CHAT.md PR 3): word chips, corrections, flashcards from the chat.
app.route('/api', chatLearningRoutes);

// Server-side card search: the fallback behind the Decks tab search (routes/note-search.ts)
app.route('/api', noteSearchRoutes);
// Live pronunciation transcription: POST /api/transcribe/live (temporary Soniox key), GET /api/admin/transcription
app.route('/api', transcriptionRoutes);

// Session notes → agent jobs for a student (routes/tutor-notes.ts; runs on tutor-notes-queue)
app.route('/api', tutorNotesRoutes);

// Lesson attempts: per-exercise answers + time, recordings, sentence-making feedback (routes/lesson-attempts.ts)
app.route('/api', lessonAttemptsRoutes);
// Homework assignments: one-off passes with due dates and / or long-term review (routes/homework.ts, docs/HOMEWORK.md)
app.route('/api', homeworkRoutes);
app.route('/api', homeworkLibraryRoutes);
// Lesson notes → homework drafts the tutor reviews with Claude, then assigns (routes/homework-drafts.ts)
app.route('/api', homeworkDraftRoutes);
// Admin: inspect an account (decks incl. deleted, shares, sync state), set its role, delete it (routes/admin.ts)
app.route('/api', adminRoutes);
// Folders for decks / library lessons / readers (organisation only; routes/folders.ts).
app.route('/api', foldersRoutes);
app.route('/api', revisitRoutes); // legacy Done-for-good marks — GET /api/me/revisit, POST /api/me/revisit-events; PUT /api/profile/revisit-settings = no-op for old builds
app.route('/api', sentencePracticeRoutes); // Practice per example sentence — GET/POST /api/me/sentence-practice
app.route('/api', studyQueueRoutes); // GET /api/me/study-queue — today's queue (due_today / reviews_due), services/study-queue.ts
app.route('/api', cardForgetsRoutes); // Forget this card — GET/POST /api/me/card-forgets, POST /api/me/card-forgets/undo
app.route('/api', cardHoldsRoutes); // Suspend & snooze — GET/POST /api/me/card-holds, POST /api/me/card-holds/clear, PUT /api/profile/bury-siblings
app.route('/api', skipHandwritingRoutes); // "Skip handwriting exercises" — PUT /api/profile/skip-handwriting
app.route('/api', revisionBoxRoutes); // "Revision a day" (Today's revision) — PUT /api/profile/revision-box; PUT /api/profile/stack-revisions
app.route('/api', dailyPlanRoutes); // 🗒️ Today's plan — /api/profile/daily-plan, /api/relationships/:relId/daily-plan
app.route('/api', miniGoalRoutes); // 🎯 "Mini goal" — PUT /api/profile/mini-goal
app.route('/api', dayRolloverRoutes); // "New day starts at" — PUT /api/profile/day-rollover
app.route('/api', listeningSpeedRoutes); // "Listening speed" — PUT /api/profile/listening-speed
app.route('/api', sentenceStyleRoutes); // "Example sentence style" — PUT /api/profile/sentence-style
app.route('/api', pronunciationRoutes); // "Tone check" — POST /api/pronunciation/assess, PUT /api/profile/tone-check
app.route('/api', studyBumpsRoutes); // "⚡ Study it today" — GET/POST/DELETE /api/me/bumps, POST /api/relationships/:relId/student-bumps
app.route('/api', upNextRoutes); // "Up next" — GET/POST/DELETE /api/me/up-next, PUT /api/me/up-next/order, /api/relationships/:relId/student-up-next…
app.route('/api', audioBackfillRoutes); // /api/admin/audio/* (docs/AUDIO.md)
app.route('/api', toneCheckAdminRoutes); // /api/admin/tone-check/* (docs/STUDY_SESSION.md "Tone check" → Calibration)
app.route('/api', transcriptTimingRoutes); // /api/admin/transcript-timing*, /api/admin/podcasts/episodes/:id/resegment (docs/PODCASTS.md "Checking the timing")
app.route('/api', userAudioRoutes); // 🎧 My audio: /api/my-audio* (docs/REAL_VOICES.md "My audio")
app.route('/api', recordingCardsRoutes); // ✨ Make flashcards from a recording: /api/recording-cards* (docs/REAL_VOICES.md "Flashcards from a recording")
app.route('/api', realVoicesRoutes); // 🎧 Real voices: /api/real-voices[/clip|/segments], PUT /api/profile/real-voices, /api/admin/real-voices/* (docs/REAL_VOICES.md)
app.route('/api', audioSettingsRoutes); // /api/admin/audio/settings|sample (docs/AUDIO.md "Providers")

// Study-state debug reports from the web + Lab apps, and their diff (routes/debug-reports.ts)
app.route('/api', debugReportsRoutes);
// Lesson illustrations by scene description: ensure / top-up / admin backfill (routes/lesson-images.ts)
app.route('/api', lessonImagesRoutes);
// The tutor's private profile of a student, read by the tutor-side content agents (routes/student-profile.ts; tutor only)
app.route('/api', studentProfileRoutes);
// Prepared in-call activities + what the student has covered (tutor only; docs/VIDEO_CALLS.md "Prepared activities")
app.route('/api', preparedActivitiesRoutes);
app.route('/api', studentStudyBudgetRoutes);
// Word checks: ⚠ Possible issue on notes, Paste-a-list preview, per-deck "Check for errors" (routes/card-checks.ts)
app.route('/api', cardCheckRoutes);
// AI word tags: the backfill's progress + on-demand run (routes/word-tags.ts)
app.route('/api', wordTagsRoutes);

// Conversation voices: the catalogue, this account's selection, cached voice samples (routes/conversation-voices.ts)
app.route('/api', conversationVoicesRoutes);
// Picture hunts: type what you see in a picture (routes/picture-hunts.ts, built on picture-hunt-queue)
app.route('/api', pictureHuntRoutes);
// 🌍 Name It: the hunt's owner makes it a public game for friends, or takes it back (routes/name-it.ts)
app.route('/api', nameItRoutes);
// Pictures on cards: generate / upload / remove a note's picture, "Illustrate this deck" (routes/note-images.ts, drawn on image-generation-queue)
app.route('/api', noteImageRoutes);
// Audio lessons: an agent-written listening lesson rendered to one MP3 (routes/audio-lessons.ts, built on audio-lesson-queue)
app.route('/api', audioLessonRoutes);
app.route('/api', audioLessonFeedbackRoutes); // Feedback while listening — POST /api/audio-lessons/:id/feedback, GET /api/me/audio-lesson-feedback
// Settings → Listening & voices → Podcast feed: the feed link (made on first use), Reset, Turn off.
app.route('/api', podcastMe);
// Podcasts (docs/PODCASTS.md): subscribe to Chinese podcasts, transcribe an episode into segments (routes/podcasts.ts)
app.route('/api', podcastsRoutes);
// 📺 Watch (docs/WATCH.md): YouTube videos with a timed transcript Gemini reads (routes/watch.ts)
app.route('/api', watchRoutes);
// Active study time per local day and device: PUT|GET /api/me/study-time (routes/study-time.ts)
app.route('/api', studyTimeRoutes);
// Usage analytics: event upload, the opt-out, admin usage questions (routes/analytics.ts)
app.route('/api', analyticsRoutes);
// The security log & weekly health report, admin only: /api/admin/security/* (docs/ANALYTICS.md "Security log & weekly report").
app.route('/api', securityRoutes);
// Reader word chips: POST /api/reader-words/backfill, /explain (routes/reader-words.ts)
app.route('/api', readerWordsRoutes);
// The character dictionary: GET /api/chars/:char, GET /api/chars?c=, POST /api/chars/:char/explain (routes/chars.ts)
app.route('/api', charsRoutes);
// Lesson materials: a tutor's PDFs / PowerPoints / pictures, shared, presented in calls (routes/materials.ts)
app.route('/api', materialsRoutes);

// ============ Admin Routes ============

app.get('/api/admin/users', adminMiddleware, async (c) => {
  const users = await getAllUsersWithStats(c.env.DB);

  // Return users without sensitive fields, with stats
  return c.json(users.map(user => ({
    id: user.id,
    email: user.email,
    name: user.name,
    picture_url: user.picture_url,
    role: user.role,
    is_admin: !!user.is_admin,
    can_invite: !!user.can_invite,
    created_at: user.created_at,
    last_login_at: user.last_login_at,
    deck_count: user.deck_count,
    note_count: user.note_count,
    review_count: user.review_count,
    install_kind: user.install_kind ?? null,
    last_opened_at: user.last_opened_at ?? null,
  })));
});

// Get R2 storage stats
app.get('/api/admin/storage', adminMiddleware, async (c) => {
  let totalFiles = 0;
  let totalSize = 0;
  let cursor: string | undefined;

  // List all objects in bucket
  do {
    const listed = await c.env.AUDIO_BUCKET.list({ cursor, limit: 1000 });
    for (const obj of listed.objects) {
      totalFiles++;
      totalSize += obj.size;
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  return c.json({
    total_files: totalFiles,
    total_size_bytes: totalSize,
    total_size_mb: Math.round(totalSize / 1024 / 1024 * 100) / 100,
  });
});

// R2 clean-up (services/admin/storage-cleanup.ts). The bucket holds EVERY kind
// of stored object, so only registered, collectable prefixes are considered,
// against references from every key column; unknown prefixes are never touched.
// GET /orphans and POST /cleanup are both a DRY RUN (counts + sample keys per
// prefix) unless POST /cleanup?apply=1. `min_age_days` (default 7, at least 1)
// keeps in-flight uploads; `force=1` overrides the "more than half of a prefix"
// refusal.
function storageCleanupOptions(c: { req: { query(name: string): string | undefined } }) {
  const raw = Number(c.req.query('min_age_days'));
  const minAgeDays = Number.isFinite(raw) && raw > 0 ? Math.min(Math.max(raw, 1), 365) : DEFAULT_MIN_AGE_DAYS;
  return { minAgeDays, force: c.req.query('force') === '1' };
}

app.get('/api/admin/storage/orphans', adminMiddleware, async (c) => {
  try {
    return c.json(await runStorageCleanup(c.env, { ...storageCleanupOptions(c), apply: false }));
  } catch (err) {
    console.error('[storage-cleanup] dry run failed:', err);
    return c.json({ error: err instanceof Error ? err.message : 'Storage scan failed' }, 500);
  }
});

app.post('/api/admin/storage/cleanup', adminMiddleware, async (c) => {
  const apply = c.req.query('apply') === '1';
  try {
    const result = await runStorageCleanup(c.env, { ...storageCleanupOptions(c), apply });
    if (result.mode === 'refused') {
      return c.json({ ...result, error: `Refused — nothing deleted. ${result.warnings.join(' ')}` }, 409);
    }
    return c.json(result);
  } catch (err) {
    console.error('[storage-cleanup] failed:', err);
    return c.json({ error: err instanceof Error ? err.message : 'Storage clean-up failed' }, 500);
  }
});

// ============ User Profile ============

app.get('/api/profile/bio', async (c) => {
  const userId = c.get('user').id;
  const row = await c.env.DB.prepare('SELECT bio FROM users WHERE id = ?').bind(userId).first<{ bio: string | null }>();
  return c.json({ bio: row?.bio || null });
});

app.put('/api/profile/bio', async (c) => {
  const userId = c.get('user').id;
  const { bio } = await c.req.json<{ bio: string | null }>();

  // Limit bio length
  const trimmed = bio?.trim().slice(0, 500) || null;

  await c.env.DB.prepare('UPDATE users SET bio = ? WHERE id = ?').bind(trimmed, userId).run();
  return c.json({ bio: trimmed });
});

// "Use the app as": learner | teacher, null = automatic (shared/nav/appMode.ts, docs/ROUTES.md "Learner or teacher").
app.put('/api/profile/app-mode', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ app_mode?: unknown }>().catch(() => ({}) as { app_mode?: unknown });
  if (body.app_mode !== null && parseAppMode(body.app_mode) === null) {
    return c.json({ error: `app_mode must be one of ${APP_MODES.join(', ')} or null` }, 400);
  }
  const app_mode = parseAppMode(body.app_mode);
  await c.env.DB.prepare('UPDATE users SET app_mode = ? WHERE id = ?').bind(app_mode, userId).run();
  return c.json({ app_mode });
});

// Which tab the app opens on. null = automatic (Study for a learner, Students for a teacher:
// resolveLandingPage in shared/nav/appMode.ts).
app.put('/api/profile/landing-page', async (c) => {
  const userId = c.get('user').id;
  const { landing_page } = await c.req.json<{ landing_page: LandingPage | null }>();
  if (landing_page !== null && !LANDING_PAGES.includes(landing_page)) {
    return c.json({ error: `landing_page must be one of ${LANDING_PAGES.join(', ')} or null` }, 400);
  }
  await c.env.DB.prepare('UPDATE users SET landing_page = ? WHERE id = ?').bind(landing_page, userId).run();
  return c.json({ landing_page });
});

/** The learner's daily new-card budget across all decks (see shared/decks/budget.ts). */
app.put('/api/profile/study-budget', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<Record<string, unknown>>();
  const { update, problems } = pickStudyBudgetUpdate(body);
  if (problems.length) return c.json({ error: problems.join('; '), problems }, 400);
  // The learner's own change: last write wins over the tutor's, and "Set by <tutor>" goes away.
  const saved = await db.setStudyBudget(c.env.DB, userId, update, userId);
  return c.json(saved);
});

/**
 * "Order new cards by" (Settings → New cards; shared/decks/new-card-order.ts):
 * `{ new_characters_first?, new_words_first?, most_common_first?, sentences_last?, known_characters_english_first?, everyday_first?, new_words_by_ear? }`
 * (true / false, null = that default) or `{ reset: true }` → NewCardOrderInfo (400 + problems).
 */
app.put('/api/profile/new-card-order', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<Record<string, unknown>>().catch(() => null);
  const { update, problems } = pickNewCardOrderUpdate(body);
  if (problems.length) return c.json({ error: problems.join('; '), problems }, 400);
  return c.json(await setNewCardOrder(c.env.DB, userId, update));
});

// ============ Decks ============

app.get('/api/decks', async (c) => {
  const userId = c.get('user').id;
  const decks = await db.getAllDecks(c.env.DB, userId);
  return c.json(decks);
});

app.post('/api/decks', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ name: string; description?: string; settings?: Record<string, unknown>; folder_id?: string | null }>();
  try {
    // A folder to file it in (organisation only; 400 when it isn't the caller's deck folder).
    const folderId = await resolveFolderId(c.env.DB, userId, 'deck', body.folder_id);
    const deck = await content.createDeck(c.env.DB, userId, {
      name: body.name,
      description: body.description,
      settings: body.settings ? content.pickDeckSettingsOrThrow(body.settings) : undefined,
    });
    if (folderId) {
      await fileItem(c.env.DB, userId, 'deck', deck.id, folderId);
      (deck as { folder_id?: string | null }).folder_id = folderId;
    }
    return c.json(deck, 201);
  } catch (err) {
    if (err instanceof FolderError) return c.json({ error: err.message }, err.status);
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

/**
 * A source deck ("From readers", "From chats", …; shared/decks/source-decks.ts): get-or-create by
 * its stable key. `{ key }` → `{ deck, created }` (400 for an unknown key). The note-create routes
 * also take `source:<key>` in place of a deck id, so a sheet never needs this first.
 */
app.post('/api/decks/source', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ key?: unknown }>().catch(() => ({} as { key?: unknown }));
  if (!isSourceDeckKey(body.key)) return c.json({ error: `key must be one of ${SOURCE_DECK_KEYS.join(', ')}` }, 400);
  const { deck, created } = await content.ensureSourceDeck(c.env.DB, userId, body.key);
  return c.json({ deck, created }, created ? 201 : 200);
});

app.get('/api/decks/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  console.log('[API decks/:id] Fetching deck:', id, 'for user:', userId);
  const deck = await db.getDeckWithNotesAndCards(c.env.DB, id, userId);
  if (!deck) {
    console.log('[API decks/:id] Deck not found:', id);
    return c.json({ error: 'Deck not found' }, 404);
  }
  // Log card queue distribution
  const queueCounts = { new: 0, learning: 0, review: 0, relearning: 0 };
  let totalCards = 0;
  for (const note of deck.notes) {
    if (note.cards) {
      for (const card of note.cards) {
        totalCards++;
        if (card.queue === 0) queueCounts.new++;
        else if (card.queue === 1) queueCounts.learning++;
        else if (card.queue === 2) queueCounts.review++;
        else if (card.queue === 3) queueCounts.relearning++;
      }
    }
  }
  console.log('[API decks/:id] Deck:', deck.name, 'notes:', deck.notes.length, 'cards:', totalCards, 'queues:', queueCounts);
  return c.json(deck);
});

/** The whole queue order at once: first id = highest priority. Registered before /:id. */
app.put('/api/decks/reorder', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ deck_ids: string[] }>();
  if (!Array.isArray(body.deck_ids)) return c.json({ error: 'deck_ids must be an array' }, 400);
  try {
    const changed = await content.reorderDecks(c.env.DB, userId, body.deck_ids);
    return c.json({ reordered: changed });
  } catch (err) {
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

/** Move one deck to the top or bottom of the learner's queue. */
app.post('/api/decks/:id/move', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const { to } = await c.req.json<{ to: 'top' | 'bottom' }>();
  if (to !== 'top' && to !== 'bottom') return c.json({ error: "to must be 'top' or 'bottom'" }, 400);
  const moved = await content.moveDeck(c.env.DB, userId, id, to);
  if (!moved) return c.json({ error: 'Deck not found' }, 404);
  const deck = await db.getDeckById(c.env.DB, id, userId);
  return c.json(deck);
});

app.put('/api/decks/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const { name, description } = await c.req.json<{ name?: string; description?: string | null }>();
  try {
    const deck = await content.updateDeck(c.env.DB, userId, id, { name, description });
    if (!deck) {
      return c.json({ error: 'Deck not found' }, 404);
    }
    return c.json(deck);
  } catch (err) {
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

app.delete('/api/decks/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  await content.deleteDeck(c.env, userId, id, c.executionCtx);
  return c.json({ success: true });
});

// Export deck as JSON
app.get('/api/decks/:id/export', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const deck = await db.getDeckWithNotes(c.env.DB, id, userId);
  if (!deck) {
    return c.json({ error: 'Deck not found' }, 404);
  }

  // Get all cards for each note to include progress
  const notesWithProgress = await Promise.all(
    deck.notes.map(async (note) => {
      const noteWithCards = await db.getNoteWithCards(c.env.DB, note.id, userId);
      const cards = noteWithCards?.cards || [];

      // Average progress across all card types
      const avgInterval = cards.length > 0
        ? Math.round(cards.reduce((sum, c) => sum + c.interval, 0) / cards.length)
        : 0;
      const avgEase = cards.length > 0
        ? cards.reduce((sum, c) => sum + c.ease_factor, 0) / cards.length
        : 2.5;
      const avgReps = cards.length > 0
        ? Math.round(cards.reduce((sum, c) => sum + c.repetitions, 0) / cards.length)
        : 0;

      return {
        hanzi: note.hanzi,
        pinyin: note.pinyin,
        english: note.english,
        fun_facts: note.fun_facts || undefined,
        progress: avgInterval > 0 || avgReps > 0 ? {
          interval: avgInterval,
          ease_factor: avgEase,
          repetitions: avgReps,
        } : undefined,
      };
    })
  );

  const exportData = {
    version: 1,
    exported_at: new Date().toISOString(),
    deck: {
      name: deck.name,
      description: deck.description || undefined,
    },
    notes: notesWithProgress,
  };

  return c.json(exportData);
});

// Import deck from JSON
app.post('/api/decks/import', async (c) => {
  const userId = c.get('user').id;

  interface ImportNote {
    hanzi: string;
    pinyin: string;
    english: string;
    fun_facts?: string;
    progress?: {
      interval: number;
      ease_factor: number;
      repetitions: number;
    };
  }

  interface ImportData {
    version: number;
    deck: {
      name: string;
      description?: string;
    };
    deck_id?: string; // Optional: append to existing deck
    notes: ImportNote[];
  }

  const data = await c.req.json<ImportData>();

  // Validate
  if (!data.version || !data.deck || !data.notes) {
    return c.json({ error: 'Invalid import format' }, 400);
  }

  if (data.version !== 1) {
    return c.json({ error: 'Unsupported format version' }, 400);
  }

  if (!data.deck.name && !data.deck_id) {
    return c.json({ error: 'Deck name or deck_id is required' }, 400);
  }

  if (!Array.isArray(data.notes) || data.notes.length === 0) {
    return c.json({ error: 'At least one note is required' }, 400);
  }

  // Create or use existing deck
  let deck;
  if (data.deck_id) {
    // Append to existing deck
    deck = await db.getDeckById(c.env.DB, data.deck_id, userId);
    if (!deck) {
      return c.json({ error: 'Deck not found' }, 404);
    }
    console.log('[Import] Appending to deck:', deck.id, 'with', data.notes.length, 'notes');
  } else {
    // Create new deck
    deck = await content.createDeck(c.env.DB, userId, { name: data.deck.name, description: data.deck.description });
    console.log('[Import] Created deck:', deck.id, 'with', data.notes.length, 'notes to import');
  }

  // For large imports, we create the deck and return immediately,
  // then process notes in batches in the background
  const BATCH_SIZE = 50;
  const totalNotes = data.notes.length;

  // Process notes in background using waitUntil
  c.executionCtx.waitUntil((async () => {
    let successCount = 0;
    let errorCount = 0;

    for (let i = 0; i < data.notes.length; i += BATCH_SIZE) {
      const batch = data.notes.slice(i, i + BATCH_SIZE);
      console.log(`[Import] Processing batch ${Math.floor(i / BATCH_SIZE) + 1}, notes ${i + 1}-${Math.min(i + BATCH_SIZE, data.notes.length)}`);

      for (const noteData of batch) {
        try {
          if (!noteData.hanzi || !noteData.pinyin || !noteData.english) {
            errorCount++;
            continue;
          }

          // Create note. Audio goes through the queue (an import can outlive
          // this context); sentence sets come from the hourly top-up.
          const note = await content.createNote(
            c.env,
            userId,
            deck.id,
            { hanzi: noteData.hanzi, pinyin: noteData.pinyin, english: noteData.english, fun_facts: noteData.fun_facts },
            { audio: 'queue', sentences: false }
          );

          // `progress` is not written onto the cards: a card's state is the replay of its review
          // events (services/card-state.ts), and an imported card has none — it is NEW on every
          // device, so a scheduled state here only made the server disagree with them.

          successCount++;
        } catch (err) {
          console.error('[Import] Failed to import note:', noteData.hanzi, err);
          errorCount++;
        }
      }
    }

    console.log(`[Import] Completed: ${successCount} success, ${errorCount} errors`);
  })());

  // Return immediately with deck info - notes are being imported in background
  return c.json({
    deck_id: deck.id,
    imported: 0, // Will be processed in background
    total: totalNotes,
    message: `Importing ${totalNotes} notes in background. Refresh the deck to see progress.`,
  }, 201);
});

// Get progress for a user's own deck
app.get('/api/decks/:deckId/progress', async (c) => {
  const userId = c.get('user').id;
  const deckId = c.req.param('deckId');

  try {
    const progress = await getOwnDeckProgress(c.env.DB, deckId, userId);
    return c.json(progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get deck progress';
    return c.json({ error: message }, 400);
  }
});

// ============ Notes ============

app.get('/api/decks/:deckId/notes', async (c) => {
  const userId = c.get('user').id;
  const deckId = c.req.param('deckId');
  const deck = await db.getDeckWithNotes(c.env.DB, deckId, userId);
  if (!deck) {
    return c.json({ error: 'Deck not found' }, 404);
  }
  return c.json(deck.notes);
});

app.post('/api/decks/:deckId/notes', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<content.NoteInput>();
  // ?check=sync runs the word check now and returns its issues (the MCP tools);
  // ?check=none skips it (Paste a list, whose preview already checked the row).
  const check = c.req.query('check');
  try {
    // `:deckId` may be a source deck ref (`source:readers`): made on first use, named in the reply.
    const { deckId, sourceDeck } = await content.resolveNoteDeck(c.env.DB, userId, c.req.param('deckId'));
    // TTS + clue audio after the response; sentence set queued.
    const note = await content.createNote(c.env, userId, deckId, body, { audio: 'background', bg: c.executionCtx, check: !check });
    console.log('[API] Created note:', note.id, 'hanzi:', note.hanzi);
    const deck = sourceDeck ? { deck: content.sourceDeckSummary(sourceDeck) } : {};
    if (check === 'sync') {
      const issues = (await runNotesCheck(c.env, userId, [note.id]).catch(() => new Map())).get(note.id) ?? [];
      return c.json({ ...note, ...deck, check_issues: issues.length ? JSON.stringify(issues) : null }, 201);
    }
    return c.json({ ...note, ...deck }, 201);
  } catch (err) {
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

/**
 * Many notes into one deck in one request (paste imports, the MCP batch tool).
 * Each row stands alone: failures come back by index, the rest are created.
 * Audio is queued so a big batch never hangs the caller.
 */
app.post('/api/decks/:deckId/notes/batch', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ notes: content.NoteInput[] }>();
  if (!Array.isArray(body.notes) || body.notes.length === 0) {
    return c.json({ error: 'notes must be a non-empty array' }, 400);
  }
  if (body.notes.length > 500) {
    return c.json({ error: 'At most 500 notes per batch' }, 400);
  }
  // ?check=sync: check up to 100 new words now and return check_warnings (the MCP tools); more are queued.
  const syncCheck = c.req.query('check') === 'sync' && body.notes.length <= 100;
  // ?skip_existing=1 (the Coach's "Add new words"): a word already in any of my decks is not
  // added again; it comes back in `existing` (note id + deck) so the client can offer ⚡ instead.
  let notesIn = body.notes;
  const existing: Array<{ index: number; hanzi: string; note_id: string; deck_name: string }> = [];
  if (c.req.query('skip_existing') === '1') {
    const rows = await c.env.DB
      .prepare('SELECT n.id, n.hanzi, d.name FROM notes n JOIN decks d ON d.id = n.deck_id WHERE d.user_id = ?')
      .bind(userId)
      .all<{ id: string; hanzi: string; name: string }>();
    const byKey = new Map<string, { id: string; name: string }>();
    for (const r of rows.results ?? []) {
      const k = normalizeHanzi(r.hanzi ?? '');
      if (k && !byKey.has(k)) byKey.set(k, { id: r.id, name: r.name });
    }
    notesIn = body.notes.filter((n, index) => {
      const hit = byKey.get(normalizeHanzi(n?.hanzi ?? ''));
      if (hit) existing.push({ index, hanzi: n.hanzi, note_id: hit.id, deck_name: hit.name });
      return !hit;
    });
    if (notesIn.length === 0) return c.json({ created: [], failed: [], existing }, 200);
  }
  try {
    // `:deckId` may be a source deck ref (`source:chats`): made on first use, named in the reply.
    const { deckId, sourceDeck } = await content.resolveNoteDeck(c.env.DB, userId, c.req.param('deckId'));
    const deck = sourceDeck ? { deck: content.sourceDeckSummary(sourceDeck) } : {};
    const result = await content.createNotes(c.env, userId, deckId, notesIn, { audio: 'queue', sentences: true, check: !syncCheck });
    if (existing.length) return c.json({ ...result, ...deck, existing }, 201);
    if (syncCheck && result.created.length) {
      const issues = await runNotesCheck(c.env, userId, result.created.map(n => n.id)).catch(() => new Map());
      const check_warnings = result.created.flatMap(n => (issues.get(n.id) ?? []).map((i: { id: string; field: string; kind: string; current: string; proposed: string; reason: string }) => ({ note_id: n.id, hanzi: n.hanzi, issue_id: i.id, field: i.field, kind: i.kind, current: i.current, proposed: i.proposed, reason: i.reason })));
      return c.json({ ...result, ...deck, check_warnings }, 201);
    }
    return c.json({ ...result, ...deck }, 201);
  } catch (err) {
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

/** Move notes between the caller's own decks, keeping cards, scheduling and history. */
app.post('/api/notes/move', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ note_ids: string[]; deck_id: string }>();
  if (!Array.isArray(body.note_ids) || !body.deck_id) {
    return c.json({ error: 'note_ids and deck_id are required' }, 400);
  }
  try {
    const moved = await content.moveNotes(c.env.DB, userId, body.note_ids, body.deck_id);
    return c.json({ moved: moved.length, note_ids: moved, deck_id: body.deck_id });
  } catch (err) {
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

app.get('/api/notes/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const note = await db.getNoteWithCards(c.env.DB, id, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }
  return c.json(note);
});

app.put('/api/notes/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const updates = await c.req.json<content.NotePatch>();
  try {
    const note = await content.updateNote(c.env, userId, id, updates, c.executionCtx);
    if (!note) {
      return c.json({ error: 'Note not found' }, 404);
    }
    return c.json(note);
  } catch (err) {
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

// "Add to my long-term review" from a homework pass: { long_term: true | false | null }.
app.put('/api/notes/:id/long-term', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ long_term?: unknown }>().catch(() => ({} as { long_term?: unknown }));
  try {
    const row = await content.setNoteLongTerm(c.env, userId, c.req.param('id'), body.long_term === undefined ? null : body.long_term);
    if (!row) return c.json({ error: 'Note not found' }, 404);
    return c.json(row);
  } catch (err) {
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

app.delete('/api/notes/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  await content.deleteNote(c.env, userId, id, c.executionCtx);
  return c.json({ success: true });
});

app.get('/api/notes/:id/history', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const history = await db.getNoteReviewHistory(c.env.DB, id, userId);
  if (!history) {
    return c.json({ error: 'Note not found' }, 404);
  }
  // "Forget this card": when each card was reset to New (shown in the history, never counted as a review).
  // Per card type, newest first like the reviews; older clients ignore the field.
  const forgets = await c.env.DB.prepare(
    `SELECT f.id, f.forgotten_at, c.card_type FROM card_forgets f JOIN cards c ON c.id = f.card_id
     WHERE f.user_id = ? AND f.undone_at IS NULL AND c.note_id = ? ORDER BY f.forgotten_at DESC`
  ).bind(userId, id).all<{ id: string; forgotten_at: string; card_type: string }>().then(r => r.results ?? []).catch(() => []);
  return c.json(history.map(h => ({
    ...h,
    forgets: forgets.filter(f => f.card_type === h.card_type).map(f => ({ id: f.id, forgotten_at: f.forgotten_at })),
  })));
});

// POST /api/notes/:id/ask lives in routes/ask-claude.ts (Ask Claude, immersion: Chinese answers, word chips, the auto-check).

// LEGACY (installed builds from before the card's Claude threads): the note's Q&As, served from its
// card threads (services/claude-agent/card-questions.ts — note_questions is frozen).
app.get('/api/notes/:id/questions', async (c) => {
  const questions = await noteQuestionRows(c.env.DB, c.get('user').id, c.req.param('id'));
  return c.json(questions.map(shapeNoteQuestion));
});

app.post('/api/notes/:id/generate-audio', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, id, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }

  if (!c.env.GOOGLE_TTS_API_KEY && !c.env.MINIMAX_API_KEY) {
    return c.json({ error: 'TTS is not configured' }, 500);
  }

  // Parse optional body for TTS options
  let speed: number | undefined;
  let preferProvider: 'minimax' | 'gtts' | undefined;
  let voiceId: string | undefined;
  try {
    const body = await c.req.json() as { speed?: number; provider?: string; voiceId?: string } | null;
    if (body?.speed !== undefined) {
      speed = Math.max(0.3, Math.min(1.5, body.speed));
    }
    if (body?.provider === 'minimax' || body?.provider === 'gtts') {
      preferProvider = body.provider;
    }
    // A voice removed by ear (an older app's list / "Random") → the house voice.
    if (body?.voiceId && typeof body.voiceId === 'string' && !removedVoiceReason(body.voiceId)) {
      voiceId = body.voiceId;
    }
  } catch {
    // No body or invalid JSON - use defaults
  }

  void preferProvider; // stored clips are MiniMax only (docs/AUDIO.md)
  try {
    const custom = (speed !== undefined && speed !== DEFAULT_TTS_SPEED) || (voiceId !== undefined && voiceId !== DEFAULT_MINIMAX_VOICE);
    let stored = false;
    if (custom) {
      // An admin trying another voice / speed: stored as is; the backfill brings it back to the house voice later.
      const result = await generateTTS(c.env, note.hanzi, note.id, { speed, voiceId, priority: 'interactive' });
      if (result) {
        await content.setNoteAudio(c.env, note.id, result.audioKey, result.provider, { voice: result.voice, model: result.model });
        if (note.audio_url) c.executionCtx.waitUntil(content.deleteUnreferencedAudio(c.env, [note.audio_url]));
        stored = true;
      }
    } else {
      stored = await content.ensureNoteAudio(c.env, note.id, { force: true });
    }
    // The note's example sentence needs audio too.
    c.executionCtx.waitUntil(ensureSentenceClueAudio(c.env, note.id));
    if (stored) {
      const updatedNote = await db.getNoteById(c.env.DB, note.id, userId);
      return c.json(updatedNote);
    }
    return c.json({ error: 'Audio is busy — the clip is queued and will arrive shortly', queued: true }, 503);
  } catch (error) {
    console.error('TTS generation error:', error);
    return c.json({ error: 'Failed to generate audio' }, 500);
  }
});

// Make sure a note's word + sentence clips exist (idempotent; the Lab app's auto-audio).
// Body: { broken?: string[] } — clip keys the client got a 404 for; only really missing ones are remade.
app.post('/api/notes/:id/ensure-audio', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const note = await db.getNoteById(c.env.DB, id, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }
  let broken: string[] = [];
  try {
    const body = await c.req.json<{ broken?: unknown }>();
    if (Array.isArray(body?.broken)) broken = body.broken.filter((k): k is string => typeof k === 'string' && k.length > 0);
  } catch {
    // No body — nothing reported broken
  }
  const result = await content.ensureNoteClips(c.env, id, { broken });
  const updated = await db.getNoteById(c.env.DB, id, userId);
  return c.json({ note: updated, word: result.word, sentence: result.sentence });
});

// Regenerate a single note's audio with MiniMax
app.post('/api/notes/:id/regenerate-audio', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, id, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }

  if (!c.env.MINIMAX_API_KEY) {
    return c.json({ error: 'MiniMax TTS is not configured' }, 500);
  }

  try {
    // The clip worker swaps the key and removes the old clip only when nothing else uses it.
    if (await content.ensureNoteAudio(c.env, note.id, { force: true })) {
      const updatedNote = await db.getNoteById(c.env.DB, note.id, userId);
      return c.json(updatedNote);
    }
    return c.json({ error: 'Audio is busy — the clip is queued and will arrive shortly', queued: true }, 503);
  } catch (error) {
    console.error('MiniMax TTS generation error:', error);
    return c.json({ error: 'Failed to generate audio' }, 500);
  }
});

// Generate sentence clue for a note
app.post('/api/notes/:id/generate-sentence-clue', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, id, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI service is not configured' }, 500);
  }

  try {
    // Generate a simple example sentence using the note's hanzi
    const client = new Anthropic({ apiKey: c.env.ANTHROPIC_API_KEY });

    // Fetch user's bio for personalized context
    const userRow = await c.env.DB.prepare('SELECT bio FROM users WHERE id = ?').bind(userId).first<{ bio: string | null }>();
    const bioContext = userRow?.bio ? ` The learner describes themselves as: "${userRow.bio}". Try to make the sentence relevant to their life or interests when possible.` : '';

    // Read optional modifier from request body
    let modifier = '';
    try {
      const body = await c.req.json<{ modifier?: string; customPrompt?: string }>();
      if (body?.modifier === 'simple') {
        modifier = ' Make the sentence as simple as possible, using basic vocabulary suitable for a beginner.';
      } else if (body?.modifier === 'complex') {
        modifier = ' Make the sentence more complex, using intermediate/advanced grammar and vocabulary.';
      } else if (body?.modifier === 'variation') {
        modifier = note.sentence_clue
          ? ` The current sentence is "${note.sentence_clue}". Create a different variation with slightly different grammar or vocabulary, but keep the same target word.`
          : '';
      } else if (body?.modifier === 'custom' && body?.customPrompt) {
        modifier = ` Additional instructions from the learner: "${body.customPrompt}"`;
      }
    } catch {
      // No body or invalid JSON — that's fine, use default
    }

    const prompt = `Create a short, simple Chinese example sentence (5-10 characters) that uses the word/character "${note.hanzi}" (${note.pinyin}, meaning: ${note.english}) in a natural context. The sentence should help disambiguate this word from homophones. Prefer a single clause. If the sentence has two clauses, write the Chinese comma (，) between them — never run two clauses together without it: the audio is read from this text and pauses where the punctuation is. No brackets, slashes or placeholders: one real sentence, the word exactly as written. Chinese characters only — never an English or other foreign word inside the sentence.${bioContext}${modifier}`;

    // A sentence with a stray foreign word (sentenceScriptProblem) is never stored: asked once more, then refused.
    for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.messages.create({
      model: SONNET_MODEL, thinking: { type: 'disabled' },
      max_tokens: 400,
      tools: [{
        name: 'create_sentence_clue',
        description: 'Create an example Chinese sentence that uses a given word in natural context',
        input_schema: {
          type: 'object' as const,
          properties: {
            sentence: {
              type: 'string',
              description: 'A short Chinese example sentence (5-10 characters) using the target word',
            },
            pinyin: {
              type: 'string',
              description: 'Pinyin with tone marks for the sentence (e.g. "Wǒ hěn gāoxìng")',
            },
            translation: {
              type: 'string',
              description: 'English translation of the sentence',
            },
          },
          required: ['sentence', 'pinyin', 'translation'],
        },
      }],
      tool_choice: { type: 'tool', name: 'create_sentence_clue' },
      messages: [{ role: 'user', content: prompt }],
    });

    const toolUseBlock = response.content.find(c => c.type === 'tool_use');
    if (!toolUseBlock || toolUseBlock.type !== 'tool_use') {
      return c.json({ error: 'Failed to generate sentence' }, 500);
    }

    const input = toolUseBlock.input as { sentence: string; pinyin: string; translation: string };
    const sentenceClue = input.sentence;
    const scriptProblem = sentenceScriptProblem(sentenceClue, { word: note.hanzi });
    if (scriptProblem) {
      console.warn('[sentence-clue] refused a generated sentence:', scriptProblem);
      continue;
    }
    const sentenceCluePinyin = input.pinyin || null;
    const sentenceClueTranslation = input.translation || null;

    // Update the note with sentence clue, then its clip (the clip worker: a new
    // text = a new clip; queued when MiniMax is busy).
    await db.updateNote(c.env.DB, id, userId, {
      sentenceClue,
      sentenceCluePinyin: sentenceCluePinyin ?? undefined,
      sentenceClueTranslation: sentenceClueTranslation ?? undefined,
    });
    await ensureSentenceClueAudio(c.env, id).catch((error) => console.error('Failed to generate sentence clue audio:', error));

    const updatedNote = await db.getNoteById(c.env.DB, id, userId);
    return c.json(updatedNote);
    }
    return c.json({ error: 'Claude kept writing the sentence with non-Chinese letters — try again' }, 502);
  } catch (error) {
    console.error('Sentence clue generation error:', error);
    return c.json({ error: 'Failed to generate sentence clue' }, 500);
  }
});

// ============ Sentence sets (a graded list of examples per note) ============

/**
 * Clips for a list of sentence-set rows. Interactive (someone pressed Generate):
 * made now through the clip worker, any MiniMax can't make right now queued.
 * Batch (the background sentence-set job): all queued on tts-queue.
 */
async function attachSentenceSetAudio(
  env: Env,
  sentences: Array<{ id: string; hanzi: string }>,
  priority: 'interactive' | 'batch' = 'batch',
): Promise<Map<string, string>> {
  const audioByIdMap = new Map<string, string>();
  if (!env.MINIMAX_API_KEY) return audioByIdMap;
  if (priority === 'batch') {
    for (const sentence of sentences) await enqueueSentenceAudio(env, sentence.id);
    return audioByIdMap;
  }
  let next = 0;
  const worker = async () => {
    while (next < sentences.length) {
      const sentence = sentences[next++];
      try {
        const result = await ensureClip(env, { kind: 'sentence', id: sentence.id }, { priority: 'interactive', maxWaitMs: 4_000 });
        if (result.status === 'generated') {
          const row = await db.getNoteSentenceByIdUnscoped(env.DB, sentence.id);
          if (row?.audio_url) audioByIdMap.set(sentence.id, row.audio_url);
        } else if (result.status === 'rate_limited' || (result.status === 'failed' && !result.permanent)) {
          // Someone is looking at this set: interactive on the queue too, so these clips
          // go ahead of the backfill instead of waiting behind it (docs/AUDIO.md).
          await enqueueSentenceAudio(env, sentence.id, result.status === 'rate_limited' && result.minimax ? 60 : 5, 'interactive');
        }
      } catch (error) {
        console.error('[sentence-set] TTS failed for', sentence.id, error);
        await enqueueSentenceAudio(env, sentence.id, 30);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(2, sentences.length) }, worker));
  return audioByIdMap;
}

/** Queue one sentence-set row's clip on tts-queue (idempotent: a current clip is left alone). */
async function enqueueSentenceAudio(env: Env, sentenceId: string, delaySeconds?: number, priority: 'interactive' | 'batch' = 'batch'): Promise<boolean> {
  return enqueueClip(env, { kind: 'sentence', id: sentenceId }, { priority, delaySeconds });
}

/**
 * One sentence-set row's clip, for a ▶ on a row that has none yet (both apps'
 * "Audio coming…"): made now when a provider has a slot, else queued at
 * interactive priority. `ready` carries the audio_url; `queued` = ask again in
 * a few seconds; `failed` = the device voice is the only option.
 */
app.post('/api/sentences/:id/ensure-audio', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const sentence = await db.getNoteSentenceById(c.env.DB, id, userId);
  if (!sentence) return c.json({ error: 'Sentence not found' }, 404);
  if (sentence.audio_url) return c.json({ status: 'ready', audio_url: sentence.audio_url });
  if (!c.env.MINIMAX_API_KEY) return c.json({ status: 'failed', audio_url: null });
  try {
    const result = await ensureClip(c.env, { kind: 'sentence', id }, { priority: 'interactive', maxWaitMs: 4_000, onlyMissing: true });
    if (result.status === 'rate_limited' || (result.status === 'failed' && !result.permanent)) {
      const queued = await enqueueSentenceAudio(c.env, id, result.status === 'rate_limited' && result.minimax ? 60 : 5, 'interactive');
      return c.json({ status: queued ? 'queued' : 'failed', audio_url: null });
    }
    const row = await db.getNoteSentenceById(c.env.DB, id, userId);
    if (row?.audio_url) return c.json({ status: 'ready', audio_url: row.audio_url });
    return c.json({ status: 'failed', audio_url: null });
  } catch (error) {
    console.error('[sentence-audio] ensure failed for', id, error);
    return c.json({ status: 'failed', audio_url: null });
  }
});

/**
 * 🔁 New audio (docs/AUDIO.md "New audio on one sentence"): remake one sentence row's clip now with the
 * first stored-clip provider (services/tts/remake.ts) — the long-press menu on an example sentence, both apps.
 * Owner only (404 otherwise). Cost guard: `tts` group + CLIP_REMAKE_PER_HOUR (middleware/cost-guard.ts).
 * → 200 { status: 'ready', audio_url } · 503 { status: 'busy', retry_after_ms, error } · 502 { status: 'failed', error }
 */
app.post('/api/sentences/:id/regenerate-audio', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const sentence = await db.getNoteSentenceById(c.env.DB, id, userId);
  if (!sentence) return c.json({ error: 'Sentence not found' }, 404);
  try {
    const result = await remakeSentenceClip(c.env, id);
    if (result.status === 'ready') return c.json({ status: 'ready', audio_url: result.audio_url });
    if (result.status === 'busy') {
      c.header('Retry-After', String(Math.ceil(result.retry_after_ms / 1000)));
      return c.json({ status: 'busy', retry_after_ms: result.retry_after_ms, error: 'The voice is busy — try again in a minute.' }, 503);
    }
    return c.json({ status: 'failed', error: 'Couldn’t make new audio for this sentence.' }, 502);
  } catch (error) {
    console.error('[sentence-audio] remake failed for', id, error);
    return c.json({ status: 'failed', error: 'Couldn’t make new audio for this sentence.' }, 502);
  }
});

// 🔁 New audio → pick a voice + a speed for one sentence (docs/AUDIO.md "Pick the voice and speed"): the choices,
// a preview take (not stored as the sentence's clip), "✓ Use this" (that take becomes the clip) and "discard".
// Owner only, like regenerate-audio. Preview + use: the `tts` cost-guard group + the 30-an-hour remake cap.
app.get('/api/sentences/:id/audio-choices', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const sentence = await db.getNoteSentenceById(c.env.DB, id, userId);
  if (!sentence) return c.json({ error: 'Sentence not found' }, 404);
  const choices = await sentenceAudioChoices(c.env, id);
  if (!choices) return c.json({ error: 'Sentence not found' }, 404);
  return c.json(choices);
});

app.post('/api/sentences/:id/audio-preview', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const sentence = await db.getNoteSentenceById(c.env.DB, id, userId);
  if (!sentence) return c.json({ error: 'Sentence not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const { voice, speed, problems } = pickClipChoice(body);
  if (problems.length) return c.json({ error: problems[0], problems }, 400);
  const discard = typeof (body as { discard?: unknown }).discard === 'string' ? (body as { discard: string }).discard : null;
  try {
    const result = await previewSentenceClip(c.env, userId, id, { voice, speed, discard });
    if (result.status === 'ready') return c.json(result);
    if (result.status === 'busy') {
      c.header('Retry-After', String(Math.ceil(result.retry_after_ms / 1000)));
      return c.json({ status: 'busy', retry_after_ms: result.retry_after_ms, error: 'The voice is busy — try again in a minute.' }, 503);
    }
    return c.json({ status: 'failed', error: 'Couldn’t make a preview for this sentence.' }, 502);
  } catch (error) {
    console.error('[sentence-audio] preview failed for', id, error);
    return c.json({ status: 'failed', error: 'Couldn’t make a preview for this sentence.' }, 502);
  }
});

app.post('/api/sentences/:id/audio-preview/use', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const sentence = await db.getNoteSentenceById(c.env.DB, id, userId);
  if (!sentence) return c.json({ error: 'Sentence not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const key = typeof (body as { preview_key?: unknown }).preview_key === 'string' ? (body as { preview_key: string }).preview_key : '';
  if (!key) return c.json({ error: 'preview_key is required' }, 400);
  const result = await useSentencePreview(c.env, userId, id, key);
  if (result.status === 'ready') return c.json(result);
  if (result.status === 'changed') return c.json({ status: 'changed', error: 'The sentence changed — make a new preview.' }, 409);
  return c.json({ status: 'gone', error: 'That preview is gone — make a new one.' }, 404);
});

app.post('/api/sentences/:id/audio-preview/discard', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const sentence = await db.getNoteSentenceById(c.env.DB, id, userId);
  if (!sentence) return c.json({ error: 'Sentence not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const key = typeof (body as { preview_key?: unknown }).preview_key === 'string' ? (body as { preview_key: string }).preview_key : '';
  const discarded = key ? await discardSentencePreview(c.env, userId, id, key).catch(() => false) : false;
  return c.json({ discarded });
});

// List a note's sentence set
app.get('/api/notes/:id/sentences', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, id, userId);
  if (!note) return c.json({ error: 'Note not found' }, 404);

  const sentences = await db.getNoteSentences(c.env.DB, id);
  return c.json({ sentences });
});

// Generate (or regenerate) a whole sentence set for a note
app.post('/api/notes/:id/sentences/generate', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, id, userId);
  if (!note) return c.json({ error: 'Note not found' }, 404);

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI service is not configured' }, 500);
  }

  let count: number | undefined;
  let customPrompt: string | null = null;
  let keepExisting = false;
  // 'simple': "+ More sentences" on a listening card short of simple ones (shared/study/listenContext.ts listenMoreWant).
  let want: 'simple' | null = null;
  try {
    const body = await c.req.json<{ count?: number; customPrompt?: string; keepExisting?: boolean; want?: unknown }>();
    count = body?.count;
    customPrompt = body?.customPrompt?.trim() || null;
    keepExisting = body?.keepExisting === true;
    if (body?.want === 'simple') want = 'simple';
  } catch {
    // No body — use defaults
  }

  try {
    // Every row — the card's own sentence included — counts as "already seen", so the set doesn't repeat it.
    const allRows = await db.getNoteSentences(c.env.DB, id);
    const existingRows = allRows.filter((s) => !s.is_card);
    const seen = allRows.map((s) => s.hanzi);

    // The learner's bio, known words and lesson structures (services/sentence-learner-context.ts).
    const learner = await sentenceLearnerContext(c.env.DB, id, note.hanzi);

    const generated = await generateSentenceSet(
      c.env.ANTHROPIC_API_KEY,
      {
        hanzi: note.hanzi,
        pinyin: note.pinyin,
        english: note.english,
        existing: seen,
        bio: learner.bio,
        customPrompt,
        knownWords: learner.knownWords,
        structures: learner.structures,
        style: learner.style,
        want,
      },
      count,
      { fake: c.env.E2E_TEST_MODE === 'true', pinyin: pinyinSources(c.env) }
    );

    // "Keep existing" appends the new batch after what's already there; the
    // default replaces the set so difficulty stays monotonic across it.
    const kept = keepExisting
      ? existingRows.map((s) => ({
          hanzi: s.hanzi,
          pinyin: s.pinyin,
          translation: s.translation,
          audioUrl: s.audio_url,
          focus: s.focus,
          focusNote: s.focus_note,
          structure: s.structure ?? null,
          pinyinChecked: s.pinyin_checked ?? null,
          style: s.style ?? null,
        }))
      : [];

    const stored = await db.replaceNoteSentences(c.env.DB, id, [
      ...kept,
      ...generated.map((s) => ({
        hanzi: s.hanzi,
        pinyin: s.pinyin,
        translation: s.translation,
        audioUrl: null,
        focus: s.focus,
        focusNote: s.focusNote,
        structure: s.structure ?? null,
        pinyinChecked: SENTENCE_PINYIN_CHECK_VERSION,
        style: learner.style,
      })),
    ]);

    const needAudio = stored.filter((s) => !s.audio_url);
    const audioById = await attachSentenceSetAudio(c.env, needAudio, 'interactive');

    const sentences = stored.map((s) => ({
      ...s,
      audio_url: s.audio_url ?? audioById.get(s.id) ?? null,
    }));

    return c.json({ sentences });
  } catch (error) {
    // The real reason stays in the log; the client shows a plain "try again".
    console.error('Sentence set generation error:', error);
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json(
      { error: 'Sentence generation is unavailable right now', retryable },
      retryable ? 503 : 502
    );
  }
});

// Delete a note's sentence set
app.delete('/api/notes/:id/sentences', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, id, userId);
  if (!note) return c.json({ error: 'Note not found' }, 404);

  await db.deleteNoteSentences(c.env.DB, id);
  return c.json({ success: true });
});

/**
 * Offline sync: every sentence the user owns that changed since `since`, whole notes at a time (the card's
 * own sentence row included, migration 0154). The client replaces all local rows for each note in
 * `note_ids` (older clients: each note_id that appears in `sentences`).
 *
 * Paged (Dec 2026) when the client sends `limit` (notes per page): `next` is set while more notes follow —
 * ask again with `after=<next>` and the SAME `since`, keep the FIRST page's `server_time` as the new cursor,
 * and store it only after the last page. A full download (no `since`) clears the device's rows on the first
 * page only. Without `limit` (older apps) everything comes in one answer, as before.
 */
app.get('/api/sentences/changes', async (c) => {
  const userId = c.get('user').id;
  const since = c.req.query('since') || null;
  const limitParam = c.req.query('limit');
  const after = c.req.query('after') || null;
  // Before the query: a set written while it runs is newer than the next cursor.
  const serverTime = new Date().toISOString();
  if (!after) {
    // The card sentence rows of the notes changed since the cursor are made to match their notes first
    // (db/card-sentence.ts): whatever wrote a note's card sentence, its row comes down with this sync.
    await reconcileCardSentencesForUser(c.env.DB, userId, since).catch((err) =>
      console.error('[sentences] card sentence reconcile failed', err)
    );
    // Rows written before the pinyin check (services/sentence-pinyin.ts): a bounded, throttled pass over
    // this user's — a corrected note's rows are bumped past the cursor, so they come down in THIS sync.
    await repairUserSentencePinyinSoon(c.env.DB, userId, pinyinSources(c.env));
  }
  if (limitParam) {
    const page = await db.getNoteSentencesPage(c.env.DB, userId, { since, after, limit: Number(limitParam) || undefined });
    return c.json({ sentences: page.sentences, note_ids: page.noteIds, next: page.next, server_time: serverTime });
  }
  const { sentences, noteIds } = await db.getNoteSentencesForUser(c.env.DB, userId, since);
  // note_ids: every note whose rows these are (a note with none left included) — replace them whole.
  return c.json({ sentences, note_ids: noteIds, server_time: serverTime });
});

/**
 * Coverage overview for the settings screen: how many words have an example
 * sentence, how many have a full generated set, and what the background
 * generation is doing (including the jobs that failed).
 */
app.get('/api/sentences/stats', async (c) => {
  const userId = c.get('user').id;
  const stats = await db.getSentenceCoverageStats(c.env.DB, userId);
  return c.json(stats);
});

/** Default number of card sentences one backfill call gives audio to. */
const CLUE_AUDIO_BATCH = 50;
const CLUE_AUDIO_MAX_BATCH = 250;

/**
 * Backfill audio for card sentences that don't have any.
 *
 * TTS is cheap and quick, but a few hundred clips is more than one request
 * should do, so this queues them one per message and returns immediately —
 * the coverage page watches the number come down.
 */
app.post('/api/sentences/clue-audio', async (c) => {
  const userId = c.get('user').id;

  if (!c.env.GOOGLE_TTS_API_KEY && !c.env.MINIMAX_API_KEY) {
    return c.json({ error: 'TTS is not configured' }, 500);
  }

  let limit = CLUE_AUDIO_BATCH;
  try {
    const body = await c.req.json<{ limit?: number }>();
    if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
      limit = Math.min(CLUE_AUDIO_MAX_BATCH, Math.max(1, Math.round(body.limit)));
    }
  } catch {
    // No body — use the default
  }

  const notes = await db.getNotesMissingClueAudio(c.env.DB, userId, limit);
  for (const note of notes) {
    await enqueueClueAudio(c.env, note.id);
  }
  // Sentence-set rows can be silent for the same reason (a rate-limited
  // generation stores the row without a clip); the same button fixes them.
  const sentences = await db.getSentencesMissingAudio(c.env.DB, userId, limit);
  for (const sentence of sentences) {
    await enqueueSentenceAudio(c.env, sentence.id);
  }

  const remaining =
    (await db.countNotesMissingClueAudio(c.env.DB, userId)) +
    (await db.countSentencesMissingAudio(c.env.DB, userId));
  const queued = notes.length + sentences.length;
  console.log('[clue-audio] Queued', notes.length, 'notes and', sentences.length, 'sentences;', remaining, 'still missing audio');
  return c.json({ queued, remaining });
});

/** Default number of notes a single prefetch sweep will enqueue. */
const SENTENCE_PREFETCH_BATCH = 20;
/** Silent sentence-set rows a prefetch sweep also queues audio for. */
const SENTENCE_AUDIO_SWEEP_BATCH = 20;
const SENTENCE_PREFETCH_MAX_BATCH = 100;

/**
 * Top up the backlog of notes without a sentence set.
 *
 * The client calls this on sync, passing the notes in the current study queue
 * as `note_ids` so what the learner is about to see gets generated first;
 * whatever budget is left goes to the due-soonest notes overall. Bounded per
 * call so a large collection fills in steadily instead of all at once.
 */
app.post('/api/sentences/prefetch', async (c) => {
  const userId = c.get('user').id;

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI service is not configured' }, 500);
  }

  let noteIds: string[] = [];
  let limit = SENTENCE_PREFETCH_BATCH;
  try {
    const body = await c.req.json<{ note_ids?: string[]; limit?: number }>();
    if (Array.isArray(body?.note_ids)) noteIds = body.note_ids.filter((id) => typeof id === 'string');
    if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
      limit = Math.min(SENTENCE_PREFETCH_MAX_BATCH, Math.max(1, Math.round(body.limit)));
    }
  } catch {
    // No body — use defaults
  }

  const notes = await db.getNotesNeedingSentenceSets(c.env.DB, userId, limit, noteIds);
  for (const note of notes) {
    await enqueueSentenceSet(c.env, note.id);
  }

  // The same sweep gives silent set rows another go, a few at a time, so
  // rows that ran out of queue retries still get their clip without anyone
  // pressing a button.
  const silent = await db.getSentencesMissingAudio(c.env.DB, userId, SENTENCE_AUDIO_SWEEP_BATCH);
  for (const sentence of silent) {
    await enqueueSentenceAudio(c.env, sentence.id);
  }
  if (silent.length > 0) {
    console.log('[sentence-set] Prefetch also queued audio for', silent.length, 'silent sentences');
  }

  const remaining = await db.countNotesWithoutSentenceSets(c.env.DB, userId);
  console.log('[sentence-set] Prefetch queued', notes.length, 'notes;', remaining, 'still without a set');
  return c.json({ queued: notes.length, remaining });
});

/**
 * More sentences ADDED to a note's set in the background (the rows arrive with the next sentence sync):
 * - "Listen in context" short of sentences he hasn't heard (`reason` 'fresh', shared/study/listenContext.ts
 *   listenTopUpWant) → `counts[noteId]` more (3–8), at most one job in flight per note, no daily limit,
 *   until the word holds SENTENCE_SET_MAX_TOTAL. Apps before Jan 2027 also ask with 'few' (the same) and
 *   'known' (4 more).
 * - Listening cards ("Listen in context", shared/study/listenContext.ts), no reason: a note with fewer
 *   than five natural sentences in total (contrived rows never count, shared/study/sentenceFocus.ts) — or
 *   fewer than two SIMPLE ones (`listenTopUpPlan`, counted here on the stored rows) — gets more, simple ones
 *   when simple ones are short, at most one job per note a day.
 * `want: 'simple'` (optional) asks a 'fresh' job for short, easy sentences ("Listen in context" short of
 * simple ones); the listening path decides that per note by itself. Older apps send no `want`.
 * Never one given up on; ≤ 50 notes a call.
 */
app.post('/api/sentences/top-up', async (c) => {
  const userId = c.get('user').id;
  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI service is not configured' }, 503);
  }
  let noteIds: string[] = [];
  let why: 'known' | 'few' | 'fresh' | 'production' | null = null;
  let counts: Record<string, unknown> = {};
  let want: 'simple' | undefined;
  try {
    const body = await c.req.json<{ note_ids?: unknown; reason?: unknown; counts?: unknown; want?: unknown }>();
    if (body?.want === 'simple') want = 'simple';
    if (Array.isArray(body?.note_ids)) {
      noteIds = [...new Set(body.note_ids.filter((id): id is string => typeof id === 'string'))];
    }
    if (body?.reason === 'known' || body?.reason === 'few' || body?.reason === 'fresh' || body?.reason === 'production') why = body.reason;
    if (body?.counts && typeof body.counts === 'object' && !Array.isArray(body.counts)) counts = body.counts as Record<string, unknown>;
  } catch {
    // No body
  }
  if (noteIds.length === 0) return c.json({ error: 'note_ids is required' }, 400);

  // "Or say a sentence" (shared/study/productionSentence.ts productionTopUpWant): the device counted fewer than four
  // usable English examples. ONE job per note a day (any sentence job in the last day skips it), added after the set.
  if (why === 'production') {
    const notes = await db.getNotesForSentenceTopUp(c.env.DB, userId, noteIds, SENTENCE_SET_MAX_TOTAL);
    const queued: string[] = [];
    for (const note of notes) {
      const asked = counts[note.id];
      const wanted = typeof asked === 'number' && Number.isFinite(asked) ? Math.round(asked) : SENTENCE_TOPUP_MIN + 1;
      const count = Math.min(SENTENCE_SET_MAX_TOTAL - note.total, Math.max(SENTENCE_TOPUP_MIN, Math.min(SENTENCE_TOPUP_MAX, wanted)));
      if (await enqueueSentenceTopUp(c.env, note.id, count, true, 'production')) queued.push(note.id);
    }
    if (queued.length > 0) console.log('[sentence-set] Production top-up queued for', queued.length, 'notes');
    return c.json({ queued: queued.length, note_ids: queued });
  }

  if (why) {
    const notes = await db.getNotesForFreshTopUp(c.env.DB, userId, noteIds);
    const queued: string[] = [];
    for (const note of notes) {
      if (note.total >= SENTENCE_SET_MAX_TOTAL) continue;
      const asked = counts[note.id];
      const wanted = typeof asked === 'number' && Number.isFinite(asked)
        ? Math.round(asked)
        : why === 'known' ? SENTENCE_KNOWN_TOPUP_COUNT : freshTopUpCount(0);
      const count = Math.min(SENTENCE_SET_MAX_TOTAL - note.total, Math.max(SENTENCE_TOPUP_MIN, Math.min(SENTENCE_TOPUP_MAX, wanted)));
      if (await enqueueSentenceTopUp(c.env, note.id, count, true, why, want)) queued.push(note.id);
    }
    if (queued.length > 0) console.log('[sentence-set] Fresh top-up queued for', queued.length, 'notes (', why, ')');
    return c.json({ queued: queued.length, note_ids: queued });
  }

  // Every note that may be asked today (the once-a-day rule); which need more — and simple ones — is decided on
  // their stored rows (listenTopUpPlan: fewer than five natural sentences, or fewer than two simple ones).
  const eligible = await db.getNotesForSentenceTopUp(c.env.DB, userId, noteIds, Number.POSITIVE_INFINITY);
  const texts = await db.getNoteSentenceTexts(c.env.DB, eligible.map((n) => n.id));
  const queued: string[] = [];
  for (const note of eligible) {
    const t = texts.get(note.id);
    const counts = t ? listenTopUpCounts(t.rows, t.word) : { natural: note.total, simple: 0 };
    const plan = listenTopUpPlan(counts);
    if (!plan) continue;
    if (await enqueueSentenceTopUp(c.env, note.id, plan.count, false, undefined, plan.want)) queued.push(note.id);
  }
  if (queued.length > 0) console.log('[sentence-set] Top-up queued for', queued.length, 'notes');
  return c.json({ queued: queued.length, note_ids: queued });
});

/**
 * The same brief breakdown, for a sentence that isn't a stored row (the Coach's Explain, a chat message).
 * The card's own sentence is a row since migration 0154 and uses `/api/sentences/:id/explain`; older app
 * builds still send it here.
 */
app.post('/api/sentences/explain-text', async (c) => {
  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI service is not configured' }, 500);
  }

  let body: { hanzi?: string; pinyin?: string | null; translation?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'hanzi is required' }, 400);
  }

  const hanzi = body?.hanzi?.trim();
  if (!hanzi) {
    return c.json({ error: 'hanzi is required' }, 400);
  }

  try {
    const explanation = await explainSentenceBriefly(c.env.ANTHROPIC_API_KEY, {
      hanzi,
      pinyin: body.pinyin ?? null,
      translation: body.translation ?? null,
    }, { pinyin: pinyinSources(c.env) });
    return c.json({ explanation });
  } catch (error) {
    console.error('Sentence text explanation error:', error);
    // 503 = worth another try; 502 = Claude declined this one.
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json({ error: 'Failed to explain sentence', retryable }, retryable ? 503 : 502);
  }
});

/**
 * The English line of a row written without one (many card sentences — MCP-added / older notes): the same
 * Haiku breakdown's one-line translation, kept on the row (and, for the card's own sentence, on its note's
 * deprecated sentence_clue_translation) — the breakdown itself is NOT stored, so opening the row later never
 * unfolds a breakdown nobody asked for. A row with English (or a cached breakdown carrying one) answers at once.
 */
app.post('/api/sentences/:id/translate', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const sentence = await db.getNoteSentenceById(c.env.DB, id, userId);
  if (!sentence) return c.json({ error: 'Sentence not found' }, 404);
  const have = sentence.translation?.trim();
  if (have) return c.json({ translation: have, cached: true });
  if (sentence.explanation) {
    try {
      const cached = (JSON.parse(sentence.explanation) as SentenceBriefExplanation).translation?.trim();
      if (cached) {
        await db.setNoteSentenceTranslation(c.env.DB, sentence, cached);
        return c.json({ translation: cached, cached: true });
      }
    } catch {
      // A corrupt cache: ask again below.
    }
  }
  if (!c.env.ANTHROPIC_API_KEY) return c.json({ error: 'AI service is not configured', retryable: true }, 503);
  try {
    const explanation = await explainSentenceBriefly(c.env.ANTHROPIC_API_KEY, {
      hanzi: sentence.hanzi,
      pinyin: sentence.pinyin,
      translation: null,
    }, { pinyin: pinyinSources(c.env) });
    const translation = explanation.translation?.trim();
    if (!translation) return c.json({ error: 'No translation came back', retryable: true }, 503);
    await db.setNoteSentenceTranslation(c.env.DB, sentence, translation);
    return c.json({ translation, cached: false });
  } catch (error) {
    console.error('Sentence translation error:', error);
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json({ error: 'Failed to translate sentence', retryable }, retryable ? 503 : 502);
  }
});

/**
 * A brief breakdown of one sentence — what each word is doing and how the
 * sentence is built. Generated on demand with Haiku (this is a mid-study tap,
 * so speed wins), then cached on the row so it is instant and offline after.
 */
app.post('/api/sentences/:id/explain', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const sentence = await db.getNoteSentenceById(c.env.DB, id, userId);
  if (!sentence) {
    return c.json({ error: 'Sentence not found' }, 404);
  }

  if (sentence.explanation) {
    try {
      return c.json({
        explanation: JSON.parse(sentence.explanation) as SentenceBriefExplanation,
        cached: true,
      });
    } catch {
      // Corrupt cache — fall through and regenerate
    }
  }

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI service is not configured' }, 500);
  }

  try {
    const explanation = await explainSentenceBriefly(c.env.ANTHROPIC_API_KEY, {
      hanzi: sentence.hanzi,
      pinyin: sentence.pinyin,
      translation: sentence.translation,
    }, { pinyin: pinyinSources(c.env) });
    await db.setNoteSentenceExplanation(
      c.env.DB,
      sentence.id,
      sentence.note_id,
      JSON.stringify(explanation)
    );
    // A row without English (many card sentences were written without one) keeps the breakdown's line.
    const translation = explanation.translation?.trim();
    if (!sentence.translation?.trim() && translation) {
      await db.setNoteSentenceTranslation(c.env.DB, sentence, translation).catch((err) =>
        console.error('[sentences] could not keep the translation', err)
      );
    }
    return c.json({ explanation, cached: false });
  } catch (error) {
    console.error('Sentence explanation error:', error);
    return c.json({ error: 'Failed to explain sentence' }, 500);
  }
});

// Write the explanation (fun_facts, shown as "Explanation") of a note that has none — the card's
// ⋯ → "Write an explanation" and the study card's background fill. The old path stays for installed apps.
for (const path of ['/api/notes/:id/generate-explanation', '/api/notes/:id/generate-fun-fact']) {
  app.post(path, async (c) => {
    const userId = c.get('user').id;
    const id = c.req.param('id') as string;

    const note = await db.getNoteById(c.env.DB, id, userId);
    if (!note) {
      return c.json({ error: 'Note not found' }, 404);
    }

    if (!c.env.ANTHROPIC_API_KEY && c.env.E2E_TEST_MODE !== 'true') {
      return c.json({ error: 'AI service is not configured' }, 500);
    }

    try {
      const text = await writeExplanation(c.env, note);
      await content.updateNote(c.env, userId, id, { fun_facts: text }, c.executionCtx, { check: false, audio: false });
      return c.json(await db.getNoteById(c.env.DB, id, userId));
    } catch (error) {
      console.error('Explanation generation error:', error);
      return c.json({ error: 'Failed to write an explanation' }, 500);
    }
  });
}

// Multiple-choice options of a typing card (services/multiple-choice.ts): generated now and stored on the
// note. The generation is kept alive with waitUntil, so a device that gives up after its 8 s still finds
// the options stored on its next showing. Always regenerates (the card's "Regenerate"; the apps read
// existing options with GET /api/notes/:id first).
app.post('/api/notes/:id/generate-multiple-choice', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, id, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }

  // E2E_TEST_MODE answers as if no key were set (the listen card falls back to typing), whatever
  // key the workflow has: specs that test the multiple choice mock this route, and a real answer
  // turned other specs' typing card into a multiple-choice one now and then (study-speak-answer).
  if (!c.env.ANTHROPIC_API_KEY || c.env.E2E_TEST_MODE === 'true') {
    return c.json({ error: 'AI service is not configured' }, 500);
  }
  if (mcCharacters(note.hanzi).length === 0) {
    return c.json({ error: 'No characters to generate options for' }, 400);
  }

  const started = Date.now();
  const work = ensureMcOptions(c.env.DB, note, { apiKey: c.env.ANTHROPIC_API_KEY });
  try {
    c.executionCtx.waitUntil(work.catch(() => undefined));
  } catch {
    // no execution context (tests): the await below carries it
  }
  try {
    await work;
    void trackServer('server.mc_generated', { via: 'card', ms: Date.now() - started, ok: true }, { env: c.env, userId }).catch(() => undefined);
    const updatedNote = await db.getNoteById(c.env.DB, id, userId);
    return c.json(updatedNote);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    console.error(`[MC Generation] Error for note ${id}: ${errMsg}`);
    void trackServer('server.mc_generated', { via: 'card', ms: Date.now() - started, ok: false }, { env: c.env, userId }).catch(() => undefined);
    const retryable = !(error instanceof StructuredCallError) || error.retryable;
    return c.json({ error: 'Couldn’t build options for this word right now.', retryable }, retryable ? 503 : 502);
  }
});

// Make multiple-choice options AHEAD of study (services/multiple-choice.ts): the apps' sync sends the
// upcoming queue's typing cards whose notes have none (shared/cards/multipleChoice.ts mcPrefetchNoteIds);
// they are generated on card-check-queue and read with the note on the next showing / sync.
//   POST { note_ids (≤ 20) } → { queued, note_ids }   (E2E_TEST_MODE / no key / no queue: { queued: 0 })
app.post('/api/notes/multiple-choice/prefetch', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ note_ids?: unknown }>().catch(() => ({} as { note_ids?: unknown }));
  if (!Array.isArray(body?.note_ids)) return c.json({ error: 'note_ids must be a list', problems: ['note_ids must be a list'] }, 400);
  const ids = [...new Set(body.note_ids.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 100))];
  if (ids.length > MC_PREFETCH_MAX) return c.json({ error: `At most ${MC_PREFETCH_MAX} notes a call`, problems: [`at most ${MC_PREFETCH_MAX} note_ids`] }, 400);
  // A stand-in in E2E: never turn another spec's typing card into a multiple-choice one.
  if (c.env.E2E_TEST_MODE === 'true' || !c.env.ANTHROPIC_API_KEY || !c.env.CARD_CHECK_QUEUE || ids.length === 0) {
    return c.json({ queued: 0, note_ids: [] });
  }
  const todo = notesNeedingMc(await loadOwnNotes(c.env.DB, userId, ids)).map((n) => n.id);
  if (todo.length === 0) return c.json({ queued: 0, note_ids: [] });
  await c.env.CARD_CHECK_QUEUE.send({ kind: 'multiple_choice', userId, noteIds: todo });
  void trackServer('server.mc_prefetch', { asked: ids.length, queued: todo.length }, { env: c.env, userId }).catch(() => undefined);
  return c.json({ queued: todo.length, note_ids: todo });
});

// Regenerate all audio in a deck with MiniMax
app.post('/api/decks/:id/regenerate-all-audio', async (c) => {
  const userId = c.get('user').id;
  const deckId = c.req.param('id');

  const deck = await db.getDeckWithNotes(c.env.DB, deckId, userId);
  if (!deck) {
    return c.json({ error: 'Deck not found' }, 404);
  }

  if (!c.env.MINIMAX_API_KEY) {
    return c.json({ error: 'MiniMax TTS is not configured' }, 500);
  }

  // Get optional note IDs from request body for selective regeneration
  let body: { noteIds?: string[] } = {};
  try {
    body = await c.req.json();
  } catch {
    // No body, regenerate all eligible notes
  }

  // Find notes to regenerate
  let notesToRegenerate = deck.notes;

  if (body.noteIds && body.noteIds.length > 0) {
    // Regenerate only selected notes
    const selectedIds = new Set(body.noteIds);
    notesToRegenerate = deck.notes.filter(note => selectedIds.has(note.id));
  } else {
    // Regenerate notes with gtts or null audio_provider (legacy behavior)
    notesToRegenerate = deck.notes.filter(note =>
      note.audio_url && (!note.audio_provider || note.audio_provider === 'gtts')
    );
  }

  if (notesToRegenerate.length === 0) {
    return c.json({ regenerating: 0, message: 'No notes to regenerate' });
  }

  // Process regeneration in background
  let regenerated = 0;
  const errors: string[] = [];

  // Through tts-queue at the shared MiniMax rate (docs/AUDIO.md); each clip is
  // idempotent and swaps keys without taking a clip a student's copy still uses.
  c.executionCtx.waitUntil((async () => {
    for (const note of notesToRegenerate) {
      if (await enqueueClip(c.env, { kind: 'word', id: note.id }, { priority: 'batch', force: true })) regenerated++;
      else errors.push(`Failed to queue audio for ${note.hanzi}`);
    }
    console.log(`[Regenerate All] Queued: ${regenerated}/${notesToRegenerate.length}`);
  })());

  // Return immediately with count of notes being processed
  return c.json({
    regenerating: notesToRegenerate.length,
    message: `Regenerating ${notesToRegenerate.length} notes with MiniMax audio in background. Refresh to see progress.`,
  });
});

// ============ Cards ============

app.get('/api/cards/due', async (c) => {
  const userId = c.get('user').id;
  const deckId = c.req.query('deck_id');
  const includeNew = c.req.query('include_new') !== 'false';
  const limit = parseInt(c.req.query('limit') || '20', 10);

  const cards = await db.getDueCards(c.env.DB, userId, deckId, includeNew, limit);
  return c.json(cards);
});

// Queue counts for Anki-style display (must be before :id route)
app.get('/api/cards/queue-counts', async (c) => {
  const userId = c.get('user').id;
  const deckId = c.req.query('deck_id');
  const localDate = c.req.query('local_date');

  const counts = await db.getQueueCounts(c.env.DB, userId, deckId, localDate);
  return c.json(counts);
});

app.get('/api/cards/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const card = await db.getCardWithNote(c.env.DB, id, userId);
  if (!card) {
    return c.json({ error: 'Card not found' }, 404);
  }
  return c.json(card);
});

// ============ Anki-style Study ============

// Get next card to study
app.get('/api/study/next-card', async (c) => {
  const userId = c.get('user').id;
  const deckId = c.req.query('deck_id');
  const excludeNotes = c.req.query('exclude_notes');
  const ignoreDailyLimit = c.req.query('ignore_daily_limit') === 'true';
  const localDate = c.req.query('local_date');

  const excludeNoteIds = excludeNotes ? excludeNotes.split(',').filter(Boolean) : [];

  const card = await db.getNextStudyCard(c.env.DB, userId, deckId, excludeNoteIds, ignoreDailyLimit, localDate);
  const counts = await db.getQueueCounts(c.env.DB, userId, deckId, localDate);

  if (!card) {
    // Check if there are more new cards beyond the daily limit
    const hasMoreNewCards = await db.getNextStudyCard(c.env.DB, userId, deckId, excludeNoteIds, true, localDate);
    return c.json({ card: null, counts, hasMoreNewCards: !!hasMoreNewCards });
  }

  // Get deck settings for interval previews
  let settings = DEFAULT_DECK_SETTINGS;
  if (card.note.deck_id) {
    const deckSettings = await db.getDeckSettings(c.env.DB, card.note.deck_id, userId);
    if (deckSettings) {
      settings = deckSettings;
    }
  }

  // Calculate interval previews for all ratings
  const intervalPreviews = {
    0: getIntervalPreview(0, card.queue, card.learning_step, card.ease_factor, card.interval, card.repetitions, settings),
    1: getIntervalPreview(1, card.queue, card.learning_step, card.ease_factor, card.interval, card.repetitions, settings),
    2: getIntervalPreview(2, card.queue, card.learning_step, card.ease_factor, card.interval, card.repetitions, settings),
    3: getIntervalPreview(3, card.queue, card.learning_step, card.ease_factor, card.interval, card.repetitions, settings),
  };

  return c.json({ card, counts, intervalPreviews });
});

// Submit review with Anki-style scheduling
app.post('/api/study/review', async (c) => {
  const userId = c.get('user').id;
  const { card_id, rating, time_spent_ms, user_answer, session_id, reviewed_at, offline_result, event_id, local_date } = await c.req.json<{
    card_id: string;
    rating: Rating;
    time_spent_ms?: number;
    user_answer?: string;
    session_id?: string;
    reviewed_at?: string; // ISO timestamp from client (for offline sync)
    event_id?: string; // Client-generated event ID for idempotency
    local_date?: string; // Client's local date YYYY-MM-DD (for timezone-correct daily limits)
    offline_result?: {
      queue: number;
      learning_step: number;
      ease_factor: number;
      interval: number;
      repetitions: number;
      next_review_at: string | null;
      due_timestamp: number | null;
      // FSRS fields
      stability?: number;
      difficulty?: number;
      lapses?: number;
    };
  }>();

  if (!card_id || rating === undefined) {
    return c.json({ error: 'card_id and rating are required' }, 400);
  }

  // Get current card state (verify ownership)
  const card = await db.getCardWithNote(c.env.DB, card_id, userId);
  if (!card) {
    return c.json({ error: 'Card not found' }, 404);
  }

  // Get deck settings
  let settings = DEFAULT_DECK_SETTINGS;
  if (card.note.deck_id) {
    const deckSettings = await db.getDeckSettings(c.env.DB, card.note.deck_id, userId);
    if (deckSettings) {
      settings = deckSettings;
    }
  }

  // If this is a new card being studied, increment daily count
  if (card.queue === CardQueue.NEW) {
    await db.incrementDailyNewCount(c.env.DB, userId, card.note.deck_id, local_date);
  }

  // Use offline_result if provided (from offline sync), otherwise calculate
  let result;
  if (offline_result) {
    // Trust the offline calculation - convert to SchedulerResult format
    result = {
      queue: offline_result.queue,
      learning_step: offline_result.learning_step,
      ease_factor: offline_result.ease_factor,
      interval: offline_result.interval,
      repetitions: offline_result.repetitions,
      next_review_at: offline_result.next_review_at ? new Date(offline_result.next_review_at) : null,
      due_timestamp: offline_result.due_timestamp,
      // FSRS fields
      stability: offline_result.stability || card.stability || 0,
      difficulty: offline_result.difficulty || card.difficulty || 5,
      lapses: offline_result.lapses || card.lapses || 0,
    };
  } else {
    // Calculate new scheduling values using FSRS algorithm
    result = scheduleCard(
      rating,
      card.queue,
      card.learning_step,
      card.ease_factor,
      card.interval,
      card.repetitions,
      settings,
      card.stability,
      card.difficulty,
      card.lapses
    );
  }

  // Create review event (source of truth for sync)
  const actualReviewedAt = reviewed_at || new Date().toISOString();
  await db.createReviewEvent(
    c.env.DB,
    card_id,
    userId,
    rating,
    actualReviewedAt,
    time_spent_ms,
    user_answer,
    undefined, // recordingUrl - will be updated separately
    {
      queue: result.queue,
      ease_factor: result.ease_factor,
      interval: result.interval,
      next_review_at: result.next_review_at?.toISOString() || null,
    }
  );
  // The cached state = the replay of the card's events (never the client's / scheduler's result).
  await recomputeCards(c.env.DB, userId, [card_id]);

  // Get updated queue counts
  const counts = await db.getQueueCounts(c.env.DB, userId, card.note.deck_id, local_date);

  return c.json({
    success: true,
    counts,
    next_queue: result.queue,
    next_interval: result.interval,
    next_due: result.due_timestamp || result.next_review_at?.toISOString(),
  }, 201);
});

// ============ Deck Settings ============

app.put('/api/decks/:id/settings', async (c) => {
  const userId = c.get('user').id;
  const deckId = c.req.param('id');
  const settings = await c.req.json<Record<string, unknown>>();
  try {
    const deck = await content.updateDeckSettings(c.env.DB, userId, deckId, settings);
    if (!deck) {
      return c.json({ error: 'Deck not found' }, 404);
    }
    return c.json(deck);
  } catch (err) {
    return contentErrorResponse(c, err) ?? Promise.reject(err);
  }
});

// ============ Study Sessions ============

app.post('/api/study/sessions', async (c) => {
  const userId = c.get('user').id;
  const { deck_id } = await c.req.json<{ deck_id?: string }>();
  const session = await db.createStudySession(c.env.DB, userId, deck_id);
  // Nothing current calls this: a row here means an old client is still in use.
  void trackServer('server.study_session_api');
  return c.json(session, 201);
});

app.get('/api/study/sessions/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const session = await db.getSessionWithReviews(c.env.DB, id, userId);
  if (!session) {
    return c.json({ error: 'Session not found' }, 404);
  }
  return c.json(session);
});

app.post('/api/study/sessions/:id/reviews', async (c) => {
  const userId = c.get('user').id;
  const sessionId = c.req.param('id');
  const { card_id, rating, time_spent_ms, user_answer } = await c.req.json<{
    card_id: string;
    rating: Rating;
    time_spent_ms?: number;
    user_answer?: string;
  }>();

  if (!card_id || rating === undefined) {
    return c.json({ error: 'card_id and rating are required' }, 400);
  }

  // Get current card state (verify ownership)
  const card = await db.getCardById(c.env.DB, card_id, userId);
  if (!card) {
    return c.json({ error: 'Card not found' }, 404);
  }

  // Calculate new SM-2 values
  const sm2Result = calculateSM2(
    rating,
    card.ease_factor,
    card.interval,
    card.repetitions
  );

  // Create review event (source of truth)
  const reviewedAt = new Date().toISOString();
  await db.createReviewEvent(
    c.env.DB,
    card_id,
    userId,
    rating,
    reviewedAt,
    time_spent_ms,
    user_answer,
    undefined, // recordingUrl
    {
      queue: card.queue, // Note: SM-2 doesn't update queue, keeping original
      ease_factor: sm2Result.easeFactor,
      interval: sm2Result.interval,
      next_review_at: sm2Result.nextReviewAt.toISOString(),
    }
  );
  // The cached state = the replay of the card's events (services/card-state.ts).
  await recomputeCards(c.env.DB, userId, [card_id]);

  return c.json({
    success: true,
    next_review_at: sm2Result.nextReviewAt.toISOString(),
    interval: sm2Result.interval,
  }, 201);
});

app.put('/api/study/sessions/:id/complete', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const session = await db.completeStudySession(c.env.DB, id, userId);
  if (!session) {
    return c.json({ error: 'Session not found' }, 404);
  }
  return c.json(session);
});

// ============ Note Audio Recordings ============

app.get('/api/notes/:id/audio', async (c) => {
  const userId = c.get('user').id;
  const noteId = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, noteId, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }

  const recordings = await db.getNoteAudioRecordings(c.env.DB, noteId);
  return c.json(recordings);
});

app.post('/api/notes/:id/audio', async (c) => {
  const user = c.get('user');
  const userId = user.id;
  const noteId = c.req.param('id');

  const note = await db.getNoteById(c.env.DB, noteId, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }

  const contentType = c.req.header('Content-Type') || '';

  if (contentType.includes('multipart/form-data')) {
    // File upload (user/tutor recording)
    const formData = await c.req.formData();
    const file = formData.get('file') as unknown;
    const speakerName = (formData.get('speaker_name') as string) || 'My Recording';

    if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) {
      return c.json({ error: 'file is required' }, 400);
    }

    const blob = file as Blob;
    if (blob.size > MAX_RECORDING_BYTES) return c.json({ error: 'Recording too large' }, 413);
    const { generateId: genId } = await import('./services/cards');
    const recordingId = genId();
    const key = `recordings/${noteId}/${recordingId}.webm`;
    const arrayBuffer = await blob.arrayBuffer();
    await storeAudio(c.env.AUDIO_BUCKET, key, arrayBuffer, blob.type);

    const recording = await db.addNoteAudioRecording(
      c.env.DB, noteId, key, 'user', speakerName, userId
    );

    return c.json(recording, 201);
  } else {
    // JSON request - generate TTS audio
    let provider: 'minimax' | 'gtts' = 'minimax';
    let speed: number | undefined;
    let voiceId: string | undefined;
    let speakerName: string | undefined;
    try {
      const body = await c.req.json() as { generate?: boolean; provider?: string; speed?: number; voiceId?: string; speakerName?: string };
      if (body.provider === 'minimax' || body.provider === 'gtts') {
        provider = body.provider;
      }
      if (body.speed !== undefined) {
        speed = Math.max(0.3, Math.min(1.5, body.speed));
      }
      // A voice removed by ear (an older app's list / "Random") → the house voice.
      if (body.voiceId && typeof body.voiceId === 'string' && !removedVoiceReason(body.voiceId)) {
        voiceId = body.voiceId;
      }
      if (body.speakerName && typeof body.speakerName === 'string') {
        speakerName = body.speakerName;
      }
    } catch {
      // Default to gtts
    }

    if (!c.env.GOOGLE_TTS_API_KEY && !c.env.MINIMAX_API_KEY) {
      return c.json({ error: 'TTS is not configured' }, 500);
    }

    try {
      void provider; // MiniMax only (docs/AUDIO.md)
      const result = await generateTTS(c.env, note.hanzi, noteId, { speed, voiceId, priority: 'interactive' });
      if (!result) {
        return c.json({ error: 'Failed to generate audio' }, 500);
      }

      const recording = await db.addNoteAudioRecording(
        c.env.DB, noteId, result.audioKey, result.provider, speakerName || 'AI Generated', null
      );

      return c.json(recording, 201);
    } catch (error) {
      console.error('TTS generation error:', error);
      return c.json({ error: 'Failed to generate audio' }, 500);
    }
  }
});

app.put('/api/notes/:id/audio/:recordingId/primary', async (c) => {
  const userId = c.get('user').id;
  const noteId = c.req.param('id');
  const recordingId = c.req.param('recordingId');

  const note = await db.getNoteById(c.env.DB, noteId, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }

  if (!(await db.setAudioRecordingPrimary(c.env.DB, noteId, recordingId))) {
    return c.json({ error: 'Recording not found' }, 404);
  }
  return c.json({ success: true });
});

app.delete('/api/notes/:id/audio/:recordingId', async (c) => {
  const userId = c.get('user').id;
  const noteId = c.req.param('id');
  const recordingId = c.req.param('recordingId');

  const note = await db.getNoteById(c.env.DB, noteId, userId);
  if (!note) {
    return c.json({ error: 'Note not found' }, 404);
  }

  const result = await db.deleteAudioRecording(c.env.DB, noteId, recordingId);
  if (!result) {
    return c.json({ error: 'Recording not found' }, 404);
  }

  // Delete the audio file from R2
  try {
    await deleteAudio(c.env.AUDIO_BUCKET, result.audio_url);
  } catch (err) {
    console.error('[Delete Audio Recording] Failed to delete from R2:', err);
  }

  return c.json({ success: true });
});

// ============ Audio ============

/** A pronunciation take is a few seconds of compressed audio; 15 MB is generous. */
const MAX_RECORDING_BYTES = 15 * 1024 * 1024;

app.post('/api/audio/upload', async (c) => {
  const user = c.get('user');
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const userId = user.id;

  const formData = await c.req.formData();
  const file = formData.get('file') as unknown;
  const reviewId = formData.get('review_id') as string | null;
  const cardId = formData.get('card_id') as string | null;

  console.log('[audio/upload] userId:', userId, 'cardId:', cardId, 'reviewId:', reviewId);

  // Check if file is a Blob/File (has arrayBuffer method)
  if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) {
    return c.json({ error: 'file is required' }, 400);
  }

  // Need either review_id or card_id
  if (!reviewId && !cardId) {
    return c.json({ error: 'review_id or card_id is required' }, 400);
  }

  let targetReviewId = reviewId;

  // If card_id provided instead of review_id, find the most recent review event for this card by this user
  if (!targetReviewId && cardId) {
    console.log('[audio/upload] Looking for review with card_id:', cardId, 'user_id:', userId);
    const recentReview = await c.env.DB.prepare(`
      SELECT id
      FROM review_events
      WHERE card_id = ? AND user_id = ?
      ORDER BY reviewed_at DESC
      LIMIT 1
    `).bind(cardId, userId).first<{ id: string }>();

    console.log('[audio/upload] Query result:', recentReview);

    if (!recentReview) {
      return c.json({ error: 'No review found for this card' }, 404);
    }
    targetReviewId = recentReview.id;
  }

  // The key is derived from the review id, so the id must be a PLAIN id — "messages/<id>",
  // "lessons/…" or "<noteId>/…" overwrote other people's voice messages, lesson takes and note
  // recordings (security audit, Nov 2026). The event may not have synced yet (offline queue), so a
  // missing row is fine; another account's row is not.
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(targetReviewId!)) {
    return c.json({ error: 'Invalid review id' }, 400);
  }
  const existing = await c.env.DB.prepare('SELECT user_id FROM review_events WHERE id = ?')
    .bind(targetReviewId).first<{ user_id: string }>();
  if (existing && existing.user_id !== userId) {
    return c.json({ error: 'No review found for this card' }, 404);
  }

  const blob = file as Blob;
  if (blob.size > MAX_RECORDING_BYTES) return c.json({ error: 'Recording too large' }, 413);
  const key = getRecordingKey(targetReviewId!);
  const arrayBuffer = await blob.arrayBuffer();
  await storeAudio(c.env.AUDIO_BUCKET, key, arrayBuffer, blob.type);

  // Update review event with recording URL
  // Only the caller's own review (a review_id of someone else's event changes nothing).
  const updated = await c.env.DB.prepare('UPDATE review_events SET recording_url = ? WHERE id = ? AND user_id = ?')
    .bind(key, targetReviewId, userId)
    .run();
  // The tutor's "Needs your ear" check (transcript + Azure score), in the background.
  // The tutor's "Needs your ear" check (a Mandarin transcription + score) is the Chinese app's only:
  // a Spanish-app recording is never checked as Chinese (docs/SPANISH_APP.md "Skipped jobs").
  if ((updated.meta?.changes ?? 0) > 0 && appOf(user) === 'zh') c.executionCtx.waitUntil(enqueueRecordingCheck(c.env, targetReviewId!, userId));

  return c.json({ key, url: await mediaPathFor(c.env, key) }, 201);
});

// All audio URLs the user owns, for offline prefetch. Distinct path so it
// can't collide with the /api/audio/* file-serving wildcard below.
app.get('/api/audio-manifest', async (c) => {
  const userId = c.get('user').id;
  const urls = await db.getAudioManifest(c.env.DB, userId);
  return c.json({ urls });
});

// ============ Audio quality ============
//
// Mounted at /api/audio-quality, NOT under /api/audio/: that prefix is public
// (clip files are served without auth), so a handler there has no user and
// crashes on c.get('user'). Same reason /api/audio-manifest lives where it does.
//
// Every clip records which provider made it. The Google fallback produces a
// different voice at half the bitrate with time-stretched slow speech — the
// "crunchy" audio — so these routes exist to count those clips, find the ones
// stored before the provider was recorded, and replace them.

app.get('/api/audio-quality', async (c) => {
  const userId = c.get('user').id;
  const stats = await db.getAudioQualityStats(c.env.DB, userId);
  return c.json(stats);
});

const AUDIO_CLASSIFY_BATCH = 100;
const AUDIO_CLASSIFY_MAX_BATCH = 300;

/**
 * Work out the provider of clips stored before it was recorded, by reading the
 * first frame header of each from R2 (a 2 KB range read, no download). Bounded
 * per call; the client loops until nothing is left.
 */
app.post('/api/audio-quality/classify', async (c) => {
  const userId = c.get('user').id;
  let limit = AUDIO_CLASSIFY_BATCH;
  try {
    const body = await c.req.json<{ limit?: number }>();
    if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
      limit = Math.min(AUDIO_CLASSIFY_MAX_BATCH, Math.max(1, Math.round(body.limit)));
    }
  } catch {
    // No body — default batch
  }

  const pending = await db.getUnclassifiedAudio(c.env.DB, userId, limit);
  const classify = async (key: string): Promise<string> => {
    const object = await getAudio(c.env.AUDIO_BUCKET, key, { offset: 0, length: 2048 });
    if (!object) return 'missing';
    return classifyMp3(new Uint8Array(await object.arrayBuffer()));
  };

  let classified = 0;
  let found = 0;
  const jobs: Array<() => Promise<void>> = [
    ...pending.notes.map(n => async () => {
      const provider = await classify(n.audio_url);
      await db.setNoteAudioProvider(c.env.DB, n.id, provider);
      classified++;
      if (provider === 'gtts') found++;
    }),
    ...pending.clues.map(n => async () => {
      const provider = await classify(n.audio_url);
      await db.setClueAudioProvider(c.env.DB, n.id, provider);
      classified++;
      if (provider === 'gtts') found++;
    }),
    ...pending.sentences.map(sn => async () => {
      const provider = await classify(sn.audio_url);
      await db.setSentenceAudioProvider(c.env.DB, sn.id, provider);
      classified++;
      if (provider === 'gtts') found++;
    }),
  ];
  // A few at a time: each is one small R2 read plus one D1 write.
  const CONCURRENCY = 8;
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        try {
          await job();
        } catch (error) {
          console.error('[audio-classify] failed', error);
        }
      }
    })
  );

  const remaining = await db.getUnclassifiedAudio(c.env.DB, userId, 1);
  const remainingCount = remaining.notes.length + remaining.clues.length + remaining.sentences.length;
  console.log('[audio-classify] Classified', classified, 'clips,', found, 'from Google fallback');
  return c.json({ classified, found_fallback: found, remaining: remainingCount > 0 });
});

const AUDIO_REGEN_BATCH = 50;
const AUDIO_REGEN_MAX_BATCH = 250;

/** Queue replacement of known Google-fallback clips with MiniMax. */
app.post('/api/audio-quality/regenerate', async (c) => {
  const userId = c.get('user').id;
  if (!c.env.MINIMAX_API_KEY) {
    return c.json({ error: 'MiniMax is not configured' }, 500);
  }
  let limit = AUDIO_REGEN_BATCH;
  try {
    const body = await c.req.json<{ limit?: number }>();
    if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
      limit = Math.min(AUDIO_REGEN_MAX_BATCH, Math.max(1, Math.round(body.limit)));
    }
  } catch {
    // No body — default batch
  }

  const targets = await db.getFallbackAudioTargets(c.env.DB, userId, limit);
  let queued = 0;
  // tts-queue, batch priority: a Google clip is replaced by a current MiniMax one (docs/AUDIO.md).
  for (const noteId of targets.notes) if (await enqueueClip(c.env, { kind: 'word', id: noteId })) queued++;
  for (const noteId of targets.clues) if (await enqueueClip(c.env, { kind: 'clue', id: noteId })) queued++;
  for (const sentenceId of targets.sentences) if (await enqueueClip(c.env, { kind: 'sentence', id: sentenceId })) queued++;

  const stats = await db.getAudioQualityStats(c.env.DB, userId);
  const remaining = stats.notes.gtts + stats.clues.gtts + stats.sentences.gtts;
  console.log('[audio-regen] Queued', queued, 'fallback clips;', remaining, 'still recorded as gtts');
  return c.json({ queued, remaining });
});

// R2 objects: generated content is public, person-made media needs a credential +
// authorisation, everything else is 404 (routes/media.ts, shared/media/access.ts).
app.get('/api/audio/*', serveAudio);

// ============ Transcription ============
// POST /api/transcribe (the upload path: Whisper → Soniox async → Gemini) and
// POST /api/transcribe/live (the temporary Soniox key) live in routes/transcription.ts.

// ============ AI Generation ============

app.post('/api/ai/generate-deck', async (c) => {
  const userId = c.get('user').id;
  const { prompt, deck_name } = await c.req.json<{ prompt: string; deck_name?: string }>();

  if (!prompt) {
    return c.json({ error: 'prompt is required' }, 400);
  }

  const e2e = c.env.E2E_TEST_MODE === 'true';
  if (!c.env.ANTHROPIC_API_KEY && !e2e) {
    return c.json({ error: 'AI generation is not configured' }, 500);
  }

  try {
    // E2E_TEST_MODE: a canned deck (services/generate-deck-fake.ts), whatever key is set.
    const generated = e2e ? fakeGeneratedDeck(prompt, deck_name) : await generateDeck(c.env.ANTHROPIC_API_KEY!, prompt, deck_name);
    // One repair round for explanations that still read as a performance (services/explanation-rewrite.ts).
    generated.notes = await polishExplanations(c.env, generated.notes);

    const deck = await content.createDeck(c.env.DB, userId, { name: generated.deck_name, description: generated.deck_description });
    // Audio is awaited so the response already carries the clip URLs.
    const made = await content.createNotes(c.env, userId, deck.id, generated.notes, { audio: 'await', sentences: true, bg: c.executionCtx });
    if (made.failed.length) console.warn('[API] generate-deck skipped notes:', made.failed);
    const notes = await Promise.all(made.created.map(async (n) => (await db.getNoteById(c.env.DB, n.id)) ?? n));
    return c.json({ deck, notes }, 201);
  } catch (error) {
    console.error('AI generation error:', error);
    return c.json({ error: 'Failed to generate deck' }, 500);
  }
});

app.post('/api/ai/suggest-cards', async (c) => {
  const { context, count } = await c.req.json<{ context: string; count?: number }>();

  if (!context) {
    return c.json({ error: 'context is required' }, 400);
  }

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI generation is not configured' }, 500);
  }

  try {
    const suggestions = await polishExplanations(c.env, await suggestCards(c.env.ANTHROPIC_API_KEY, context, count));
    return c.json({ suggestions });
  } catch (error) {
    console.error('AI suggestion error:', error);
    return c.json({ error: 'Failed to generate suggestions' }, 500);
  }
});

// ============ Sentence Analysis (Learning Subtitles) ============

app.post('/api/sentence/analyze', async (c) => {
  const { sentence } = await c.req.json<{ sentence: string }>();

  if (!sentence || typeof sentence !== 'string' || !sentence.trim()) {
    return c.json({ error: 'sentence is required' }, 400);
  }

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI analysis is not configured' }, 500);
  }

  try {
    const breakdown = await analyzeSentence(c.env.ANTHROPIC_API_KEY, sentence.trim());
    // Claude's pinyin (the line + each chunk): only the impossible is corrected (pinyin-check.ts).
    await fixSpecPinyin(breakdown, pinyinSources(c.env)).catch(() => []);
    return c.json(breakdown);
  } catch (error) {
    console.error('Sentence analysis error:', error);
    return c.json({ error: 'Failed to analyze sentence' }, 500);
  }
});

// ============ Sentence Coach (correct & critique) ============

app.post('/api/sentence/coach', async (c) => {
  const { sentence } = await c.req.json<{ sentence: string }>();

  if (!sentence || typeof sentence !== 'string' || !sentence.trim()) {
    return c.json({ error: 'sentence is required' }, 400);
  }

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI coaching is not configured' }, 500);
  }

  try {
    const result = await coachSentence(c.env.ANTHROPIC_API_KEY, sentence.trim());
    // Claude's pinyin of the corrected sentence / alternatives: only the impossible is corrected (pinyin-check.ts).
    await fixSpecPinyin(result, pinyinSources(c.env)).catch(() => []);
    return c.json(result);
  } catch (error) {
    console.error('Sentence coach error:', error);
    return c.json({ error: 'Failed to coach sentence' }, 500);
  }
});

// Thorough explanation of a sentence (Sentence Coach "Explain" mode)
app.post('/api/sentence/explain', async (c) => {
  const { sentence } = await c.req.json<{ sentence: string }>();

  if (!sentence || typeof sentence !== 'string' || !sentence.trim()) {
    return c.json({ error: 'sentence is required' }, 400);
  }

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI explanation is not configured' }, 500);
  }

  try {
    const result = await explainSentence(c.env.ANTHROPIC_API_KEY, sentence.trim());
    // Claude's pinyin (the sentence + each word): only the impossible is corrected (pinyin-check.ts).
    await fixSpecPinyin(result, pinyinSources(c.env)).catch(() => []);
    return c.json(result);
  } catch (error) {
    console.error('Sentence explain error:', error);
    return c.json({ error: 'Failed to explain sentence' }, 500);
  }
});

// ============ Sentence Coach Conversations: routes/coach.ts ============

// ============ Graded Readers ============

// List all graded readers for the user.
// ?include_pages=true returns each reader with its pages (used by offline sync).
app.get('/api/readers', async (c) => {
  const userId = c.get('user').id;
  // queue_position = the 1-based place in the reader queue ("Up next", services/reader-queue.ts);
  // null for read / not-ready stories. queue_priority (the row) is what the devices sort by offline.
  const positions = await readerQueuePositions(c.env.DB, userId);
  if (c.req.query('include_pages') === 'true') {
    const readers = await db.getGradedReadersWithPages(c.env.DB, userId);
    return c.json(withQueuePositions(readers, positions));
  }
  const readers = await db.getGradedReaders(c.env.DB, userId);
  return c.json(withQueuePositions(readers, positions));
});

// ============ Reader Review Events (Event-Sourced Sync) ============
// Readers are scheduled with FSRS like cards. Events are the source of truth;
// the client computes reader state from them. These endpoints mirror
// POST/GET /api/reviews.

// Upload batch of reader review events (from offline sync)
app.post('/api/reader-reviews', async (c) => {
  const userId = c.get('user').id;
  const { events } = await c.req.json<{
    events: Array<{
      id: string;
      reader_id: string;
      rating: Rating;
      reviewed_at: string;
      time_spent_ms?: number | null;
    }>;
  }>();

  if (!events || !Array.isArray(events)) {
    return c.json({ error: 'events array is required' }, 400);
  }
  if (events.length === 0) {
    return c.json({ created: 0, skipped: 0, skipped_orphans: 0 });
  }
  for (const event of events) {
    if (!event.id || !event.reader_id || event.rating === undefined || !event.reviewed_at) {
      return c.json({ error: 'Each event must have id, reader_id, rating, and reviewed_at' }, 400);
    }
  }

  // Verify which readers belong to this user; skip orphans (deleted readers)
  const readerIds = [...new Set(events.map(e => e.reader_id))];
  const validReaderIds = new Set<string>();
  const CHECK_CHUNK = 90;
  for (let i = 0; i < readerIds.length; i += CHECK_CHUNK) {
    const chunk = readerIds.slice(i, i + CHECK_CHUNK);
    const rows = await c.env.DB.prepare(`
      SELECT id FROM graded_readers
      WHERE user_id = ? AND id IN (${chunk.map(() => '?').join(',')})
    `).bind(userId, ...chunk).all<{ id: string }>();
    for (const row of rows.results) {
      validReaderIds.add(row.id);
    }
  }

  const validEvents = events.filter(e => validReaderIds.has(e.reader_id));
  const skippedOrphans = events.length - validEvents.length;
  if (skippedOrphans > 0) {
    console.log(`[API reader-reviews] Skipping ${skippedOrphans} events for deleted/missing readers`);
  }

  const result = validEvents.length > 0
    ? await db.createReaderReviewEventsBatch(
        c.env.DB,
        validEvents.map(e => ({ ...e, user_id: userId }))
      )
    : { created: 0, skipped: 0 };

  return c.json({ ...result, skipped_orphans: skippedOrphans });
});

// Get reader review events since a timestamp (for sync)
app.get('/api/reader-reviews', async (c) => {
  const userId = c.get('user').id;
  const since = c.req.query('since');
  const afterId = c.req.query('after_id') || '';
  const limit = parseInt(c.req.query('limit') || '1000', 10);

  if (!since) {
    return c.json({ error: 'since parameter is required (ISO timestamp)' }, 400);
  }

  const events = await db.getReaderReviewEventsSince(c.env.DB, userId, since, limit, afterId);

  return c.json({
    events,
    has_more: events.length >= limit,
    server_time: new Date().toISOString(),
  });
});

// Get a specific graded reader with pages
app.get('/api/readers/:id', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('id');

  const reader = await db.getGradedReader(c.env.DB, readerId, userId);
  if (!reader) {
    return c.json({ error: 'Reader not found' }, 404);
  }

  return c.json(reader);
});

// Generate a new graded reader (async - returns immediately with status='generating').
// Two sources:
// - 'decks' (default): story from the learned vocabulary of the given decks; no / empty deck_ids =
//   everything the user has learned. Too few learned words is not an error: the consumer then writes
//   with the level's common words (services/story-words.ts).
// - 'due_cards': the client sends note_ids of today's due cards; the story is
//   written from the learner's full vocabulary and features the due words
//   best-effort (natural story > full coverage)
app.post('/api/readers/generate', async (c) => {
  const userId = c.get('user').id;
  const { source = 'decks', deck_ids, note_ids, topic, difficulty = 'beginner', folder_id, position } = await c.req.json<GenerateReaderRequest & { folder_id?: string | null; position?: unknown }>();
  if (position !== undefined && position !== null && !isReaderQueuePlacement(position)) {
    return c.json({ error: "position must be 'top' or 'bottom'" }, 400);
  }
  if (topic !== undefined && topic !== null && typeof topic !== 'string') {
    return c.json({ error: 'Say in words what the story should be about.' }, 400);
  }

  if (!c.env.ANTHROPIC_API_KEY && c.env.E2E_TEST_MODE !== 'true') {
    return c.json({ error: 'AI generation is not configured' }, 500);
  }
  let readerFolderId: string | null;
  try {
    readerFolderId = await resolveFolderId(c.env.DB, userId, 'reader', folder_id);
  } catch (err) {
    if (err instanceof FolderError) return c.json({ error: err.message }, err.status);
    throw err;
  }

  try {
    let vocabulary: VocabularyItem[];
    let sourceDeckIds: string[];
    let mode: StoryGenerationMessage['mode'];

    if (source === 'due_cards') {
      if (!note_ids || !Array.isArray(note_ids) || note_ids.length === 0) {
        return c.json({ error: 'note_ids is required for source "due_cards"' }, 400);
      }
      // Cap the target list so the prompt stays focused on a workable set
      const MAX_TARGET_WORDS = 80;
      vocabulary = await db.getVocabularyForNotes(c.env.DB, userId, note_ids.slice(0, 300));
      vocabulary = vocabulary.slice(0, MAX_TARGET_WORDS);
      sourceDeckIds = [];
      mode = 'due_cards';

      if (vocabulary.length < 3) {
        return c.json({
          error: 'Not enough due words to build a story from.',
          vocabulary_count: vocabulary.length,
          minimum_required: 3,
        }, 400);
      }
    } else {
      const picked = pickStoryDecks(deck_ids);
      if ('error' in picked) return c.json({ error: picked.error }, 400);
      vocabulary = await db.getLearnedVocabulary(c.env.DB, userId, picked.deckIds);
      sourceDeckIds = picked.deckIds ?? await db.getUserDeckIds(c.env.DB, userId);
      mode = undefined;
    }

    console.log('[Readers] Creating pending reader with', vocabulary.length, 'vocabulary items (source:', source, ')');

    // Create a pending reader immediately with status='generating'
    const pendingReader = await db.createPendingReader(c.env.DB, userId, {
      title_chinese: '生成中...',
      title_english: topic
        ? `Story about: ${topic}`
        : source === 'due_cards'
          ? "Story from today's due words..."
          : 'Generating story...',
      difficulty_level: difficulty as DifficultyLevel,
      topic: topic || null,
      source_deck_ids: sourceDeckIds,
      vocabulary_used: vocabulary,
    });

    console.log('[Readers] Pending reader created:', pendingReader.id);
    // Where it goes in the reader queue: on top (unplaced, newest first — the default) or at the bottom.
    const queuePriority = await placeNewReader(c.env.DB, userId, pendingReader.id, isReaderQueuePlacement(position) ? position : undefined);
    if (queuePriority !== null) (pendingReader as { queue_priority?: number | null }).queue_priority = queuePriority;
    if (readerFolderId) {
      await fileItem(c.env.DB, userId, 'reader', pendingReader.id, readerFolderId);
      (pendingReader as { folder_id?: string | null }).folder_id = readerFolderId;
    }

    // Queue story generation (runs in background with 15 min timeout).
    // Only the readerId is sent — the consumer loads vocabulary_used from the
    // reader record to stay under the 128 KB Queues message limit.
    await c.env.STORY_QUEUE.send({
      readerId: pendingReader.id,
      topic,
      difficulty: difficulty as DifficultyLevel,
      mode,
      // Due-cards stories also draw on recent tutor lesson notes for theme
      withLessonNotes: mode === 'due_cards',
    });

    console.log('[Readers] Story generation queued:', pendingReader.id);

    // Return immediately with the pending reader
    return c.json(pendingReader, 201);
  } catch (error) {
    console.error('Graded reader generation error:', error);
    return c.json({ error: 'Failed to generate graded reader' }, 500);
  }
});

// Retry a FAILED reader in place: same id (so the daily slot and the client's
// cached row stay valid), status back to 'generating', story re-queued with
// the same shape of request the original was made with.
app.post('/api/readers/:id/retry', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('id');

  const reader = await db.getGradedReader(c.env.DB, readerId, userId);
  if (!reader) return c.json({ error: 'Reader not found' }, 404);
  if (reader.status !== 'failed') {
    return c.json({ error: 'Only a failed reader can be retried' }, 409);
  }
  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI generation is not configured' }, 500);
  }

  const daily = await db.isDailyReader(c.env.DB, userId, readerId);
  // 'due_cards' mode treats vocabulary_used as target words merged with the
  // full learned vocabulary, so it is always safe for a daily reader; manual
  // readers built from due words are the ones with words but no source decks.
  const dueMode = retriesAsDueWords(reader, daily);

  await db.resetReaderForRetry(c.env.DB, readerId);
  await c.env.STORY_QUEUE.send({
    readerId,
    topic: reader.topic ?? undefined,
    difficulty: reader.difficulty_level,
    mode: dueMode ? 'due_cards' : undefined,
    withLessonNotes: dueMode,
    anchorLessonNotes: daily,
  });

  return c.json({ ...reader, status: 'generating', error_message: null }, 202);
});

// Delete a graded reader
app.delete('/api/readers/:id', async (c) => {
  const userId = c.get('user').id;
  // Pictures a shared copy (tutor → student) still uses stay in R2 (services/shared-readers.ts).
  const deleted = await deleteReaderWithImages(c.env, userId, c.req.param('id'));
  if (!deleted) return c.json({ error: 'Reader not found' }, 404);
  return c.json({ success: true });
});

// Generate image for a reader page on-demand
app.post('/api/readers/:readerId/pages/:pageId/generate-image', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('readerId');
  const pageId = c.req.param('pageId');

  if (!c.env.GEMINI_API_KEY) {
    return c.json({ error: 'Image generation is not configured' }, 500);
  }

  // Get the reader to verify ownership
  const reader = await db.getGradedReader(c.env.DB, readerId, userId);
  if (!reader) {
    return c.json({ error: 'Reader not found' }, 404);
  }

  // Find the page
  const page = reader.pages.find(p => p.id === pageId);
  if (!page) {
    return c.json({ error: 'Page not found' }, 404);
  }

  // If image already exists, return it
  if (page.image_url) {
    return c.json({ image_url: page.image_url });
  }

  // Check if image already exists in R2 (race condition protection)
  const possibleKey = `reader-images/${pageId}.png`;
  const existingImage = await c.env.AUDIO_BUCKET.head(possibleKey);
  if (existingImage) {
    // Update database and return
    await db.updateReaderPageImage(c.env.DB, pageId, possibleKey);
    return c.json({ image_url: possibleKey });
  }

  // Generate the image
  if (!page.image_prompt) {
    return c.json({ error: 'No image prompt for this page' }, 400);
  }

  try {
    // A new story's pictures are still being drawn in the background: take that one when it comes.
    const queued = c.env.IMAGE_QUEUE && c.env.E2E_TEST_MODE !== 'true' ? await waitForQueuedPicture(c.env.DB, reader, pageId) : null;
    if (queued) return c.json({ image_url: queued });
    console.log('[Image] On-demand generation for page:', pageId);
    const imageUrl = await generatePageImage(
      c.env.GEMINI_API_KEY,
      page.image_prompt,
      pageId,
      c.env.AUDIO_BUCKET
    );

    if (imageUrl) {
      await db.updateReaderPageImage(c.env.DB, pageId, imageUrl);
      console.log('[Image] On-demand image generated for page:', pageId);
      return c.json({ image_url: imageUrl });
    } else {
      return c.json({ error: 'Failed to generate image' }, 500);
    }
  } catch (err) {
    console.error('[Image] On-demand generation failed:', err);
    return c.json({ error: 'Image generation failed' }, 500);
  }
});

// ============ Reader Editor ============

app.post('/api/readers', async (c) => {
  const userId = c.get('user').id;
  const { title_chinese, title_english, difficulty_level, topic } = await c.req.json<{ title_chinese: string; title_english: string; difficulty_level: DifficultyLevel; topic?: string }>();
  const reader = await db.createBlankReader(c.env.DB, userId, { title_chinese, title_english, difficulty_level, topic: topic || null });
  return c.json(reader);
});

app.put('/api/readers/:id', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('id');
  const data = await c.req.json<{ title_chinese?: string; title_english?: string; difficulty_level?: DifficultyLevel; topic?: string | null }>();
  await db.updateGradedReader(c.env.DB, readerId, userId, data);
  const updated = await db.getGradedReader(c.env.DB, readerId, userId);
  return c.json(updated);
});

app.post('/api/readers/:id/pages', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('id');
  const pageData = await c.req.json<{ content_chinese: string; content_pinyin: string; content_english: string; image_prompt?: string | null }>();
  const pinyinFixes = await fixSpecPinyin(pageData, pinyinSources(c.env));
  const page = await db.addReaderPage(c.env.DB, readerId, userId, { ...pageData, image_prompt: pageData.image_prompt || null });
  if (c.env.ANTHROPIC_API_KEY) c.executionCtx.waitUntil(segmentReader(c.env.DB, c.env.ANTHROPIC_API_KEY, readerId, { pinyin: pinyinSources(c.env) }).catch(() => {}));
  return c.json({ ...page, pinyin_fixes: pinyinFixes });
});

app.put('/api/readers/:readerId/pages/:pageId', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('readerId');
  const pageId = c.req.param('pageId');
  const data = await c.req.json<{ content_chinese?: string; content_pinyin?: string; content_english?: string; image_prompt?: string | null }>();
  let pinyinFixes: PinyinFix[] = [];
  if (typeof data.content_pinyin === 'string' && data.content_pinyin.trim()) {
    // The pinyin is checked against the page's Chinese (the new one, else the stored one).
    const chinese = data.content_chinese ?? (await c.env.DB.prepare('SELECT content_chinese FROM reader_pages WHERE id = ? AND reader_id = ?').bind(pageId, readerId).first<{ content_chinese: string }>())?.content_chinese;
    if (chinese) {
      const pair = { content_chinese: chinese, content_pinyin: data.content_pinyin };
      pinyinFixes = await fixSpecPinyin(pair, pinyinSources(c.env));
      data.content_pinyin = pair.content_pinyin;
    }
  }
  await db.updateReaderPage(c.env.DB, pageId, readerId, userId, data);
  if (data.content_chinese !== undefined && c.env.ANTHROPIC_API_KEY) {
    c.executionCtx.waitUntil(segmentReader(c.env.DB, c.env.ANTHROPIC_API_KEY, readerId, { pinyin: pinyinSources(c.env) }).catch(() => {}));
  }
  return c.json({ success: true, content_pinyin: data.content_pinyin, pinyin_fixes: pinyinFixes });
});

app.delete('/api/readers/:readerId/pages/:pageId', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('readerId');
  const pageId = c.req.param('pageId');
  await db.deleteReaderPage(c.env.DB, pageId, readerId, userId);
  return c.json({ success: true });
});

app.post('/api/readers/:id/pages/reorder', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('id');
  const { pageIds } = await c.req.json<{ pageIds: string[] }>();
  await db.reorderReaderPages(c.env.DB, readerId, userId, pageIds);
  return c.json({ success: true });
});

app.post('/api/readers/:id/publish', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('id');
  const stmt = c.env.DB.prepare('UPDATE graded_readers SET is_published = 1 WHERE id = ? AND user_id = ?');
  await stmt.bind(readerId, userId).run();
  return c.json({ success: true });
});

app.post('/api/readers/:readerId/pages/:pageId/generate-text', async (c) => {
  const userId = c.get('user').id;
  const readerId = c.req.param('readerId');
  const pageId = c.req.param('pageId');
  const { field, context } = await c.req.json<{ field: 'chinese' | 'pinyin' | 'english' | 'image_prompt'; context?: string }>();

  const reader = await db.getGradedReader(c.env.DB, readerId, userId);
  if (!reader) return c.json({ error: 'Reader not found' }, 404);
  const page = reader.pages.find(p => p.id === pageId);
  if (!page) return c.json({ error: 'Page not found' }, 404);

  const anthropic = new Anthropic({ apiKey: c.env.ANTHROPIC_API_KEY });
  let systemPrompt = '';
  let userPrompt = '';

  if (field === 'chinese') {
    systemPrompt = `You are a Chinese language expert creating graded reader content at ${reader.difficulty_level} level. Write a short paragraph (2-4 sentences) of Chinese text for a story page. Only output the Chinese text, nothing else.`;
    userPrompt = context || `Story: "${reader.title_chinese}" (${reader.title_english}). Topic: ${reader.topic || 'general'}. Page ${page.page_number}. Write the next page in Chinese.`;
  } else if (field === 'pinyin') {
    systemPrompt = 'You are a Chinese language expert. Convert the given Chinese text to pinyin with tone marks. Only output the pinyin, nothing else.';
    userPrompt = page.content_chinese || 'No Chinese text provided yet.';
  } else if (field === 'english') {
    systemPrompt = 'You are a Chinese-English translator. Translate the given Chinese text into natural English. Only output the English translation, nothing else.';
    userPrompt = page.content_chinese || 'No Chinese text provided yet.';
  } else if (field === 'image_prompt') {
    systemPrompt = 'You create image generation prompts for children\'s storybook illustrations. Create a vivid, descriptive prompt. Output only the image prompt, nothing else.';
    userPrompt = `Chinese text: ${page.content_chinese || 'N/A'}\nEnglish: ${page.content_english || 'N/A'}\nStory: ${reader.title_english}`;
  }

  const response = await anthropic.messages.create({
    model: SONNET_MODEL, thinking: { type: 'disabled' },
    max_tokens: 500,
    system: systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
  });

  const text = response.content[0].type === 'text' ? response.content[0].text : '';
  return c.json({ text });
});

// ============ Notifications ============

// List notifications for the current user
app.get('/api/notifications', async (c) => {
  const userId = c.get('user').id;
  const notifications = await db.getNotifications(c.env.DB, userId);
  return c.json(notifications);
});

// Get unread notification count
app.get('/api/notifications/unread-count', async (c) => {
  const userId = c.get('user').id;
  const count = await db.getUnreadNotificationCount(c.env.DB, userId);
  return c.json({ count });
});

// Mark all notifications as read
app.patch('/api/notifications/read-all', async (c) => {
  const userId = c.get('user').id;
  const updated = await db.markAllNotificationsRead(c.env.DB, userId);
  return c.json({ updated });
});

// Mark notifications as read for a specific conversation
app.patch('/api/notifications/read-by-conversation/:conversationId', async (c) => {
  const userId = c.get('user').id;
  const conversationId = c.req.param('conversationId');
  const updated = await db.markNotificationsReadByConversation(c.env.DB, userId, conversationId);
  return c.json({ updated });
});

// Mark a single notification as read
app.patch('/api/notifications/:id/read', async (c) => {
  const userId = c.get('user').id;
  const notificationId = c.req.param('id');
  const success = await db.markNotificationRead(c.env.DB, notificationId, userId);
  if (!success) {
    return c.json({ error: 'Notification not found' }, 404);
  }
  return c.json({ success: true });
});

// ============ Relationships (Tutor-Student) ============

// List my relationships (tutors, students, pending)
app.get('/api/relationships', async (c) => {
  const user = c.get('user');
  // Process any pending invitations for this user's email before returning relationships.
  // This handles the case where an existing user was invited while already logged in.
  await processPendingInvitations(c.env.DB, user);
  const relationships = await getMyRelationships(c.env.DB, user.id);
  return c.json(relationships);
});

// Create a new relationship request (or pending invitation for non-users)
app.post('/api/relationships', async (c) => {
  const user = c.get('user');
  const userId = user.id;
  const { recipient_email, role } = await c.req.json<CreateRelationshipRequest>();

  if (!recipient_email || !role) {
    return c.json({ error: 'recipient_email and role are required' }, 400);
  }

  if (role !== 'tutor' && role !== 'student') {
    return c.json({ error: 'role must be "tutor" or "student"' }, 400);
  }

  // Sign-up is invite-only: an email invite to someone who has no account is
  // itself an invite, so only approved inviters may send one. Connecting with
  // an existing user stays open to everyone.
  const recipientExists = await c.env.DB
    .prepare("SELECT id FROM users WHERE email = ? AND app = 'zh'")
    .bind(recipient_email)
    .first<{ id: string }>();
  if (!recipientExists && !userMayInvite(user)) {
    return c.json({
      error: 'Only approved inviters can invite new people — ask Jerome to enable inviting for you.',
      code: 'invite_not_permitted',
    }, 403);
  }

  try {
    const result = await createRelationship(c.env.DB, userId, recipient_email, role);

    // If it's a pending invitation (non-user), send an email
    if (result.type === 'invitation') {
      // Send invitation email in background
      if (c.env.SENDGRID_API_KEY) {
        c.executionCtx.waitUntil(
          sendInvitationEmail(c.env.SENDGRID_API_KEY, {
            appUrl: webAppUrl(c.env),
            recipientEmail: recipient_email,
            inviterName: user.name,
            inviterEmail: user.email,
            inviterRole: role,
          }).catch(err => {
            console.error('[Relationships] Failed to send invitation email:', err);
          })
        );
      }
      return c.json(result, 201);
    }

    // Regular relationship — notify the recipient via email
    if (result.type === 'relationship' && result.data.status === 'pending') {
      if (c.env.SENDGRID_API_KEY) {
        const recipient = result.data.requester.id === userId
          ? result.data.recipient : result.data.requester;
        if (recipient.email) {
          c.executionCtx.waitUntil(
            sendConnectionRequestEmail(c.env.SENDGRID_API_KEY, {
              appUrl: webAppUrl(c.env),
              recipientEmail: recipient.email,
              recipientName: recipient.name,
              requesterName: user.name,
              requesterRole: role,
            }).catch(err => {
              console.error('[Relationships] Failed to send connection request email:', err);
            })
          );
        }
      }
    }

    return c.json(result, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create relationship';
    return c.json({ error: message }, 400);
  }
});

// Get a specific relationship
app.get('/api/relationships/:id', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('id');

  const relationship = await getRelationshipById(c.env.DB, relId);
  if (!relationship) {
    return c.json({ error: 'Relationship not found' }, 404);
  }

  // Verify user is part of this relationship
  if (relationship.requester_id !== userId && relationship.recipient_id !== userId) {
    return c.json({ error: 'Not authorized' }, 403);
  }

  return c.json(relationship);
});

// Accept a pending relationship request
app.post('/api/relationships/:id/accept', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('id');

  try {
    const relationship = await acceptRelationship(c.env.DB, relId, userId);
    return c.json(relationship);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to accept relationship';
    return c.json({ error: message }, 400);
  }
});

// Remove a relationship
app.delete('/api/relationships/:id', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('id');

  try {
    await removeRelationship(c.env.DB, relId, userId);
    return c.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to remove relationship';
    return c.json({ error: message }, 400);
  }
});

// Cancel a pending invitation (for non-users)
app.delete('/api/invitations/:id', async (c) => {
  const userId = c.get('user').id;
  const invitationId = c.req.param('id');

  try {
    await cancelPendingInvitation(c.env.DB, invitationId, userId);
    return c.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to cancel invitation';
    return c.json({ error: message }, 400);
  }
});

// Get student progress (tutor only) - legacy endpoint
app.get('/api/relationships/:id/student-progress', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('id');

  try {
    const progress = await getStudentProgress(c.env.DB, relId, userId, c.req.query('tz_offset') === undefined ? null : parseTzOffset(c.req.query('tz_offset')));
    return c.json(progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get student progress';
    return c.json({ error: message }, 400);
  }
});

// Get student daily activity summary (last 30 days)
app.get('/api/relationships/:id/student-progress/daily', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('id');

  try {
    const progress = await getStudentDailyProgress(c.env.DB, relId, userId, c.req.query('tz_offset') === undefined ? null : parseTzOffset(c.req.query('tz_offset')));
    return c.json(progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get student progress';
    return c.json({ error: message }, 400);
  }
});

// Get cards reviewed on a specific day
app.get('/api/relationships/:id/student-progress/day/:date', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('id');
  const date = c.req.param('date');

  try {
    const dayCards = await getStudentDayCards(c.env.DB, relId, userId, date, c.req.query('tz_offset') === undefined ? null : parseTzOffset(c.req.query('tz_offset')));
    return c.json(dayCards);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get day details';
    return c.json({ error: message }, 400);
  }
});

// Get review details for a specific card on a specific day
app.get('/api/relationships/:id/student-progress/day/:date/card/:cardId', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('id');
  const date = c.req.param('date');
  const cardId = c.req.param('cardId');

  try {
    const cardReviews = await getStudentCardReviews(c.env.DB, relId, userId, date, cardId, c.req.query('tz_offset') === undefined ? null : parseTzOffset(c.req.query('tz_offset')));
    return c.json(cardReviews);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get card reviews';
    return c.json({ error: message }, 400);
  }
});

// ============ Conversations ============

// List conversations for a relationship
app.get('/api/relationships/:relId/conversations', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('relId');

  try {
    const conversations = await getConversations(c.env.DB, relId, userId);
    // `?exclude_ai=1` (the MCP tools): without the practice chats already copied into the Claude threads.
    if (c.req.query('exclude_ai') === '1' || c.req.query('exclude_ai') === 'true') {
      const moved = await migratedPracticeChatIds(c.env.DB, userId, conversations.map((conv) => conv.id));
      return c.json(conversations.filter((conv) => !moved.has(conv.id)));
    }
    return c.json(conversations);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get conversations';
    return c.json({ error: message }, 400);
  }
});

// GET / POST /api/conversations/:id/messages live in routes/chat-live.ts (read markers, client_id, live delivery).

// Generate flashcard from conversation
app.post('/api/conversations/:id/generate-flashcard', async (c) => {
  const userId = c.get('user').id;
  const convId = c.req.param('id');
  const { message_ids } = await c.req.json<GenerateFlashcardRequest>();

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI is not configured' }, 500);
  }

  try {
    // Get chat context
    const chatContext = await getChatContext(c.env.DB, convId, userId, message_ids);
    if (!chatContext || chatContext.trim() === '') {
      return c.json({ error: 'No messages found to generate flashcard from' }, 400);
    }

    // Build prompt and call AI
    const prompt = buildFlashcardPrompt(chatContext);

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': c.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2024-10-22',
      },
      body: JSON.stringify({
        model: SONNET_MODEL, thinking: { type: 'disabled' },
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!response.ok) {
      throw new Error('Failed to generate flashcard');
    }

    const data = await response.json() as {
      content: Array<{ type: string; text?: string }>;
    };

    const textContent = data.content.find((c) => c.type === 'text');
    if (!textContent || !textContent.text) {
      throw new Error('No response from AI');
    }

    // Parse the JSON response
    const jsonStr = extractJSON(textContent.text);
    if (!jsonStr) {
      throw new Error('Invalid AI response format');
    }

    const flashcard = JSON.parse(jsonStr) as {
      hanzi: string;
      pinyin: string;
      english: string;
      fun_facts?: string;
    };

    return c.json({ flashcard });
  } catch (error) {
    console.error('Generate flashcard error:', error);
    const message = error instanceof Error ? error.message : 'Failed to generate flashcard';
    return c.json({ error: message }, 500);
  }
});

// Generate response options from conversation (help me respond / "I don't know" feature)
// Now includes conversation context in the generated cards
app.post('/api/conversations/:id/generate-response-options', async (c) => {
  const userId = c.get('user').id;
  const convId = c.req.param('id');

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI is not configured' }, 500);
  }

  try {
    const body = await c.req.json<{
      intendedMeaning?: string;
      guess?: string;
    }>().catch(() => ({} as { intendedMeaning?: string; guess?: string }));

    // Get chat context
    const chatContext = await getChatContext(c.env.DB, convId, userId);
    if (!chatContext || chatContext.trim() === '') {
      return c.json({ error: 'No messages found to generate response options from' }, 400);
    }

    const result = await generateIDontKnowOptions(
      c.env.ANTHROPIC_API_KEY,
      chatContext,
      body.intendedMeaning,
      body.guess,
    );

    return c.json({ explanation: result.explanation, options: result.options });
  } catch (error) {
    console.error('Generate response options error:', error);
    const message = error instanceof Error ? error.message : 'Failed to generate response options';
    return c.json({ error: message }, 500);
  }
});

// Generate TTS for conversation messages (on-demand, not stored)
app.post('/api/conversations/:id/tts', async (c) => {
  const userId = c.get('user').id;
  const convId = c.req.param('id');
  const { text, voice_id, voice_speed, message_id } = await c.req.json<ConversationTTSRequest & { message_id?: string }>();

  if (!text) {
    return c.json({ error: 'Text is required' }, 400);
  }

  try {
    // Verify access to conversation
    const conv = await getConversationById(c.env.DB, convId, userId);
    if (!conv) {
      return c.json({ error: 'Conversation not found' }, 404);
    }

    // The voice follows the sender's voice_gender and the caller's conversation
    // voices (shared/chats/voice.ts). conversations.voice_id is only the persona
    // voice of a role-play chat: its column DEFAULT ('female-yujie') used to read
    // every human chat in a role-play voice, so older clients' voice_id is ignored
    // outside role-play chats.
    const isAi = !!conv.is_ai_conversation;
    let fromAi = isAi && !message_id;
    let senderGender: string | null = null;
    if (message_id) {
      const sender = await c.env.DB
        .prepare('SELECT m.sender_id, u.voice_gender FROM messages m LEFT JOIN users u ON u.id = m.sender_id WHERE m.id = ? AND m.conversation_id = ?')
        .bind(message_id, convId)
        .first<{ sender_id: string; voice_gender: string | null }>();
      fromAi = isAi && sender?.sender_id === CLAUDE_AI_USER_ID;
      senderGender = sender?.voice_gender ?? null;
    }
    const enabled = (await getConversationVoiceSettings(c.env.DB, userId).catch(() => null))?.enabled ?? null;
    const personaVoice = isAi ? (voice_id || conv.voice_id) : null;
    const voiceId = chatReadAloudVoice({ senderGender: parseVoiceGender(senderGender), enabled, fromAi, personaVoice });
    const speed = chatReadAloudSpeed({ fromAi, personaSpeed: voice_speed ?? conv.voice_speed });
    // Live playback (the Lab plays it once, never caches it): Google may stand in
    // while MiniMax can't speak (docs/AUDIO.md "Google fallback").
    const ttsResult = await cachedConversationTTS(c.env, text, { voiceId, speed, allowGoogleFallback: true });

    if (!ttsResult) {
      return c.json({ error: 'Failed to generate audio' }, 500);
    }

    const response: ConversationTTSResponse & { voice_id: string } = {
      audio_base64: ttsResult.audioBase64,
      content_type: ttsResult.contentType,
      provider: ttsResult.provider,
      voice_id: ttsResult.voiceId,
    };

    return c.json(response);
  } catch (error) {
    console.error('TTS error:', error);
    const message = error instanceof Error ? error.message : 'Failed to generate TTS';
    return c.json({ error: message }, 500);
  }
});

// Check user's message for correctness
app.post('/api/messages/:id/check', async (c) => {
  const userId = c.get('user').id;
  const msgId = c.req.param('id');

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI is not configured' }, 500);
  }

  try {
    // Get the message
    const message = await c.env.DB
      .prepare('SELECT * FROM messages WHERE id = ?')
      .bind(msgId)
      .first<{ id: string; conversation_id: string; sender_id: string; content: string }>();

    if (!message) {
      return c.json({ error: 'Message not found' }, 404);
    }

    // Verify user owns this message
    if (message.sender_id !== userId) {
      return c.json({ error: 'Can only check your own messages' }, 403);
    }

    // Get conversation context
    const chatContext = await getChatContext(c.env.DB, message.conversation_id, userId);

    // Check the message
    const result = await checkUserMessage(
      c.env.ANTHROPIC_API_KEY,
      message.content,
      chatContext
    );

    // Update message with check status
    await c.env.DB
      .prepare('UPDATE messages SET check_status = ?, check_feedback = ? WHERE id = ?')
      .bind(result.status, result.feedback, msgId)
      .run();
    await touchMessage(c.env.DB, msgId);

    return c.json(result);
  } catch (error) {
    console.error('Check message error:', error);
    const message = error instanceof Error ? error.message : 'Failed to check message';
    return c.json({ error: message }, 500);
  }
});

// Discuss a message with Claude (with flashcard creation tool)
app.post('/api/messages/:id/discuss', async (c) => {
  const userId = c.get('user').id;
  const msgId = c.req.param('id');
  const { question, conversationHistory } = await c.req.json<{
    question: string;
    conversationHistory?: { role: 'user' | 'assistant'; content: string }[];
  }>();

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI is not configured' }, 500);
  }

  if (!question || !question.trim()) {
    return c.json({ error: 'Question is required' }, 400);
  }

  try {
    // A `chat_message` turn of the Claude agent harness: the context checks the caller may see the
    // message (404 / 403) and loads the chat around it (services/claude-agent/contexts/chat_message.ts).
    const result = await runClaudeTurn(
      c.env,
      { kind: 'chat_message', message_id: msgId },
      { userId, turns: discussTurns(question.trim(), conversationHistory) },
    );

    return c.json({ response: result.answer, flashcards: proposedFlashcards(result.toolActions) });
  } catch (error) {
    if (error instanceof ClaudeContextError) return c.json({ error: error.message }, error.status);
    console.error('Discuss message error:', error);
    const errMsg = error instanceof Error ? error.message : 'Failed to discuss message';
    return c.json({ error: errMsg }, 500);
  }
});

// POST /api/messages/:id/reactions lives in routes/chat-messages.ts (bumps updated_at, live message_updated).

// Get persistent discussion for a message
app.get('/api/messages/:id/discussion', async (c) => {
  const userId = c.get('user').id;
  const msgId = c.req.param('id');

  try {
    const discussion = await getMessageDiscussion(c.env.DB, msgId, userId);
    return c.json(discussion);
  } catch (error) {
    console.error('Get discussion error:', error);
    const errMsg = error instanceof Error ? error.message : 'Failed to get discussion';
    return c.json({ error: errMsg }, 500);
  }
});

// Save persistent discussion for a message
app.put('/api/messages/:id/discussion', async (c) => {
  const userId = c.get('user').id;
  const msgId = c.req.param('id');
  const { messages } = await c.req.json<{ messages: Array<{ role: string; content: string }> }>();

  try {
    // Only a message of a chat the caller is in (a discussion's thread label quotes the message).
    try {
      await loadMessageForMember(c.env.DB, msgId, userId);
    } catch (err) {
      if (err instanceof ChatMessageError) return c.json({ error: err.message }, err.status as 403 | 404);
      throw err;
    }
    await saveMessageDiscussion(c.env.DB, msgId, userId, messages);
    await touchMessage(c.env.DB, msgId); // devices that keep the chat learn it from `?since=`
    // The same discussion in its Claude thread (docs/CHAT.md "Claude threads"; claude-agent/backfill.ts).
    c.executionCtx.waitUntil(
      syncDiscussionThread(c.env.DB, userId, msgId)
        // Claude memory: the discussion's summary once it is in its thread.
        .then((threadId) => (threadId ? rememberThread(c.env, threadId) : undefined))
        .catch((err) => console.error('[discuss] thread sync failed', msgId, err instanceof Error ? err.message : err)),
    );
    return c.json({ success: true });
  } catch (error) {
    console.error('Save discussion error:', error);
    const errMsg = error instanceof Error ? error.message : 'Failed to save discussion';
    return c.json({ error: errMsg }, 500);
  }
});

// Translate a message and generate a flashcard from it
app.post('/api/messages/:id/translate-flashcard', async (c) => {
  const userId = c.get('user').id;
  const msgId = c.req.param('id');

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI is not configured' }, 500);
  }

  try {
    // Get the message
    const message = await c.env.DB
      .prepare('SELECT * FROM messages WHERE id = ?')
      .bind(msgId)
      .first<{ id: string; conversation_id: string; sender_id: string; content: string }>();

    if (!message) {
      return c.json({ error: 'Message not found' }, 404);
    }

    // Verify user has access to this conversation
    const conv = await c.env.DB
      .prepare('SELECT * FROM conversations WHERE id = ?')
      .bind(message.conversation_id)
      .first<{ id: string; relationship_id: string }>();

    if (!conv) {
      return c.json({ error: 'Conversation not found' }, 404);
    }

    const rel = await c.env.DB
      .prepare('SELECT * FROM tutor_relationships WHERE id = ? AND status = ? AND (requester_id = ? OR recipient_id = ?)')
      .bind(conv.relationship_id, 'active', userId, userId)
      .first();

    if (!rel) {
      return c.json({ error: 'Access denied' }, 403);
    }

    const prompt = `You are a Mandarin Chinese language expert. A student received this message in a conversation:

"${message.content}"

Please:
1. Translate the message to English
2. Identify the key vocabulary word or phrase from this message that would be most valuable to learn as a flashcard

IMPORTANT: Use tone marks for pinyin (nǐ hǎo) NOT tone numbers (ni3 hao3).

Respond with ONLY a JSON object in this exact format:
{
  "translation": "The full English translation of the message",
  "flashcard": {
    "hanzi": "汉字",
    "pinyin": "hànzì",
    "english": "Chinese characters",
    "fun_facts": "Substantive learning note: grammar patterns, cultural context, common mistakes, or disambiguation from similar words",
    "context": "The original sentence this appeared in"
  }
}`;

    const client = new Anthropic({ apiKey: c.env.ANTHROPIC_API_KEY });
    const aiResponse = await client.messages.create({
      model: SONNET_MODEL, thinking: { type: 'disabled' },
      max_tokens: 500,
      messages: [{ role: 'user', content: prompt }],
    });

    const textContent = aiResponse.content.find((c) => c.type === 'text');
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No response from AI');
    }

    const jsonStr = extractJSON(textContent.text);
    if (!jsonStr) {
      throw new Error('Invalid AI response format');
    }

    const result = JSON.parse(jsonStr) as {
      translation: string;
      flashcard: {
        hanzi: string;
        pinyin: string;
        english: string;
        fun_facts?: string;
        context?: string;
      };
    };

    return c.json(result);
  } catch (error) {
    console.error('Translate flashcard error:', error);
    const errMsg = error instanceof Error ? error.message : 'Failed to translate message';
    return c.json({ error: errMsg }, 500);
  }
});

// POST /api/messages/:id/translate and /translate-segmented: routes/message-translate.ts

// Helper: extract JSON object from AI text response using brace-depth tracking
// Handles cases where AI wraps JSON in markdown code fences or adds extra text
function extractJSON(text: string): string | null {
  // Strip markdown code fences if present
  const stripped = text.replace(/```(?:json)?\s*/g, '').replace(/```/g, '');
  const start = stripped.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < stripped.length; i++) {
    const ch = stripped[i];
    if (escape) { escape = false; continue; }
    if (ch === '\\' && inString) { escape = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return stripped.slice(start, i + 1); }
  }
  return null;
}

// Convert arbitrary text into a flashcard (for Ask Claude messages)
app.post('/api/text-to-flashcard', async (c) => {
  const userId = c.get('user').id;
  const { text } = await c.req.json<{ text: string }>();

  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI is not configured' }, 500);
  }

  if (!text || text.trim() === '') {
    return c.json({ error: 'Text is required' }, 400);
  }

  try {
    const prompt = `You are a Mandarin Chinese language expert. A student typed this message while studying Chinese:

"${text}"

Create a flashcard for the FULL sentence/message — not just a single keyword. The goal is that after learning this card, the student could reproduce the entire message in Chinese.

- If the text is already in Chinese, use the full text as the hanzi.
- If the text is in English, translate the full message into natural Chinese.
- If the text is a question about Chinese (e.g. "please explain 相信"), create a flashcard for the full sentence that uses the word in context (e.g. "请解释一下相信是什么意思").

IMPORTANT: Use tone marks for pinyin (nǐ hǎo) NOT tone numbers (ni3 hao3).

Respond with ONLY a JSON object in this exact format:
{
  "hanzi": "The full Chinese sentence",
  "pinyin": "full pīnyīn with tone marks",
  "english": "Full English translation",
  "fun_facts": "Substantive learning note about a key word or grammar point: explain usage, cultural context, common mistakes, or disambiguation"
}`;

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': c.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: SONNET_MODEL, thinking: { type: 'disabled' },
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!response.ok) {
      throw new Error(`Anthropic API error: ${response.statusText}`);
    }

    const data = await response.json<any>();
    const aiText = data.content[0].text;
    const jsonStr = extractJSON(aiText);
    if (!jsonStr) {
      throw new Error('Failed to parse AI response');
    }

    const result = JSON.parse(jsonStr);
    return c.json(result);
  } catch (error) {
    console.error('Text to flashcard error:', error);
    const errMsg = error instanceof Error ? error.message : 'Failed to create flashcard';
    return c.json({ error: errMsg }, 500);
  }
});

// Upload recording for a message
app.post('/api/messages/:id/recording', async (c) => {
  const userId = c.get('user').id;
  const msgId = c.req.param('id');

  try {
    // Get the message
    const message = await c.env.DB
      .prepare('SELECT * FROM messages WHERE id = ? AND sender_id = ?')
      .bind(msgId, userId)
      .first<{ id: string; conversation_id: string }>();

    if (!message) {
      return c.json({ error: 'Message not found or not owned by user' }, 404);
    }

    // Get the audio data from request body
    const body = await c.req.arrayBuffer();
    if (!body || body.byteLength === 0) {
      return c.json({ error: 'No audio data provided' }, 400);
    }

    // Store the recording
    const key = `recordings/messages/${msgId}.webm`;
    await storeAudio(c.env.AUDIO_BUCKET, key, body, 'audio/webm');

    // Update message with recording URL
    await c.env.DB
      .prepare('UPDATE messages SET recording_url = ? WHERE id = ?')
      .bind(key, msgId)
      .run();
    await touchMessage(c.env.DB, msgId);

    return c.json({ recording_url: key });
  } catch (error) {
    console.error('Upload recording error:', error);
    const message = error instanceof Error ? error.message : 'Failed to upload recording';
    return c.json({ error: message }, 500);
  }
});

app.patch('/api/conversations/:id/voice-settings', async (c) => {
  const userId = c.get('user').id;
  const convId = c.req.param('id');
  const { voice_id, voice_speed } = await c.req.json<{ voice_id?: string; voice_speed?: number }>();

  try {
    // Verify access to conversation
    const conv = await getConversationById(c.env.DB, convId, userId);
    if (!conv) {
      return c.json({ error: 'Conversation not found' }, 404);
    }

    // Update voice settings
    const updates: string[] = [];
    const params: (string | number)[] = [];

    if (voice_id !== undefined) {
      updates.push('voice_id = ?');
      params.push(voice_id);
    }
    if (voice_speed !== undefined) {
      updates.push('voice_speed = ?');
      params.push(voice_speed);
    }

    if (updates.length === 0) {
      return c.json({ error: 'No updates provided' }, 400);
    }

    params.push(convId);
    await c.env.DB
      .prepare(`UPDATE conversations SET ${updates.join(', ')} WHERE id = ?`)
      .bind(...params)
      .run();

    const updated = await getConversationById(c.env.DB, convId, userId);
    return c.json(updated);
  } catch (error) {
    console.error('Update voice settings error:', error);
    const message = error instanceof Error ? error.message : 'Failed to update voice settings';
    return c.json({ error: message }, 500);
  }
});

// ============ Deck Sharing ============

// Share a deck with a student
app.post('/api/relationships/:relId/share-deck', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('relId');
  const { deck_id, priority } = await c.req.json<ShareDeckRequest>();

  if (!deck_id) {
    return c.json({ error: 'deck_id is required' }, 400);
  }
  if (priority !== undefined && priority !== 'core' && priority !== 'non_urgent') {
    return c.json({ error: "priority must be 'core' or 'non_urgent'" }, 400);
  }

  try {
    const shared = await shareDeck(c.env.DB, relId, userId, deck_id, priority ?? 'core');
    return c.json(shared, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to share deck';
    return c.json({ error: message }, 400);
  }
});

// Get shared decks for a relationship
app.get('/api/relationships/:relId/shared-decks', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('relId');

  try {
    const sharedDecks = await getSharedDecks(c.env.DB, relId, userId);
    return c.json(sharedDecks);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get shared decks';
    return c.json({ error: message }, 400);
  }
});

// Get progress for a specific shared deck (tutor view)
app.get('/api/relationships/:relId/shared-decks/:sharedDeckId/progress', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('relId');
  const sharedDeckId = c.req.param('sharedDeckId');

  try {
    const progress = await getSharedDeckProgress(c.env.DB, relId, sharedDeckId, userId);
    return c.json(progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get shared deck progress';
    return c.json({ error: message }, 400);
  }
});

// ============ Student Deck Sharing (student shares deck with tutor) ============

// Student shares their deck with tutor (grants view access, no copy)
app.post('/api/relationships/:relId/student-share-deck', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('relId');
  const { deck_id } = await c.req.json<StudentShareDeckRequest>();

  if (!deck_id) {
    return c.json({ error: 'deck_id is required' }, 400);
  }

  try {
    const shared = await studentShareDeck(c.env.DB, relId, userId, deck_id);
    return c.json(shared, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to share deck';
    return c.json({ error: message }, 400);
  }
});

// Get student-shared decks for a relationship
app.get('/api/relationships/:relId/student-shared-decks', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('relId');

  try {
    const sharedDecks = await getStudentSharedDecks(c.env.DB, relId, userId);
    return c.json(sharedDecks);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get student shared decks';
    return c.json({ error: message }, 400);
  }
});

// Unshare a student deck
app.delete('/api/relationships/:relId/student-shared-decks/:deckId', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('relId');
  const deckId = c.req.param('deckId');

  try {
    await unshareStudentDeck(c.env.DB, relId, userId, deckId);
    return c.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to unshare deck';
    return c.json({ error: message }, 400);
  }
});

// Get progress for a student-shared deck (tutor view)
app.get('/api/relationships/:relId/student-shared-decks/:studentSharedDeckId/progress', async (c) => {
  const userId = c.get('user').id;
  const relId = c.req.param('relId');
  const studentSharedDeckId = c.req.param('studentSharedDeckId');

  try {
    const progress = await getStudentSharedDeckProgress(c.env.DB, relId, studentSharedDeckId, userId);
    return c.json(progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get student shared deck progress';
    return c.json({ error: message }, 400);
  }
});

// Get which tutors a deck has been shared with (for DeckDetailPage)
app.get('/api/decks/:deckId/tutor-shares', async (c) => {
  const userId = c.get('user').id;
  const deckId = c.req.param('deckId');

  try {
    const shares = await getDeckTutorShares(c.env.DB, deckId, userId);
    return c.json(shares);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get deck tutor shares';
    return c.json({ error: message }, 400);
  }
});

// ============ My Progress (Self-view) ============

/**
 * The progress days' shift for the signed-in learner (shared/progress/daily.ts): their study
 * day — their time zone (else the client's `tz_offset`), turning over at "New day starts at".
 */
async function myProgressShift(c: { env: Env; get: (k: 'user') => { id: string }; req: { query: (k: string) => string | undefined } }): Promise<number> {
  const raw = c.req.query('tz_offset');
  const user = await getStudyDayUser(c.env.DB, c.get('user').id);
  return userProgressShiftMinutes(user, Date.now(), raw === undefined ? null : parseTzOffset(raw));
}

// Get my daily activity summary (last 30 days)
app.get('/api/progress/daily', async (c) => {
  const userId = c.get('user').id;

  try {
    const progress = await getMyDailyProgress(c.env.DB, userId, await myProgressShift(c));
    return c.json(progress);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get progress';
    return c.json({ error: message }, 400);
  }
});

// Get cards I reviewed on a specific day
app.get('/api/progress/day/:date', async (c) => {
  const userId = c.get('user').id;
  const date = c.req.param('date');

  try {
    const dayCards = await getMyDayCards(c.env.DB, userId, date, await myProgressShift(c));
    return c.json(dayCards);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get day details';
    return c.json({ error: message }, 400);
  }
});

// Get review details for a specific card on a specific day
app.get('/api/progress/day/:date/card/:cardId', async (c) => {
  const userId = c.get('user').id;
  const date = c.req.param('date');
  const cardId = c.req.param('cardId');

  try {
    const cardReviews = await getMyCardReviews(c.env.DB, userId, date, cardId, await myProgressShift(c));
    return c.json(cardReviews);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to get card reviews';
    return c.json({ error: message }, 400);
  }
});

// ============ Statistics ============

app.get('/api/stats/overview', async (c) => {
  const userId = c.get('user').id;
  const stats = await db.getOverviewStats(c.env.DB, userId);
  return c.json(stats);
});

app.get('/api/stats/deck/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const stats = await db.getDeckStats(c.env.DB, id, userId, { due: c.req.query('due') !== '0' });
  if (!stats) {
    return c.json({ error: 'Deck not found' }, 404);
  }
  return c.json(stats);
});

// ============ Data Export ============

app.get('/api/export', async (c) => {
  const user = c.get('user');
  const userId = user.id;

  try {
    // Query all user data in parallel
    const [decksResult, notesResult, cardsResult, reviewEventsResult] = await Promise.all([
      c.env.DB.prepare(
        'SELECT id, name, description, new_cards_per_day, secondary_cards_per_day, created_at, updated_at FROM decks WHERE user_id = ? ORDER BY created_at'
      ).bind(userId).all(),
      c.env.DB.prepare(
        `SELECT n.id, n.deck_id, n.hanzi, n.pinyin, n.english, n.fun_facts, n.audio_url, n.created_at, n.updated_at
         FROM notes n
         JOIN decks d ON n.deck_id = d.id
         WHERE d.user_id = ?
         ORDER BY n.created_at`
      ).bind(userId).all(),
      c.env.DB.prepare(
        `SELECT c.id, c.note_id, c.card_type, c.queue, c.stability, c.difficulty, c.lapses,
                c.ease_factor, c.interval, c.repetitions, c.next_review_at, c.created_at, c.updated_at
         FROM cards c
         JOIN notes n ON c.note_id = n.id
         JOIN decks d ON n.deck_id = d.id
         WHERE d.user_id = ?
         ORDER BY c.created_at`
      ).bind(userId).all(),
      c.env.DB.prepare(
        `SELECT re.id, re.card_id, re.rating, re.time_spent_ms, re.user_answer,
                re.recording_url, re.reviewed_at, re.created_at
         FROM review_events re
         WHERE re.user_id = ?
         ORDER BY re.reviewed_at`
      ).bind(userId).all(),
    ]);

    const exportData = {
      version: '1.0',
      exported_at: new Date().toISOString(),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
      },
      decks: decksResult.results,
      notes: notesResult.results,
      cards: cardsResult.results,
      review_events: reviewEventsResult.results,
    };

    const today = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(exportData, null, 2), {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="chinese-learning-backup-${today}.json"`,
      },
    });
  } catch (error) {
    console.error('Export failed:', error);
    return c.json({ error: 'Failed to export data' }, 500);
  }
});

// ============ Review Events (Event-Sourced Sync) ============

// Backfill endpoint - migrate card_reviews to review_events
app.post('/api/admin/backfill-events', async (c) => {
  const userId = c.get('user').id;

  // Only allow admin users
  const user = await c.env.DB.prepare('SELECT is_admin FROM users WHERE id = ?')
    .bind(userId)
    .first<{ is_admin: number }>();

  if (!user?.is_admin) {
    return c.json({ error: 'Admin access required' }, 403);
  }

  let eventsCreated = 0;
  let checkpointsCreated = 0;
  const errors: string[] = [];

  try {
    // Step 1: Get all card_reviews that don't have corresponding review_events
    const reviews = await c.env.DB.prepare(`
      SELECT cr.*, c.note_id, n.deck_id, ss.user_id
      FROM card_reviews cr
      JOIN cards c ON cr.card_id = c.id
      JOIN notes n ON c.note_id = n.id
      JOIN study_sessions ss ON cr.session_id = ss.id
      WHERE NOT EXISTS (
        SELECT 1 FROM review_events re
        WHERE re.card_id = cr.card_id
        AND re.reviewed_at = cr.reviewed_at
        AND re.rating = cr.rating
      )
      ORDER BY cr.reviewed_at ASC
    `).all();

    // Step 2: Insert review events
    for (const review of reviews.results as Array<{
      id: string;
      card_id: string;
      rating: number;
      time_spent_ms: number | null;
      user_answer: string | null;
      recording_url: string | null;
      reviewed_at: string;
      user_id: string;
    }>) {
      try {
        const eventId = `backfill-${review.id}`;
        await c.env.DB.prepare(`
          INSERT OR IGNORE INTO review_events (
            id, card_id, user_id, rating, time_spent_ms, user_answer,
            recording_url, reviewed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          eventId,
          review.card_id,
          review.user_id,
          review.rating,
          review.time_spent_ms,
          review.user_answer,
          review.recording_url,
          review.reviewed_at
        ).run();
        eventsCreated++;
      } catch (err) {
        errors.push(`Failed to create event for review ${review.id}: ${err}`);
      }
    }

    // Step 3: Create checkpoints from current card state
    const cards = await c.env.DB.prepare(`
      SELECT c.*, n.deck_id, d.user_id
      FROM cards c
      JOIN notes n ON c.note_id = n.id
      JOIN decks d ON n.deck_id = d.id
      WHERE c.queue > 0 OR c.repetitions > 0
    `).all();

    for (const card of cards.results as Array<{
      id: string;
      queue: number;
      learning_step: number;
      ease_factor: number;
      interval: number;
      repetitions: number;
      next_review_at: string | null;
      due_timestamp: number | null;
    }>) {
      try {
        // Count events for this card
        const eventCount = await c.env.DB.prepare(`
          SELECT COUNT(*) as count FROM review_events WHERE card_id = ?
        `).bind(card.id).first<{ count: number }>();

        if (eventCount && eventCount.count > 0) {
          // Get the latest event timestamp
          const latestEvent = await c.env.DB.prepare(`
            SELECT reviewed_at FROM review_events
            WHERE card_id = ?
            ORDER BY reviewed_at DESC
            LIMIT 1
          `).bind(card.id).first<{ reviewed_at: string }>();

          await c.env.DB.prepare(`
            INSERT OR REPLACE INTO card_checkpoints (
              card_id, checkpoint_at, event_count, queue, learning_step,
              ease_factor, interval, repetitions, next_review_at, due_timestamp
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(
            card.id,
            latestEvent?.reviewed_at || new Date().toISOString(),
            eventCount.count,
            card.queue,
            card.learning_step,
            card.ease_factor,
            card.interval,
            card.repetitions,
            card.next_review_at,
            card.due_timestamp
          ).run();
          checkpointsCreated++;
        }
      } catch (err) {
        errors.push(`Failed to create checkpoint for card ${card.id}: ${err}`);
      }
    }

    return c.json({
      success: true,
      events_created: eventsCreated,
      checkpoints_created: checkpointsCreated,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (err) {
    return c.json({
      success: false,
      error: String(err),
      events_created: eventsCreated,
      checkpoints_created: checkpointsCreated,
    }, 500);
  }
});

// Review events: POST / GET /api/reviews, DELETE /api/reviews/:id, GET /api/cards/:id/events,
// POST /api/cards/recompute-states — routes/review-events.ts (mounted with the other /api routes).

// ============ Sync (for offline PWA) ============

app.get('/api/sync/changes', async (c) => {
  const userId = c.get('user').id;
  const sinceParam = c.req.query('since');

  console.log('[API sync/changes] userId:', userId, 'sinceParam:', sinceParam);

  if (!sinceParam) {
    return c.json({ error: 'since parameter is required' }, 400);
  }

  const since = parseInt(sinceParam, 10);
  if (isNaN(since)) {
    return c.json({ error: 'since must be a valid timestamp' }, 400);
  }

  // The daily check that the server's cached card state still equals the replay of the events
  // (services/card-state.ts) — in the background, at most once a day per account.
  try {
    c.executionCtx.waitUntil(checkCardStatesIfDue(c.env.DB, userId));
  } catch {
    // no execution context (tests)
  }

  // Convert to SQLite datetime format (YYYY-MM-DD HH:MM:SS) to match datetime('now') values
  const sinceDate = new Date(since).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
  console.log('[API sync/changes] sinceDate:', sinceDate);

  // The client's next `since`. Taken BEFORE the queries, so a write that lands while
  // they run is newer than it and comes down next time; and every comparison below is
  // `>=` because the rows carry whole seconds while `since` has milliseconds — with `>`
  // a note deleted (or edited) in the same second as the previous sync was never sent.
  // Re-sending a change is harmless (upserts, idempotent tombstones).
  const serverTime = new Date().toISOString();

  // Every deck the account has right now, taken BEFORE the change queries so a
  // deck created while this request runs is never missing from a list that is
  // newer than it. Clients drop local decks that are not in it: decks deleted
  // before tombstones existed (migration 0068), or by any path that wrote none,
  // otherwise stay on a device for good — an incremental sync only ever adds.
  const liveDeckIdsAt = new Date().toISOString();
  const liveDecks = await c.env.DB.prepare('SELECT id FROM decks WHERE user_id = ?').bind(userId).all<{ id: string }>();
  const live_deck_ids = (liveDecks.results || []).map(d => d.id);

  // Get updated decks
  const decksResult = await c.env.DB.prepare(`
    SELECT * FROM decks
    WHERE user_id = ? AND updated_at >= ?
  `).bind(userId, sinceDate).all();
  console.log('[API sync/changes] decks found:', decksResult.results?.length || 0);
  for (const deck of (decksResult.results || []) as any[]) {
    console.log('[API sync/changes] deck:', deck.id, deck.name, 'updated_at:', deck.updated_at);
  }

  // Get updated notes (across all user's decks)
  const notesResult = await db.getNotesChangedSince(c.env.DB, userId, sinceDate);
  console.log('[API sync/changes] notes found:', notesResult.results?.length || 0);
  for (const note of (notesResult.results || []) as any[]) {
    console.log('[API sync/changes] note:', note.id, note.hanzi, 'deck_id:', note.deck_id, 'updated_at:', note.updated_at);
  }

  // Get updated cards (across all user's notes)
  // IMPORTANT: Only select identity/structure fields, NOT scheduling fields!
  // Card scheduling state is computed from review events, not synced from server.
  // This prevents stale server state from overwriting correct local state.
  const cardsResult = await c.env.DB.prepare(`
    SELECT c.id, c.note_id, c.card_type, c.created_at, c.updated_at FROM cards c
    JOIN notes n ON c.note_id = n.id
    JOIN decks d ON n.deck_id = d.id
    WHERE d.user_id = ? AND c.updated_at >= ?
  `).bind(userId, sinceDate).all();
  console.log('[API sync/changes] cards found:', cardsResult.results?.length || 0);
  for (const card of (cardsResult.results || []) as any[]) {
    console.log('[API sync/changes] card:', card.id, 'note_id:', card.note_id, 'queue:', card.queue, 'updated_at:', card.updated_at);
  }

  // Deletions come from the deleted_items tombstones (migration 0068). Cards
  // are not tombstoned: the client drops a deleted note's / deck's cards itself.
  const tombstones = await db.getDeletedItemsSince(c.env.DB, userId, sinceDate);
  const deleted = {
    deck_ids: tombstones.deck_ids,
    note_ids: tombstones.note_ids,
    card_ids: [] as string[],
  };

  // AI word tags: the user's untagged notes fill themselves in the background, ≤ 200 an
  // hour (services/word-tags-ai.ts); the tags come down by word_tags_at on a later sync.
  // Chinese words only: a Spanish-app account's notes are never tagged (docs/SPANISH_APP.md "Skipped jobs").
  try {
    const ctx = c.executionCtx;
    if (appOf(c.get('user')) === 'zh') ctx.waitUntil(maybeBackfillWordTags(c.env, userId, ctx).catch((err) => console.error('[word-tags] backfill failed', err)));
  } catch {
    /* no execution context (tests): nothing to do in the background */
  }

  console.log('[API sync/changes] Returning:', {
    decks: decksResult.results?.length || 0,
    notes: notesResult.results?.length || 0,
    cards: cardsResult.results?.length || 0,
    deleted_decks: deleted.deck_ids.length,
    deleted_notes: deleted.note_ids.length,
  });

  return c.json({
    decks: decksResult.results || [],
    notes: notesResult.results || [],
    cards: cardsResult.results || [],
    deleted,
    live_deck_ids,
    live_deck_ids_at: liveDeckIdsAt,
    server_time: serverTime,
    // The daily new-card budget, so a tutor's change reaches the device on the next sync.
    study_budget: await db.getStudyBudgetInfo(c.env.DB, userId).catch(() => null),
    // "Order new cards by": which new words come first (shared/decks/new-card-order.ts).
    new_card_order: await getNewCardOrderInfo(c.env.DB, userId).catch(() => null),
    // Every folder (decks / lessons / readers) — a short list, sent whole so the
    // device simply replaces its copy (deletions included). Decks carry folder_id.
    folders: await listFolders(c.env.DB, userId).catch(() => null),
    // "⚡ Study it today": every active bump (a short list, sent whole like folders;
    // the device keeps its own not-yet-uploaded ones on top). shared/decks/bumps.ts.
    bumps: await listActiveBumps(c.env.DB, userId).catch(() => null),
    // "Up next": the ordered list of chosen notes introduced first within the budget (sent whole,
    // in order; the device keeps its own not-yet-uploaded changes on top). shared/decks/up-next.ts.
    up_next: await listUpNext(c.env.DB, userId).catch(() => null),
    // Suspend & snooze: every active hold (a short list, sent whole; the device keeps its own
    // not-yet-uploaded ones on top and decides with its local date which are still on). shared/decks/holds.ts.
    card_holds: await listActiveHolds(c.env.DB, userId).catch(() => null),
    // "Don't show a word's other card types on the same day" (off by default).
    bury_siblings: await getBurySiblings(c.env.DB, userId).catch(() => null),
    // "Skip handwriting exercises" (off by default; shared/lesson/handwriting.ts).
    skip_handwriting: await getSkipHandwriting(c.env.DB, userId).catch(() => null),
    // "Revision a day" (minutes of Today's revision, 0 = Off; default 20; shared/study/revisionPool.ts).
    revision_box_minutes: await getRevisionBoxMinutes(c.env.DB, userId).catch(() => null),
    // "Revisions in the homework stack a day" (0 = Off; default 5; shared/homework/stack.ts).
    stack_revisions_a_day: await getStackRevisions(c.env.DB, userId).catch(() => null),
    // 🎯 "Mini goal" (every 10 / 20 / 30 cards, 0 = Off; default 20; shared/study/miniGoal.ts).
    mini_goal: await getMiniGoal(c.env.DB, userId).catch(() => null),
    // 🗒️ Today's plan (shared/study/dailyPlan.ts).
    daily_plan: await getDailyPlan(c.env.DB, userId).catch(() => null),
    // "New day starts at" (0–6, default 4 am; shared/study/studyDay.ts) — the device's study day follows it.
    day_rollover_hour: await getDayRolloverHour(c.env.DB, userId).catch(() => null),
    // "Example sentence style" (default everyday; shared/study/sentenceStyle.ts) — Settings shows it offline.
    sentence_style: await getSentenceStyle(c.env.DB, userId).catch(() => null),
    // "Tone check" (default fussy; shared/pronunciation/toneCheck.ts) — the device's spoken answers follow it.
    tone_check: await getToneCheckMode(c.env.DB, userId).catch(() => null),
    // "Listening speed" (default "as made"; shared/study/listeningSpeed.ts) — the device's stored clips follow it.
    listening_speed: await getListeningSpeed(c.env.DB, userId).catch(() => null),
    // "Forget this card": every live forget (a short list, sent whole; the device keeps its own
    // not-yet-uploaded ones on top and replays the cards whose forgets changed). shared/scheduler.
    card_forgets: await listForgets(c.env.DB, userId).catch(() => null),
    // Every legacy Done-for-good / Bring-back mark on a lesson (a short list, sent whole; the device
    // keeps its own not-yet-uploaded ones on top). revisit_settings = fixed defaults for older builds.
    revisit_settings: LEGACY_REVISIT_SETTINGS,
    revisit_events: await listRevisitEvents(c.env.DB, userId).catch(() => null),
  });
});

// ============ Lesson Notes (external tutor homework) ============

app.get('/api/lesson-notes', async (c) => {
  const userId = c.get('user').id;
  const notes = await db.listLessonNotes(c.env.DB, userId);
  return c.json({ notes });
});

app.post('/api/lesson-notes', async (c) => {
  const userId = c.get('user').id;
  const { raw_text, given_at } = await c.req.json<{ raw_text: string; given_at?: string }>();
  if (!raw_text?.trim()) return c.json({ error: 'raw_text required' }, 400);
  const id = await db.createLessonNote(c.env.DB, userId, raw_text.trim(), given_at?.trim() || null);
  return c.json({ id });
});

app.post('/api/lesson-notes/:id/files', async (c) => {
  const userId = c.get('user').id;
  const noteId = c.req.param('id');
  if (!(await db.lessonNoteOwnedBy(c.env.DB, noteId, userId))) {
    return c.json({ error: 'Not found' }, 404);
  }

  const form = await c.req.formData();
  const file = form.get('file') as unknown;
  if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) {
    return c.json({ error: 'file required' }, 400);
  }
  const blob = file as Blob & { name?: string };
  const bytes = await blob.arrayBuffer();
  // Allowed kinds only, checked against the bytes; our type and a cleaned name in the key.
  const allowed = lessonNoteFileType(blob.name, new Uint8Array(bytes.slice(0, 64 * 1024)));
  if (!allowed) {
    return c.json({ error: `Attach a document, picture or audio file (${LESSON_NOTE_FILE_TYPES.join(', ')})` }, 415);
  }
  const { filename, contentType } = allowed;
  const key = `lesson-notes/${noteId}/${crypto.randomUUID()}-${filename}`;
  await c.env.AUDIO_BUCKET.put(key, bytes, { httpMetadata: { contentType } });
  const fileId = await db.addLessonNoteFile(c.env.DB, noteId, {
    r2_key: key,
    filename,
    content_type: contentType,
    size: blob.size,
  });
  return c.json({ id: fileId, r2_key: key, filename });
});

app.delete('/api/lesson-notes/:id', async (c) => {
  const userId = c.get('user').id;
  await db.deleteLessonNote(c.env.DB, c.req.param('id'), userId);
  return c.json({ ok: true });
});

// ============ Quests (tile-map mini-games) ============

/**
 * A quest is a whole little game level authored by Claude — map, objects,
 * verbs and goals — played by the shared engine. Generation takes a while and
 * may need a repair round, so it runs in the background: the row is created
 * immediately with status 'generating' and the client polls.
 */
function questSummary(row: db.QuestRow) {
  const world = parseQuestWorld(row.world);
  const { world: _world, ...rest } = row;
  return {
    ...rest,
    goal_count: world?.goals.length ?? 0,
    object_count: world?.objects.length ?? 0,
  };
}

function parseQuestWorld(json: string | null): QuestWorld | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as QuestWorld;
  } catch {
    return null;
  }
}

app.get('/api/quests', async (c) => {
  const userId = c.get('user').id;
  await db.markStaleQuests(c.env.DB, userId);
  const rows = await db.listQuests(c.env.DB, userId);
  return c.json({ quests: rows.map(questSummary) });
});

app.post('/api/quests', async (c) => {
  const userId = c.get('user').id;
  if (!c.env.ANTHROPIC_API_KEY) {
    return c.json({ error: 'AI generation is not configured' }, 500);
  }

  const body = await c.req.json<{
    topic?: string;
    difficulty?: QuestDifficulty;
    goal_count?: number;
    deck_ids?: string[];
  }>();

  const difficulty: QuestDifficulty =
    body.difficulty === 'easy' || body.difficulty === 'hard' ? body.difficulty : 'medium';
  const topic = body.topic?.trim().slice(0, 200) || null;

  const questId = await db.createQuest(c.env.DB, userId, {
    title: topic ? `Quest: ${topic}` : 'New quest',
    topic,
    difficulty,
  });

  // A world is one long Claude call plus up to two repair rounds, which
  // outlives waitUntil() — the isolate gets torn down mid-call and the row is
  // left stuck in 'generating'. Queue consumers get minutes, so it goes there.
  await c.env.QUEST_QUEUE.send({
    questId,
    goalCount: body.goal_count,
    deckIds: body.deck_ids,
  });

  return c.json({ id: questId, status: 'generating' }, 202);
});

/** Rebuild a failed quest in place, keeping its topic and difficulty. */
app.post('/api/quests/:id/retry', async (c) => {
  const userId = c.get('user').id;
  const row = await db.getQuest(c.env.DB, c.req.param('id'), userId);
  if (!row) return c.json({ error: 'Not found' }, 404);
  if (row.status === 'generating') return c.json({ error: 'Already generating' }, 409);

  await db.resetQuestForRetry(c.env.DB, row.id, userId);
  await c.env.QUEST_QUEUE.send({ questId: row.id });
  return c.json({ id: row.id, status: 'generating' }, 202);
});

app.get('/api/quests/:id', async (c) => {
  const userId = c.get('user').id;
  await db.markStaleQuests(c.env.DB, userId);
  const row = await db.getQuest(c.env.DB, c.req.param('id'), userId);
  if (!row) return c.json({ error: 'Not found' }, 404);
  const { world, ...rest } = row;
  return c.json({ quest: { ...rest, world: parseQuestWorld(world) } });
});

app.post('/api/quests/:id/complete', async (c) => {
  const userId = c.get('user').id;
  const { moves } = await c.req.json<{ moves?: number }>();
  const row = await db.getQuest(c.env.DB, c.req.param('id'), userId);
  if (!row) return c.json({ error: 'Not found' }, 404);
  const clean = Number.isFinite(moves) ? Math.max(0, Math.round(moves as number)) : 0;
  await db.recordQuestCompletion(c.env.DB, row.id, userId, clean);
  return c.json({ ok: true });
});

app.delete('/api/quests/:id', async (c) => {
  const userId = c.get('user').id;
  await db.deleteQuest(c.env.DB, c.req.param('id'), userId);
  return c.json({ ok: true });
});

// ============ Daily activities (reader / status) ============

// Read-only status of today's reader. NEVER kicks off generation — that only
// happens on demand when a study session starts (see startDailyReader).
// This keeps the home screen's /api/daily/status cheap and avoids generating a
// graded reader every day for every user (which was rate-limiting the AI API).
async function getDailyReaderStatus(
  c: { env: Env },
  userId: string,
  localDate?: string,
) {
  const existing = await db.getDailyReader(c.env.DB, userId, localDate);
  if (!existing) return null;

  // Surface a generation that's been stuck > 30 min as failed so the UI can
  // offer a retry — but do not re-queue it here. Retry happens on demand.
  const isStuckGenerating =
    existing.status === 'generating' &&
    existing.reader_id &&
    existing.created_at &&
    Date.now() - new Date(existing.created_at).getTime() > 30 * 60 * 1000;

  if (isStuckGenerating) {
    console.log('[getDailyReaderStatus] Reader stuck generating > 30 min, marking failed:', existing.reader_id);
    if (await markReadyIfWritten(c.env.DB, existing.reader_id)) return { ...existing, status: 'ready', error_message: null };
    const timeoutMsg = TIMED_OUT_MESSAGE;
    await db.updateReaderStatus(c.env.DB, existing.reader_id, 'failed', timeoutMsg);
    return { ...existing, status: 'failed', error_message: timeoutMsg };
  }

  return existing;
}

// The daily reader has no canned scenario — the story theme is driven by the
// learner's due words and recent lesson notes. daily_readers.situation_id is
// NOT NULL for historical reasons, so reservations use this sentinel.
const DAILY_READER_SOURCE = 'due-cards';

// On-demand generation of today's reader. Idempotent: if one is already
// generating or ready, it's returned as-is rather than regenerated. A failed
// reader (or no reader yet) is (re)queued for generation. Returns null when the
// user doesn't have enough learned vocabulary yet.
//
// The story targets today's due cards (note ids sent by the client, which owns
// the offline study queue) and threads in the tutor's recent lesson notes.
// With no/few due words it falls back to a free story over the full learned
// vocabulary — still with lesson notes.
async function startDailyReader(
  c: { env: Env; executionCtx: { waitUntil: (p: Promise<unknown>) => void } },
  userId: string,
  dueNoteIds: string[],
  localDate?: string,
) {
  const existing = await db.getDailyReader(c.env.DB, userId, localDate);

  // Already generating or ready — return immediately, but treat as failed if stuck > 30 min.
  if (existing && existing.status !== 'failed') {
    const isStuckGenerating =
      existing.status === 'generating' &&
      existing.reader_id &&
      existing.created_at &&
      Date.now() - new Date(existing.created_at).getTime() > 30 * 60 * 1000;

    if (!isStuckGenerating) return existing;

    console.log('[startDailyReader] Reader stuck generating > 30 min, marking failed:', existing.reader_id);
    if (await markReadyIfWritten(c.env.DB, existing.reader_id)) return { ...existing, status: 'ready', error_message: null };
    await db.updateReaderStatus(c.env.DB, existing.reader_id, 'failed', TIMED_OUT_MESSAGE);
  }

  // Check vocabulary before reserving a slot, so we never leave a phantom
  // reservation behind when the user can't have a reader yet.
  const deckIds = await db.getUserDeckIds(c.env.DB, userId);
  const vocabulary = deckIds.length
    ? await db.getLearnedVocabulary(c.env.DB, userId, deckIds)
    : [];
  if (vocabulary.length < 5) return null;

  // No reservation yet — atomically reserve the slot (skip if already reserved for a retry).
  if (!existing) {
    const won = await db.reserveDailyReader(c.env.DB, userId, DAILY_READER_SOURCE, localDate);
    if (!won) return await db.getDailyReader(c.env.DB, userId, localDate);
  }

  // Today's due words become best-effort TARGET words ('due_cards' mode: the
  // consumer merges them with the full learned vocabulary). Too few due words
  // → plain generation over the learned vocabulary instead.
  const MAX_TARGET_WORDS = 80;
  const targets = dueNoteIds.length
    ? (await db.getVocabularyForNotes(c.env.DB, userId, dueNoteIds.slice(0, 300))).slice(0, MAX_TARGET_WORDS)
    : [];
  const dueMode = targets.length >= 3;

  // A failed attempt from earlier today is retried IN PLACE (same row) rather
  // than leaving a dead '生成中…' card behind for every study session that
  // ended while the AI was unavailable.
  let readerId: string;
  if (existing?.status === 'failed' && existing.reader_id) {
    readerId = existing.reader_id;
    await db.resetReaderForRetry(c.env.DB, readerId, {
      source_deck_ids: deckIds,
      vocabulary_used: dueMode ? targets : vocabulary,
    });
  } else {
    const pending = await db.createPendingReader(c.env.DB, userId, {
      title_chinese: '生成中...',
      title_english: "Today's story...",
      difficulty_level: 'beginner' as DifficultyLevel,
      topic: null,
      source_deck_ids: deckIds,
      vocabulary_used: dueMode ? targets : vocabulary,
    });
    readerId = pending.id;
    await db.setDailyReaderId(c.env.DB, userId, readerId, localDate);
  }
  // Only the readerId is sent — the consumer loads vocabulary_used from the
  // reader record to stay under the 128 KB Queues message limit.
  c.executionCtx.waitUntil(
    c.env.STORY_QUEUE.send({
      readerId,
      difficulty: 'beginner',
      mode: dueMode ? 'due_cards' : undefined,
      withLessonNotes: true,
      // The daily story is ANCHORED on recent lesson notes when they exist
      // (Jerome: the lesson material matters more than the due cards); the
      // due words above become secondary weave-ins.
      anchorLessonNotes: true,
    }),
  );
  return { reader_id: readerId, situation_id: DAILY_READER_SOURCE, status: 'generating' };
}

function triggerPracticePregen(
  c: { env: Env; executionCtx: { waitUntil: (p: Promise<unknown>) => void } },
  userId: string,
  point: GrammarPoint,
) {
  c.executionCtx.waitUntil((async () => {
    try {
      const alreadyReady = await db.hasPregenPracticeSession(c.env.DB, userId, point.id);
      if (alreadyReady) return;
      const [vocab, lessonNotes] = await Promise.all([
        db.getLearnedVocabulary(c.env.DB, userId),
        db.getRecentLessonNotesText(c.env.DB, userId),
      ]);
      if (vocab.length < 10) return;
      const content = await generatePracticeSession(
        c.env.ANTHROPIC_API_KEY,
        point,
        vocab,
        lessonNotes || undefined,
      );
      await db.savePregenPracticeSession(c.env.DB, userId, point.id, JSON.stringify(content));
      console.log('[Practice pregen] Pre-generated session for grammar point:', point.id);
    } catch (e) {
      console.error('[Practice pregen] Background generation failed:', e);
    }
  })());
}

app.get('/api/daily/status', async (c) => {
  const userId = c.get('user').id;
  const localDate = c.req.query('local_date');
  const [nextGrammarPoint, grammarDone, activities, dailyReader] = await Promise.all([
    db.getNextGrammarPoint(c.env.DB, userId),
    db.practiceCompletedToday(c.env.DB, userId),
    db.getDailyActivityStatus(c.env.DB, userId),
    getDailyReaderStatus(c, userId, localDate),
  ]);
  if (!grammarDone && nextGrammarPoint) {
    triggerPracticePregen(c, userId, nextGrammarPoint);
  }
  // When done today, show the lesson that was actually completed, not the next one.
  // getNextGrammarPoint returns the next lesson to study (which may be different from
  // the completed one if it graduated to 'known'), creating a misleading "done: [next lesson]" display.
  let grammarPoint = nextGrammarPoint;
  if (grammarDone) {
    const completedPoint = await db.getTodayCompletedGrammarPoint(c.env.DB, userId);
    if (completedPoint) grammarPoint = completedPoint;
  }
  return c.json({
    grammar: { point: grammarPoint, done_today: grammarDone },
    reader_done: activities.reader,
    today_reader: dailyReader,
  });
});

app.post('/api/daily/mark', async (c) => {
  const userId = c.get('user').id;
  const { activity, ref_id } = await c.req.json<{ activity: 'reader'; ref_id?: string }>();
  await db.recordDailyActivity(c.env.DB, userId, activity, ref_id ?? null);
  return c.json({ ok: true });
});

// Kick off generation of today's reader on demand (called when a study session
// starts). Idempotent — safe to call repeatedly; returns the current reader
// status. The client sends note_ids of today's due cards (it owns the offline
// study queue) so the story can target them; an empty/missing list just means
// a free story over the learned vocabulary.
app.post('/api/daily/reader/generate', async (c) => {
  const userId = c.get('user').id;
  type GenerateBody = { note_ids?: string[]; local_date?: string };
  const body = await c.req.json<GenerateBody>().catch(() => ({} as GenerateBody));
  const dueNoteIds = Array.isArray(body.note_ids) ? body.note_ids : [];
  const reader = await startDailyReader(c, userId, dueNoteIds, body.local_date);
  if (!reader) {
    return c.json(
      { error: 'Not enough learned vocabulary yet. Study some cards first, then try again.' },
      400,
    );
  }
  return c.json(reader);
});

// ============ Grammar Practice ============

app.post('/api/practice/tts', async (c) => {
  const { text, speed, voice_id, kind, delivery, regenerate } = await c.req.json<{
    text: string;
    speed?: number;
    voice_id?: string;
    /** 'conversation' = a conversation line: `speed` is the provider's own rate, `delivery` applies. */
    kind?: string;
    delivery?: string;
    /** Make the clip again even when it is stored (the Audio menu's "Regenerate"). */
    regenerate?: boolean;
  }>();
  if (!text) return c.json({ error: 'text required' }, 400);
  // MiniMax accepts speeds in [0.5, 2.0]
  const clampedSpeed = typeof speed === 'number' ? Math.min(2, Math.max(0.5, speed)) : undefined;
  const conversation = kind === 'conversation';
  // Conversation exercises speak each speaker in its own voice — only the
  // lesson voices (and, for a conversation line, the providers' conversation
  // voices) are allowed: a request can never name an arbitrary voice. A voice removed by ear
  // (REMOVED_MINIMAX_VOICES) is still SERVED for an older app / a stored item (PLAYABLE_LESSON_VOICE_IDS).
  if (voice_id !== undefined && !PLAYABLE_LESSON_VOICE_IDS.has(voice_id) && !(conversation && conversationVoiceProvider(voice_id))) {
    return c.json({ error: 'Unknown voice' }, 400);
  }
  if (delivery !== undefined && !isConversationDelivery(delivery)) return c.json({ error: 'Unknown delivery' }, 400);
  if (conversation) {
    const result = await cachedConversationTTS(c.env, text, {
      voiceId: voice_id,
      conversation: { speed: typeof speed === 'number' ? speed : undefined, delivery: isConversationDelivery(delivery) ? delivery : 'natural' },
      regenerate: regenerate === true,
    });
    if (!result) return c.json({ error: 'Audio is not available right now — try again later', retryable: true }, 503);
    return c.json({ audio_base64: result.audioBase64, content_type: result.contentType, provider: result.providerId ?? null });
  }
  // The STORED order (MiniMax by default; Azure when an admin added it): both
  // apps keep this clip on the device for good (lessons, readers, chat clips),
  // so a live-only stand-in would stick. 503 = try later; the device voice
  // covers the moment (docs/AUDIO.md "Providers").
  const result = await cachedConversationTTS(c.env, text, { speed: clampedSpeed, voiceId: voice_id });
  if (!result) return c.json({ error: 'Audio is not available right now — try again later', retryable: true }, 503);
  return c.json({ audio_base64: result.audioBase64, content_type: result.contentType });
});

// The next ~6 grammar lessons with pre-generated exercises, for offline
// caching. Lessons without exercises yet are topped up in the background
// (max 2 generations per call) and arrive on a later sync.
app.get('/api/practice/upcoming', async (c) => {
  const userId = c.get('user').id;
  const UPCOMING_COUNT = 6;
  const points = await db.getUpcomingGrammarPoints(c.env.DB, userId, UPCOMING_COUNT);

  const lessons: Array<{
    grammar_point: GrammarPoint;
    progress: { status: 'new' | 'learning'; correct_count: number } | null;
    exercises: unknown;
  }> = [];
  const missing: GrammarPoint[] = [];

  for (const point of points) {
    const pregen = await db.getPregenPracticeSession(c.env.DB, userId, point.id);
    let exercises: unknown = null;
    if (pregen) {
      try {
        const content = JSON.parse(pregen.exercises_json) as PracticeSessionContent;
        exercises = {
          flood: content.flood,
          scrambles: content.scrambles,
          contrasts: content.contrasts,
          translates: content.translates,
        };
      } catch (e) {
        console.error('[Practice] Discarding corrupt pre-generated session for', point.id, e);
      }
    }
    if (!exercises) missing.push(point);
    const { progress, ...grammarPoint } = point;
    lessons.push({ grammar_point: grammarPoint, progress, exercises });
  }

  // Top up missing exercise sets in the background, a couple at a time
  for (const point of missing.slice(0, 2)) {
    triggerPracticePregen(c, userId, point);
  }

  return c.json({ lessons, pending: missing.map((p) => p.id) });
});

// Apply offline grammar-lesson completions (idempotent by event id)
app.post('/api/practice/offline-complete', async (c) => {
  const userId = c.get('user').id;
  const { events } = await c.req.json<{
    events: Array<{ id: string; grammar_point_id: string; correct: number; total: number; completed_at: string }>;
  }>();
  if (!events || !Array.isArray(events)) {
    return c.json({ error: 'events array is required' }, 400);
  }

  let applied = 0;
  for (const event of events) {
    if (!event.id || !event.grammar_point_id || !event.completed_at) continue;
    if (await db.applyOfflinePracticeCompletion(c.env.DB, userId, event)) {
      applied++;
    }
  }
  return c.json({ applied, skipped: events.length - applied });
});

// ============ Custom mini lessons (agent-authored, see shared/lesson) ============

// Lessons with their full spec and completion history, for offline caching.
// Completions are the lessons' FSRS review events — the client computes each
// lesson's scheduling state from them, so all lessons are returned by default
// (a completed lesson recurs on the FSRS cadence rather than retiring).
app.get('/api/custom-lessons', async (c) => {
  const userId = c.get('user').id;
  const status = c.req.query('status');
  // Older runs' outcomes from their attempts (revise until right first time, migration 0133).
  await backfillCompletionOutcomes(c.env.DB, userId).catch(err => console.warn('[custom-lessons] outcome backfill failed:', err));
  const [rows, completions] = await Promise.all([
    db.listCustomLessons(
      c.env.DB,
      userId,
      status === 'active' || status === 'done' ? { status } : {},
    ),
    db.listCustomLessonCompletions(c.env.DB, userId),
  ]);
  const completionsByLesson = new Map<string, typeof completions>();
  for (const completion of completions) {
    const list = completionsByLesson.get(completion.lesson_id) ?? [];
    list.push(completion);
    completionsByLesson.set(completion.lesson_id, list);
  }
  return c.json({
    lessons: rows.map(row => ({
      id: row.id,
      title: row.title,
      description: row.description,
      icon: row.icon,
      source: row.source,
      status: row.status,
      created_at: row.created_at,
      assigned_by: row.assigned_by ?? null,
      assigned_relationship_id: row.assigned_relationship_id ?? null,
      // Unlockable lessons (shared/lesson/unlock.ts): the condition, when it was met, the podcast it goes with.
      ...lessonUnlockFields(row),
      spec: JSON.parse(row.spec),
      // Each run's outcome (shared/study/lessonRevision.ts) decides done forever vs a revision.
      completions: (completionsByLesson.get(row.id) ?? []).map(({ outcome, ...rest }) => ({ ...rest, outcome: parseRunOutcome(outcome) })),
    })),
  });
});

// Create a lesson from a spec (validated). Used directly by scripts/agents
// with a session; the MCP server and in-app chat have their own tool paths.
// `unlock` (optional): the lesson waits, locked, until it is met (shared/lesson/unlock.ts).
app.post('/api/custom-lessons', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ spec?: unknown; unlock?: unknown }>().catch(() => ({} as { spec?: unknown; unlock?: unknown }));
  const unlock = await validateUnlockForUser(c.env.DB, userId, body.unlock);
  if (unlock.problems.length) return c.json({ error: unlock.problems[0], problems: unlock.problems }, 400);
  const result = await createCustomLessonFromSpec(c.env, userId, body.spec, 'api', {
    unlock: unlock.unlock,
    companionOf: unlock.unlock?.kind === 'audio_lesson' ? unlock.unlock.audio_lesson_id : null,
  });
  if (!result.ok) {
    return c.json({ error: 'Invalid lesson spec', problems: result.errors }, 400);
  }
  return c.json({ ...result.lesson, ...lessonUnlockFields(result.lesson), spec: JSON.parse(result.lesson.spec), image_jobs: result.imageJobs, pinyin_fixes: result.pinyinFixes }, 201);
});

// Unlock events from the devices (offline-first, idempotent; the earliest time wins).
app.post('/api/custom-lessons/unlock', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ events?: unknown }>().catch(() => null);
  if (!body || !Array.isArray(body.events)) return c.json({ error: 'events array is required' }, 400);
  if (body.events.length > MAX_UNLOCK_EVENTS) return c.json({ error: `At most ${MAX_UNLOCK_EVENTS} events at a time` }, 400);
  const result = await applyLessonUnlocks(c.env.DB, userId, body.events as Array<Record<string, unknown>>);
  return c.json(result);
});

// Replace a lesson's content in place (validated). Same id, so completion
// history and the FSRS schedule carry over — this is how agents fix a bad
// question without the learner losing progress.
app.put('/api/custom-lessons/:id', async (c) => {
  const userId = c.get('user').id;
  const body = await c.req.json<{ spec?: unknown }>().catch(() => ({} as { spec?: unknown }));
  const result = await updateCustomLessonFromSpec(c.env, userId, c.req.param('id'), body.spec);
  if (!result.ok) {
    if (result.notFound) return c.json({ error: 'Lesson not found' }, 404);
    return c.json({ error: 'Invalid lesson spec', problems: result.errors }, 400);
  }
  return c.json({ ...result.lesson, spec: JSON.parse(result.lesson.spec), image_jobs: result.imageJobs, pinyin_fixes: result.pinyinFixes });
});

app.delete('/api/custom-lessons/:id', async (c) => {
  const userId = c.get('user').id;
  const deleted = await db.deleteCustomLesson(c.env.DB, c.req.param('id'), userId);
  if (!deleted) return c.json({ error: 'Lesson not found' }, 404);
  return c.json({ ok: true });
});

// Offline completion events — idempotent by event id, same shape as the
// grammar practice endpoint.
app.post('/api/custom-lessons/offline-complete', async (c) => {
  const userId = c.get('user').id;
  const { events } = await c.req.json<{
    events: Array<{ id: string; lesson_id: string; correct: number; total: number; completed_at: string; rating?: number | null; attempt?: unknown; outcome?: unknown }>;
  }>();
  if (!events || !Array.isArray(events)) {
    return c.json({ error: 'events array is required' }, 400);
  }

  let applied = 0;
  let attempts = 0;
  for (const event of events) {
    if (!event.id || !event.lesson_id || !event.completed_at) continue;
    // Per-exercise answers ride on the completion (same id); stored even when
    // the completion itself was already there (a re-upload is a no-op).
    const attempt = event.attempt === undefined ? null : sanitizeAttemptData(event.attempt);
    // The run's outcome: the device's, else from the attempt (older apps send ratings + attempts;
    // the rating is kept but no longer decides anything when there is an attempt).
    const outcome = outcomeForUpload(event.outcome, attempt);
    if (await db.applyCustomLessonCompletion(c.env.DB, userId, event, outcome)) {
      applied++;
    } else if (outcome) {
      await setCompletionOutcome(c.env.DB, userId, event.id, outcome).catch(() => {});
    }
    if (attempt && await insertLessonAttempt(c.env.DB, userId, event, attempt)) attempts++;
  }
  return c.json({ applied, skipped: events.length - applied, attempts });
});

// ============ Feature Requests ============

// List feature requests (own for regular users, all for admins)
app.get('/api/feature-requests', async (c) => {
  const user = c.get('user');
  const status = c.req.query('status');
  const all = c.req.query('all') === 'true' && user.is_admin;
  // ?kind=feedback (= feedback + bug, docs/FEEDBACK.md) | bug | request
  const kindParam = c.req.query('kind');
  const kinds = kindParam === 'feedback' ? ['feedback', 'bug'] : kindParam === 'bug' ? ['bug'] : kindParam === 'request' ? ['request'] : null;
  const kindSql = kinds ? `fr.kind IN (${kinds.map(() => '?').join(', ')})` : '';

  let query: string;
  const params: unknown[] = [];

  if (all) {
    query = `
      SELECT fr.*, u.name as user_name, u.email as user_email,
        (SELECT COUNT(*) FROM feature_request_comments WHERE request_id = fr.id) as comment_count
      FROM feature_requests fr
      JOIN users u ON fr.user_id = u.id
      ${status || kindSql ? `WHERE ${[status ? 'fr.status = ?' : '', kindSql].filter(Boolean).join(' AND ')}` : ''}
      ORDER BY fr.created_at DESC
    `;
    if (status) params.push(status);
    if (kinds) params.push(...kinds);
  } else {
    query = `
      SELECT fr.*,
        (SELECT COUNT(*) FROM feature_request_comments WHERE request_id = fr.id) as comment_count
      FROM feature_requests fr
      WHERE fr.user_id = ?
      ${status ? 'AND fr.status = ?' : ''}
      ${kindSql ? `AND ${kindSql}` : ''}
      ORDER BY fr.created_at DESC
    `;
    params.push(user.id);
    if (status) params.push(status);
    if (kinds) params.push(...kinds);
  }

  const results = await c.env.DB.prepare(query).bind(...params).all<Record<string, unknown>>();
  // console_logs can be large: lists leave it out (the detail has it).
  return c.json({ requests: (results.results || []).map((r) => { const { console_logs: _logs, ...rest } = shapeFeatureRequest(r); return rest; }) });
});

// Upload a screenshot for a feature request
app.post('/api/feature-requests/screenshot', async (c) => {
  const user = c.get('user');
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const formData = await c.req.formData();
  const file = formData.get('file') as unknown;

  if (!file || typeof file !== 'object' || !('arrayBuffer' in file)) {
    return c.json({ error: 'file is required' }, 400);
  }

  const blob = file as Blob;
  const screenshotId = crypto.randomUUID();
  const key = `screenshots/${user.id}/${screenshotId}.png`;
  const arrayBuffer = await blob.arrayBuffer();
  // A picture only (PNG / JPEG / WebP, from its bytes) — stored with the sniffed type.
  const imageType = screenshotImageType(new Uint8Array(arrayBuffer.slice(0, 64 * 1024)));
  if (!imageType) {
    return c.json({ error: 'The screenshot must be a PNG, JPEG or WebP picture' }, 415);
  }
  await storeAudio(c.env.AUDIO_BUCKET, key, arrayBuffer, imageType);

  return c.json({ key, url: `/api/feature-requests/screenshot/${key}` }, 201);
});

// Serve a feature request screenshot: signed in, the request's owner or an admin, and only
// a `screenshots/` key a feature request points at (services/feature-requests.ts).
app.get('/api/feature-requests/screenshot/*', async (c) => {
  return serveScreenshot(c.env, c.get('user'), c.req.path);
});

// Create a feature request
app.post('/api/feature-requests', async (c) => {
  const { content, pageContext, consoleLogs, screenshotUrl } = await c.req.json<{
    content: string;
    pageContext?: string;
    consoleLogs?: string;
    screenshotUrl?: string;
  }>();

  if (!content || !content.trim()) {
    return c.json({ error: 'Content is required' }, 400);
  }

  const user = c.get('user');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const approvalStatus = user.is_admin ? 'approved' : 'pending';
  // Only one of the creator's own uploads; any other key is dropped.
  const screenshot = ownScreenshotUrl(screenshotUrl, user.id);

  await c.env.DB.prepare(`
    INSERT INTO feature_requests (id, user_id, content, page_context, console_logs, screenshot_url, status, approval_status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?, ?)
  `).bind(id, user.id, content.trim(), pageContext || null, consoleLogs || null, screenshot, approvalStatus, now, now).run();

  // The autonomous routine starts only for an approved request: an admin's own now, anyone
  // else's when an admin approves it (PATCH …/approval).
  if (approvalStatus === 'approved') {
    c.executionCtx.waitUntil(fireFeatureRequestRoutine(c.env, id, null));
  }

  return c.json({ id, status: 'new', approval_status: approvalStatus, created_at: now });
});

// Get count of pending feature requests (admin only)
app.get('/api/feature-requests/pending-count', async (c) => {
  const user = c.get('user');
  if (!user.is_admin) {
    return c.json({ count: 0 });
  }

  const result = await c.env.DB.prepare(
    "SELECT COUNT(*) as count FROM feature_requests WHERE approval_status = 'pending'"
  ).first<{ count: number }>();

  return c.json({ count: result?.count || 0 });
});

// Get a single feature request with comments
app.get('/api/feature-requests/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const request = await c.env.DB.prepare(`
    SELECT fr.*, u.name as user_name
    FROM feature_requests fr
    JOIN users u ON fr.user_id = u.id
    WHERE fr.id = ?
  `).bind(id).first();

  if (!request) {
    return c.json({ error: 'Not found' }, 404);
  }

  // Only allow owner or admin to view
  if (request.user_id !== user.id && !user.is_admin) {
    return c.json({ error: 'Access denied' }, 403);
  }

  const comments = await c.env.DB.prepare(`
    SELECT * FROM feature_request_comments
    WHERE request_id = ?
    ORDER BY created_at ASC
  `).bind(id).all();

  return c.json({ request: shapeFeatureRequest(request as Record<string, unknown>), comments: comments.results || [] });
});

// Update feature request status (admin only)
app.patch('/api/feature-requests/:id', async (c) => {
  const user = c.get('user');
  if (!user.is_admin) {
    return c.json({ error: 'Admin only' }, 403);
  }

  const id = c.req.param('id');
  const body = await c.req.json<{ status?: string; agent_session_url?: string | null }>();

  const setClauses: string[] = [];
  const params: unknown[] = [];

  if (body.status !== undefined) {
    const validStatuses = ['new', 'in_progress', 'agent_working', 'done', 'declined'];
    if (!validStatuses.includes(body.status)) {
      return c.json({ error: `Invalid status. Valid: ${validStatuses.join(', ')}` }, 400);
    }
    setClauses.push('status = ?');
    params.push(body.status);
  }

  if ('agent_session_url' in body) {
    setClauses.push('agent_session_url = ?');
    params.push(body.agent_session_url ?? null);
  }

  if (setClauses.length === 0) {
    return c.json({ error: 'No fields to update' }, 400);
  }

  const now = new Date().toISOString();
  setClauses.push('updated_at = ?');
  params.push(now);
  params.push(id);

  await c.env.DB.prepare(
    `UPDATE feature_requests SET ${setClauses.join(', ')} WHERE id = ?`
  ).bind(...params).run();

  return c.json({ success: true, ...body });
});

// Approve or decline a feature request (admin only)
app.patch('/api/feature-requests/:id/approval', async (c) => {
  const user = c.get('user');
  if (!user.is_admin) {
    return c.json({ error: 'Admin only' }, 403);
  }

  const id = c.req.param('id');
  const { approval_status } = await c.req.json<{ approval_status: string }>();

  if (!['approved', 'declined'].includes(approval_status)) {
    return c.json({ error: 'Invalid approval_status. Valid: approved, declined' }, 400);
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(`
    UPDATE feature_requests SET approval_status = ?, updated_at = ? WHERE id = ?
  `).bind(approval_status, now, id).run();

  // Approved by an admin → the routine may start now (once; services/feature-requests.ts).
  if (approval_status === 'approved') {
    c.executionCtx.waitUntil(fireFeatureRequestRoutine(c.env, id, user.name || 'admin'));
  }

  return c.json({ success: true, approval_status });
});

// Add comment to a feature request
app.post('/api/feature-requests/:id/comments', async (c) => {
  const user = c.get('user');
  const requestId = c.req.param('id');
  const { content, authorName } = await c.req.json<{
    content: string;
    authorName?: string;
  }>();

  if (!content || !content.trim()) {
    return c.json({ error: 'Content is required' }, 400);
  }

  // Verify request exists and user has access
  const request = await c.env.DB.prepare(
    'SELECT * FROM feature_requests WHERE id = ?'
  ).bind(requestId).first();

  if (!request) {
    return c.json({ error: 'Not found' }, 404);
  }

  if (request.user_id !== user.id && !user.is_admin) {
    return c.json({ error: 'Access denied' }, 403);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const name = authorName || user.name || 'User';
  const authorType = user.is_admin ? 'admin' : 'user';

  await c.env.DB.prepare(`
    INSERT INTO feature_request_comments (id, request_id, author_name, author_type, content, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(id, requestId, name, authorType, content.trim(), now).run();

  return c.json({ id, created_at: now });
});

// Serve static files (frontend) for non-API routes
app.get('*', async (c) => {
  // In production, this would serve from c.env.ASSETS
  // For development, the frontend runs separately on port 3000
  return c.text('API server running. Frontend served separately in development.', 200);
});

// The video-call room (Durable Object class must be exported from the entry module)
export { CallRoom } from './durable/call-room';
export { GroupRoom } from './durable/group-room';
export { PlayRoom } from './durable/play-room';
export { PartyRoom } from './durable/party-room';
export { ChatHub } from './durable/chat-hub';
export { TtsLimiter } from './durable/tts-limiter';

// Export worker with fetch and queue handlers
export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) =>
    runInScope({ env, userId: null, route: null, waitUntil: (p) => ctx.waitUntil(p) }, () => app.fetch(request, env, ctx)),

  // Daily cron (wrangler.toml [triggers]): prune usage events past retention.
  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    await runInScope({ env, userId: null, route: 'cron', waitUntil: (p) => ctx.waitUntil(p) }, async () => {
      // The weekly health & security report (docs/ANALYTICS.md "Security log & weekly report"): the
      // hourly run on Monday at 07:37 UTC — no cron of its own; sent once a week (app_keys claim).
      if (securityReportDue(event.cron, event.scheduledTime || Date.now())) {
        try {
          const report = await runWeeklySecurityReport(env, event.scheduledTime || Date.now());
          console.log(JSON.stringify({ type: 'cron', job: 'security_report', sent: report.sent, reason: report.reason ?? null, flags: report.flags }));
        } catch (err) {
          console.error('[cron] security report failed:', err);
        }
      }
      // Homework e-mails (docs/HOMEWORK.md §12): the evening-before reminders in each
      // student's time zone + any "sent you homework" e-mail a queue message missed.
      if (event.cron === HOMEWORK_EMAIL_CRON) {
        try {
          const homework = await runHomeworkEmailCron(env, { now: () => event.scheduledTime || Date.now() });
          console.log(JSON.stringify({ type: 'cron', job: 'homework_emails', cron: event.cron, ...homework }));
        } catch (err) {
          console.error('[cron] homework e-mails failed:', err);
        }
      }
      // Once per format after the deploy that changed its layout (story Oct 2026, sleep Nov 2026):
      // re-render its ready lessons (docs/AUDIO_LESSONS.md "Story" → "Re-rendering"; app_keys-guarded, logs its counts).
      for (const format of RERENDER_FORMATS) {
        try {
          const rerender = await queueRerendersOnce(env, format);
          if (rerender.ran) console.log(JSON.stringify({ type: 'cron', job: `${format}_rerender`, ...rerender }));
        } catch (err) {
          console.error(`[cron] ${format} re-render queueing failed:`, err);
        }
      }
      // Stories whose text is written but that never became ready (services/reader-pictures.ts).
      try {
        const healed = await healWrittenReaders(env.DB, event.scheduledTime || Date.now());
        if (healed) console.log(JSON.stringify({ type: 'cron', job: 'reader_heal', healed }));
      } catch (err) {
        console.error('[cron] reader heal failed:', err);
      }
      // Half-width commas in generated stories (services/reader-words.ts).
      try {
        const pages = await repairStoryPunctuation(env.DB);
        if (pages) console.log(JSON.stringify({ type: 'cron', job: 'reader_punctuation', pages }));
      } catch (err) {
        console.error('[cron] reader punctuation failed:', err);
      }
      // Example sentences written before the pinyin check (services/sentence-pinyin.ts): every run
      // (hourly) checks a bounded batch of anyone's rows until none are left; idempotent.
      try {
        let checked = 0;
        let fixed = 0;
        for (let pass = 0; pass < SENTENCE_PINYIN_CRON_PASSES; pass++) {
          const r = await repairSentencePinyin(env.DB, pinyinSources(env), { limit: 1000 });
          checked += r.checked;
          fixed += r.fixed;
          if (!r.more) break;
        }
        if (checked) console.log(JSON.stringify({ type: 'cron', job: 'sentence_pinyin', checked, fixed }));
      } catch (err) {
        console.error('[cron] sentence pinyin check failed:', err);
      }
      // 🗺️ The China map's clips, made ahead for everyone (docs/GEOGRAPHY.md "Audio").
      if (event.cron === '17 3 * * *' || event.cron === REAL_VOICES_BACKFILL_CRON) {
        try {
          if (await geographyClipsCron(env, event.cron === '17 3 * * *', practiceClipStored)) console.log(JSON.stringify({ type: 'cron', job: 'geography_clips' }));
        } catch (err) {
          console.error('[cron] geography clips failed:', err);
        }
      }
      // 🎧 Real voices (docs/REAL_VOICES.md "Backfill"): hourly, a few ready sources with no current index
      // (older podcasts / videos / lessons, or after an index version bump) queued for indexing; guarded
      // so a source that never indexes is not re-queued forever.
      if (event.cron === REAL_VOICES_BACKFILL_CRON) {
        try {
          const rv = await runRealVoicesBackfillCron(env, event.scheduledTime || Date.now());
          if (rv.queued) console.log(JSON.stringify({ type: 'cron', job: 'real_voices_backfill', ...rv }));
        } catch (err) {
          console.error('[cron] real voices backfill failed:', err);
        }
      }
      // 💬 Context mode (docs/STUDY_SESSION.md): hourly, the conversations of the listening cards coming up.
      if (event.cron === REAL_VOICES_BACKFILL_CRON) {
        try {
          const scenes = await runContextSceneCron(env, event.scheduledTime || Date.now());
          if (scenes.queued) console.log(JSON.stringify({ type: 'cron', job: 'context_scenes', ...scenes }));
        } catch (err) {
          console.error('[cron] context scenes failed:', err);
        }
      }
      // Video calls (docs/VIDEO_CALLS.md "Processing"): calls whose uploads never finished (a closed tab that
      // never came back) — after a few hours, close what arrived and write the lesson report anyway.
      try {
        const swept = await sweepStaleCallProcessing(env, event.scheduledTime || Date.now());
        if (swept.calls) console.log(JSON.stringify({ type: 'cron', job: 'call_processing_sweep', ...swept }));
      } catch (err) {
        console.error('[cron] call processing sweep failed:', err);
      }
      // 🖼 Board pictures nothing shows any more (docs/VIDEO_CALLS.md "Pictures and link cards on the board"): once a day.
      if (event.cron === '17 3 * * *') {
        try {
          const swept = await sweepBoardImages(env, event.scheduledTime || Date.now());
          if (swept.removed) console.log(JSON.stringify({ type: 'cron', job: 'board_images_sweep', ...swept }));
        } catch (err) {
          console.error('[cron] board images sweep failed:', err);
        }
      }
      // Audio backfill (docs/AUDIO.md): nightly at London midnight, kept alive hourly.
      const audio = await runAudioCron(env, event.cron, new Date(event.scheduledTime || Date.now()));
      if (audio !== 'not_audio') {
        console.log(JSON.stringify({ type: 'cron', job: 'audio_backfill', cron: event.cron, action: audio }));
        return;
      }
      try {
        const deleted = await pruneUsageEvents(env.DB, Date.now());
        console.log(JSON.stringify({ type: 'cron', job: 'prune_usage_events', deleted }));
      } catch (err) {
        console.error('[cron] prune usage events failed:', err);
      }
      // The security log keeps 90 days (IPs and e-mails; docs/ANALYTICS.md "Security log & weekly report").
      // This part runs once a day: on the 03:17 UTC cron (the hourly and the 23:00 / 00:00 audio crons returned above).
      try {
        const deleted = await pruneSecurityEvents(env.DB, event.scheduledTime || Date.now());
        if (deleted) console.log(JSON.stringify({ type: 'cron', job: 'prune_security_events', deleted }));
      } catch (err) {
        console.error('[cron] prune security events failed:', err);
      }
      // Expired sign-in sessions (bearer tokens) are deleted, not just ignored.
      try {
        const sessions = await cleanupExpiredSessions(env.DB, event.scheduledTime || Date.now());
        const codes = await cleanupExpiredAuthCodes(env.DB, event.scheduledTime || Date.now());
        const emailLogin = await cleanupEmailLogin(env.DB, event.scheduledTime || Date.now());
        console.log(JSON.stringify({ type: 'cron', job: 'prune_auth_sessions', deleted: sessions, codes, email_codes: emailLogin.codes, rate_limits: emailLogin.limits }));
      } catch (err) {
        console.error('[cron] prune auth sessions failed:', err);
      }
      // 梗 Meme review (prototype): the month's issue on the 1st (daily 03:17 UTC run; the 2nd catches a missed 1st).
      if (event.cron === '17 3 * * *') {
        try {
          const meme = await ensureMonthlyMemeIssue(env, event.scheduledTime || Date.now());
          console.log(JSON.stringify({ type: 'cron', job: 'meme_review', result: meme }));
        } catch (err) {
          console.error('[cron] meme review failed:', err);
        }
      }
      // Claude memory (docs/CHAT.md "Claude threads" → "Memory"): the daily catch-up — summaries of the
      // threads that are behind, then the learner digests with new summaries (bounded per run).
      if (event.cron === '17 3 * * *') {
        try {
          const memory = await runClaudeMemoryCron(env, { now: event.scheduledTime || Date.now() });
          console.log(JSON.stringify({ type: 'cron', job: 'claude_memory', ...memory }));
        } catch (err) {
          console.error('[cron] claude memory failed:', err);
        }
      }
      // Prepared in-call activities: catch up students whose newest lesson has none yet.
      try {
        const queued = await prepareNightly(env, new Date(event.scheduledTime || Date.now()));
        console.log(JSON.stringify({ type: 'cron', job: 'prepare_activities', queued }));
      } catch (err) {
        console.error('[cron] prepare activities failed:', err);
      }
    });
  },

  // Queue handler for background processing (story, image, and audio lesson generation)
  async queue(batch: MessageBatch<StoryGenerationMessage | ImageGenerationMessage | CustomLessonImageMessage | LessonImageMessage | SentenceSetMessage | QuestGenerationMessage | PictureHuntJobMessage | CallProcessingMessage | TutorNotesJobMessage | CardCheckMessage | RecordingCheckMessage | CoachReplyMessage | IdiomQueueMessage | MemeReviewQueueMessage | HomeworkEmailMessage>, env: Env, ctx: ExecutionContext): Promise<void> {
    return runInScope({ env, userId: null, route: `queue:${batch.queue}`, waitUntil: (p) => ctx.waitUntil(p) }, () => handleQueueBatch(batch, env));
  },
};

async function handleQueueBatch(batch: MessageBatch<StoryGenerationMessage | ImageGenerationMessage | CustomLessonImageMessage | LessonImageMessage | SentenceSetMessage | QuestGenerationMessage | PictureHuntJobMessage | CallProcessingMessage | TutorNotesJobMessage | CardCheckMessage | RecordingCheckMessage | CoachReplyMessage | IdiomQueueMessage | MemeReviewQueueMessage | HomeworkEmailMessage>, env: Env): Promise<void> {
    const queueName = batch.queue;
    console.log('[Queue] Processing batch from queue:', queueName, 'with', batch.messages.length, 'messages');

    // The Spanish app's own queue (services/es/jobs.ts): handled entirely apart from the Chinese app's.
    if (queueName === 'es-jobs') {
      await handleEsJobsBatch(batch as unknown as MessageBatch<EsJobMessage>, env);
      return;
    }

    if (queueName === 'tts-queue') {
      await handleTtsBatch(batch as unknown as MessageBatch<TtsQueueMessage>, env);
      return;
    }

    if (queueName === 'call-processing-queue') {
      // Failures are recorded on the piece / call rows (and retried from the
      // review page), so every message is acked.
      for (const message of batch.messages) {
        try {
          await handleCallQueueMessage(env, message.body as CallProcessingMessage);
        } catch (err) {
          console.error('[Queue] call processing failed:', err);
        }
        message.ack();
      }
      return;
    }

    if (queueName === 'story-generation-queue') {
      // Handle story generation
      for (const message of batch.messages) {
        const { readerId, topic, difficulty, mode, withLessonNotes, anchorLessonNotes } = message.body as StoryGenerationMessage;
        console.log('[Queue] Processing story generation for reader:', readerId, mode ? `(mode: ${mode})` : '');

        try {
          // Load the vocabulary from the reader record rather than the queue
          // message — the full list can exceed the 128 KB Queues message limit.
          const pendingReader = await db.getGradedReaderById(env.DB, readerId);
          if (!pendingReader) {
            throw new Error(`Reader not found for story generation: ${readerId}`);
          }
          // Delivered again after its text was stored (the first run died late): never write it twice.
          if (pendingReader.pages.length > 0) {
            await markReadyIfWritten(env.DB, readerId);
            message.ack();
            continue;
          }
          // Which words it is written with: only known ones, or (too few of them) the level's common words.
          const words = await resolveStoryWords(env.DB, pendingReader, { mode, anchorLessonNotes });

          // Lesson notes: daily readers (anchorLessonNotes) rotate a FOCUS
          // note by day — notes change a few times a week but a story is
          // generated daily, so the emphasis cycles through the week's
          // lessons instead of blending them identically every day.
          let lessonNotes = '';
          if (withLessonNotes) {
            const notes = await db.getRecentLessonNotes(env.DB, pendingReader.user_id);
            const formatNote = (n: { raw_text: string; given_at: string | null }) =>
              n.given_at ? `[${n.given_at}]\n${n.raw_text}` : n.raw_text;
            if (anchorLessonNotes && notes.length > 1) {
              const dayNumber = Math.floor(Date.now() / 86_400_000);
              const focus = notes[dayNumber % notes.length];
              const others = notes.filter(n => n !== focus);
              lessonNotes =
                `TODAY'S FOCUS LESSON (anchor the story primarily on this one):\n${formatNote(focus)}` +
                `\n\nOther recent lesson material (weave in where natural):\n${others.map(formatNote).join('\n\n---\n\n')}`;
            } else {
              lessonNotes = notes.map(formatNote).join('\n\n---\n\n');
            }
          }

          // Daily readers also get anti-repetition context (recent story
          // summaries) and a per-day storytelling lens, so a week of stories
          // over the same lesson notes still comes out different.
          let recentStories: string[] | undefined;
          let lens: string | undefined;
          if (anchorLessonNotes) {
            const summaries = await db.getRecentReaderSummaries(env.DB, pendingReader.user_id);
            recentStories = summaries.map(s => {
              const opening = s.first_page_english ? ` — opens: "${s.first_page_english.slice(0, 100)}"` : '';
              return `${s.title_english} (${s.title_chinese})${opening}`;
            });
            lens = getDailyStoryLens();
          }

          // Generate the story using Claude with tool use. Daily readers
          // anchor on the lesson notes when there are any — the tutor's
          // recent material is the story's foundation, due words secondary.
          // E2E_TEST_MODE: the stand-in story, checked first (services/graded-reader-fake.ts).
          const e2e = env.E2E_TEST_MODE === 'true';
          const story = e2e ? fakeStory() : await generateStory(
            env.ANTHROPIC_API_KEY,
            words.vocabulary,
            topic,
            difficulty,
            {
              words: words.mode,
              targetVocabulary: words.targetVocabulary,
              lessonNotes: lessonNotes || undefined,
              anchorOnLessonNotes: Boolean(anchorLessonNotes && lessonNotes),
              lens,
              recentStories,
            }
          );

          console.log('[Queue] Story generated:', story.title_english, 'with', story.pages.length, 'pages');

          // Chinese text gets Chinese punctuation ("下雨了,她" → "下雨了，她").
          story.title_chinese = chinesePunctuation(story.title_chinese);
          for (const page of story.pages) page.content_chinese = chinesePunctuation(page.content_chinese);

          // Update reader title now that we have the real title. A level story's word list follows its chips
          // (services/reader-words.ts refreshGlossary); until they are made it holds the few the learner knew.
          await env.DB.prepare(`
            UPDATE graded_readers SET title_chinese = ?, title_english = ?, glossary_auto = ? WHERE id = ?
          `).bind(story.title_chinese, story.title_english, words.mode === 'level' ? 1 : 0, readerId).run();

          // A syllable its character can't have is corrected before the pages are stored.
          logPinyinFixes('generated reader', await fixSpecPinyin({ pages: story.pages }, pinyinSources(env)));

          // Add pages to the reader
          const pages = await db.addReaderPages(env.DB, readerId, story.pages.map(page => ({
            content_chinese: page.content_chinese,
            content_pinyin: page.content_pinyin,
            content_english: page.content_english,
            image_url: null,
            image_prompt: page.image_prompt,
          })));

          console.log('[Queue] Pages added:', pages.length);

          // Pictures are drawn on their own queue and arrive after the story is ready; one that can't be queued or
          // drawn leaves its page without one (services/reader-pictures.ts).
          const pagesWithPrompts = pages.filter(p => p.image_prompt);
          if (env.GEMINI_API_KEY && env.IMAGE_QUEUE && !e2e && pagesWithPrompts.length) {
            try {
              await env.IMAGE_QUEUE.sendBatch(pagesWithPrompts.map(page => ({
                body: { readerId, pageId: page.id, imagePrompt: page.image_prompt!, totalPages: pagesWithPrompts.length },
              })));
              console.log('[Queue] Queued', pagesWithPrompts.length, 'pictures for reader:', readerId);
            } catch (err) {
              console.error('[Queue] Pictures could not be queued for reader:', readerId, err);
            }
          }

          // Word chips for every page (Haiku, a few seconds; failures leave the
          // page for the clients' lazy backfill — services/reader-words.ts).
          const chips = (async () => {
            const segmented = await segmentReader(env.DB, env.ANTHROPIC_API_KEY, readerId, {
              pinyin: pinyinSources(env),
              retryWaitsMs: PATIENT_RETRY_WAITS_MS,
              ...(e2e ? { client: fakeStoryWordsClient() } : {}),
            });
            console.log('[Queue] Word chips made for', segmented.length, 'of', pages.length, 'pages');
          })().catch((err) => console.error('[Queue] Word chips failed for reader:', readerId, err));

          // Ready: the text is saved. The chips usually make it too, but never hold it up.
          await atMost(chips, 20_000);
          await db.updateReaderStatus(env.DB, readerId, 'ready');
          console.log('[Queue] Reader ready:', readerId);
          await chips;

          message.ack();
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          console.error('[Queue] Story generation failed for reader:', readerId, err);
          // Mark as failed with the reason so the frontend can show it, and
          // don't retry (story generation is expensive)
          // — unless the text was already saved: then it is a story to read, whatever went wrong after.
          const written = await markReadyIfWritten(env.DB, readerId).catch(() => false);
          if (!written) await db.updateReaderStatus(env.DB, readerId, 'failed', errMsg);
          message.ack(); // Don't retry, mark as failed instead
        }
      }
    } else if (queueName === 'image-generation-queue') {
      // Handle image generation
      for (const message of batch.messages) {
        // Lesson illustrations share this queue: one picture per scene
        // description (services/lesson-images.ts). Legacy messages carried a
        // lessonId + indexes; they are handled by prompt the same way.
        const body = message.body as unknown as Record<string, unknown>;
        // Card pictures: one per prompt hash, applied to every note waiting for it (services/note-images.ts).
        if (body.kind === 'note_image') {
          const noteMsg = body as unknown as NoteImageMessage;
          try {
            const outcome = await handleNoteImageMessage(env, noteMsg, (prompt, hash) => generateNoteImage(env.GEMINI_API_KEY, env.AUDIO_BUCKET, prompt, hash));
            if (outcome.action === 'retry') {
              console.warn('[Queue] Card picture attempt failed, retrying in', outcome.delaySeconds, 's:', noteMsg.hash);
              message.retry({ delaySeconds: outcome.delaySeconds });
            } else {
              console.log('[Queue] Card picture', outcome.status, noteMsg.hash, outcome.status === 'ready' ? `applied to ${outcome.applied} note(s)` : '');
              message.ack();
            }
          } catch (err) {
            console.error('[Queue] Card picture handling failed:', noteMsg.hash, err);
            message.retry({ delaySeconds: 60 });
          }
          continue;
        }
        if (body.kind === 'lesson_image' || 'lessonId' in body) {
          const lessonMsg: LessonImageMessage = body.kind === 'lesson_image'
            ? body as unknown as LessonImageMessage
            : {
              kind: 'lesson_image',
              prompt: normalizeImagePrompt(String((body as unknown as CustomLessonImageMessage).imagePrompt ?? '')),
              hash: await lessonImageHash(String((body as unknown as CustomLessonImageMessage).imagePrompt ?? '')),
            };
          try {
            const outcome = await handleLessonImageMessage(env, lessonMsg, (prompt, fileId) =>
              generatePageImage(env.GEMINI_API_KEY, prompt, fileId, env.AUDIO_BUCKET, LESSON_IMAGE_PREFIX));
            if (outcome.action === 'retry') {
              console.warn('[Queue] Lesson image attempt failed, retrying in', outcome.delaySeconds, 's:', lessonMsg.hash);
              message.retry({ delaySeconds: outcome.delaySeconds });
            } else {
              console.log('[Queue] Lesson image', outcome.status, lessonMsg.hash, outcome.status === 'ready' ? `applied to ${outcome.applied} lesson(s)` : '');
              message.ack();
            }
          } catch (err) {
            console.error('[Queue] Lesson image handling failed:', lessonMsg.hash, err);
            message.retry({ delaySeconds: 60 });
          }
          continue;
        }

        const picture = message.body as ImageGenerationMessage;
        const outcome = await handleReaderPicture(env, picture, message.attempts);
        if (outcome.action === 'retry') {
          console.warn('[Queue] Reader picture failed, retrying in', outcome.delaySeconds, 's:', picture.pageId);
          message.retry({ delaySeconds: outcome.delaySeconds });
        } else {
          console.log('[Queue] Reader picture', outcome.result, picture.pageId);
          message.ack();
        }
      }
    } else if (queueName === 'quest-generation-queue') {
      // Build a quest world: one Claude call, validated, with up to two repair
      // rounds. Minutes of wall clock, which is exactly why it lives here.
      for (const message of batch.messages) {
        const { questId, goalCount, deckIds } = message.body as QuestGenerationMessage;
        console.log('[Queue] Generating quest world:', questId);

        try {
          const quest = await db.getQuestUnscoped(env.DB, questId);
          if (!quest) {
            console.log('[Queue] Quest gone, skipping', questId);
            message.ack();
            continue;
          }

          const vocabulary = await db
            .getLearnedVocabulary(env.DB, quest.user_id, deckIds?.length ? deckIds : undefined)
            .catch(() => []);
          const userRow = await env.DB.prepare('SELECT bio FROM users WHERE id = ?')
            .bind(quest.user_id)
            .first<{ bio: string | null }>();

          const world = await generateQuestWorld(env.ANTHROPIC_API_KEY, {
            topic: quest.topic,
            difficulty: (quest.difficulty || 'medium') as QuestDifficulty,
            goalCount,
            vocabulary,
            bio: userRow?.bio ?? null,
            onProgress: (stage) => db.setQuestProgress(env.DB, questId, stage),
          });

          const title = world.title.english || world.title.hanzi || 'Quest';
          await db.setQuestWorld(env.DB, questId, title, world);
          console.log('[Queue] Quest ready:', questId, title);
          message.ack();
        } catch (err) {
          console.error('[Queue] Quest generation failed:', questId, err);
          await db.setQuestError(
            env.DB,
            questId,
            err instanceof Error ? err.message : 'Generation failed'
          );
          message.ack(); // The error is recorded; retrying is the learner's call
        }
      }
    } else if (queueName === 'picture-hunt-queue') {
      // Picture hunt: draw / read the picture, find the objects, name them.
      // runPictureHuntJob records failures on the row itself (retry is the
      // learner's call, like quests), so every message is acked.
      for (const message of batch.messages) {
        const { huntId, game } = message.body as PictureHuntJobMessage;
        try {
          // 🌍 Name It: the same picture's public game (services/name-it) — its failures are on its own row too.
          const outcome = game ? await runNameItJob(env, huntId, game) : await runHuntJob(env, huntId);
          console.log('[Queue]', game ? 'name it game' : 'picture hunt', huntId, outcome);
        } catch (err) {
          console.error('[Queue] picture hunt crashed:', huntId, err);
        }
        message.ack();
      }
    } else if (queueName === 'recording-check-queue') {
      // "Needs your ear": transcribe + score a pronunciation take. Paced for Azure's free tier
      // (one consumer, a per-minute count in D1); RetryLater = come back after a delay.
      for (const message of batch.messages) {
        const calibration = message.body as unknown as CalibrationMessage;
        if (calibration?.kind === 'tone_calibration') {
          // Tone check calibration (admin; services/pronunciation/calibration.ts): a run paces itself by re-sending
          // its own message, so this one is acked either way.
          try {
            console.log('[Queue] tone calibration', calibration.runId, await runCalibration(env, calibration.runId));
          } catch (err) {
            console.error('[Queue] tone calibration crashed:', calibration.runId, err);
          }
          message.ack();
          continue;
        }
        const { eventId } = message.body as RecordingCheckMessage;
        try {
          console.log('[Queue] recording check', eventId, await runRecordingCheck(env, eventId));
          message.ack();
        } catch (err) {
          if (err instanceof RetryLater) message.retry({ delaySeconds: err.delaySeconds });
          else {
            console.error('[Queue] recording check crashed:', eventId, err);
            message.retry({ delaySeconds: 60 });
          }
        }
      }
    } else if (queueName === 'card-check-queue') {
      // Word checks: new / edited notes, or one deck's "Check for errors" run (progress
      // is saved per batch, so a redelivery resumes where it stopped).
      for (const message of batch.messages) {
        const body = message.body as CardCheckMessage;
        try {
          if (body.kind === 'deck' && body.jobId) {
            console.log('[Queue] deck check', body.jobId, await runDeckCheckJob(env, body.jobId));
          } else if (body.kind === 'notes' && body.userId && body.noteIds?.length) {
            await runNotesCheck(env, body.userId, body.noteIds);
          } else if (body.kind === 'multiple_choice' && body.userId && body.noteIds?.length) {
            // Multiple-choice options made ahead (services/multiple-choice.ts): a failed note stays without
            // options — the next sync asks again — so the message is acked either way.
            if (env.ANTHROPIC_API_KEY && env.E2E_TEST_MODE !== 'true') {
              console.log('[Queue] multiple choice', JSON.stringify(await runMcPrefetch(env.DB, body.userId, body.noteIds, { apiKey: env.ANTHROPIC_API_KEY })));
            }
          } else if (body.kind === 'word_tags' && body.userId && body.noteIds?.length) {
            // AI word tags (services/word-tags-ai.ts): a failed model call writes nothing and
            // the next hour's backfill tries again, so the message is acked either way.
            const via = body.via ?? 'create';
            console.log('[Queue] word tags', via, JSON.stringify(await runWordTags(env, body.userId, body.noteIds, {}, via)));
          } else if (body.kind === 'explanations' && body.jobId) {
            // Rewriting card explanations (services/explanation-rewrite.ts): progress per batch, so
            // a redelivery resumes; a failure is written to the job row.
            console.log('[Queue] explanation rewrite', body.jobId, await runRewriteJob(env, body.jobId));
          } else if (body.kind === 'sentence_commas' && body.jobId) {
            // Putting clause commas back into stored sentences (services/sentence-commas/job.ts): progress is
            // saved per batch and a long run sends itself again, so a redelivery resumes.
            console.log('[Queue] sentence commas', body.jobId, await runCommaJob(env, body.jobId));
          }
          message.ack();
        } catch (err) {
          console.error('[Queue] card check crashed:', body, err);
          message.retry();
        }
      }
    } else if (queueName === 'homework-email-queue') {
      // "<Tutor> sent you homework" (services/homework-emails): the rows are claimed before the
      // e-mail goes, so a redelivery never sends twice; a crash retries (the hourly sweep backs it up).
      for (const message of batch.messages) {
        const body = message.body as HomeworkEmailMessage;
        try {
          console.log('[Queue] homework e-mail', body.kind, body.student_id, await runAssignedEmail(env, body.student_id));
          message.ack();
        } catch (err) {
          console.error('[Queue] homework e-mail crashed:', body.student_id, err);
          message.retry({ delaySeconds: 60 });
        }
      }
    } else if (queueName === 'clip-queue') {
      // 🎬 Clips (services/clips/job.ts): generation, voice lines made ahead, a clip's mini
      // lesson; the rows record failures (and audio re-sends itself), so every message is acked.
      for (const message of batch.messages) {
        const body = message.body as ClipQueueMessage;
        try {
          console.log('[Queue] clip', body.kind, body.clipId, await handleClipMessage(env, body));
        } catch (err) {
          console.error('[Queue] clip crashed:', body, err);
        }
        message.ack();
      }
    } else if (queueName === 'meme-review-queue') {
      // 梗 Meme review (services/meme-review/): an issue delivery (checkpointed in R2, re-enqueues
      // itself until settled) or a "make a mini lesson" job; the rows record failures, so every
      // message is acked.
      for (const message of batch.messages) {
        const body = message.body as MemeReviewQueueMessage;
        try {
          if (body.kind === 'lesson' && body.jobId) console.log('[Queue] meme lesson', body.jobId, await runMemeLessonJob(env, body.jobId));
          else if (body.month) console.log('[Queue] meme review', body.month, await handleMemeIssueMessage(env, body.month));
        } catch (err) {
          console.error('[Queue] meme review crashed:', body, err);
        }
        message.ack();
      }
    } else if (queueName === 'idiom-queue') {
      // 成语 Idioms (services/idioms.ts): one structured call per message; the row is written
      // ready / not_idiom / failed, so every message is acked (Retry re-queues from the page).
      for (const message of batch.messages) {
        const { hanzi } = message.body as IdiomQueueMessage;
        try {
          console.log('[Queue] idiom', hanzi, await runIdiomJob(env, hanzi));
        } catch (err) {
          console.error('[Queue] idiom crashed:', hanzi, err);
        }
        message.ack();
      }
    } else if (queueName === 'coach-reply-queue') {
      // Sentence Coach replies (services/coach-replies.ts): checkpointed in D1; 'retry' = a
      // busy model, another delivery in a moment (the row stays pending).
      for (const message of batch.messages) {
        // Claude thread replies (services/claude-agent/thread-turn.ts): the watchdog of a reply started
        // inline, or a second go after a busy model. 'busy' = the runner still holds the lease.
        const turn = message.body as Partial<ClaudeTurnQueueMessage>;
        // ＋ Add tab → 🎯 Mini lesson (services/lesson-requests.ts): the row records a failure, so it is acked.
        const lessonRequest = message.body as Partial<LessonRequestQueueMessage>;
        if (lessonRequest.kind === 'lesson_request' && lessonRequest.jobId) {
          try {
            console.log('[Queue] lesson request', lessonRequest.jobId, await runLessonRequest(env, lessonRequest.jobId));
          } catch (err) {
            console.error('[Queue] lesson request crashed:', lessonRequest.jobId, err);
          }
          message.ack();
          continue;
        }
        if (turn.kind === 'claude_turn' && turn.messageId) {
          try {
            const outcome = await runThreadTurn(env, turn.messageId, { inline: false });
            console.log('[Queue] claude turn', turn.messageId, outcome);
            // Claude memory after a reply this delivery finished (the reply is out; never throws).
            if (outcome === 'done') rememberInBackground(env, { messageId: turn.messageId });
            if (outcome === 'busy') message.retry({ delaySeconds: 45 });
            else if (outcome === 'retry') message.retry({ delaySeconds: 10 });
            else message.ack();
          } catch (err) {
            console.error('[Queue] claude turn crashed:', turn.messageId, err);
            message.retry({ delaySeconds: 10 });
          }
          continue;
        }
        const { messageId, clarify } = message.body as CoachReplyMessage;
        try {
          const outcome = await runCoachReply(env, messageId, clarify === true ? { allowClarify: true } : {});
          console.log('[Queue] coach reply', messageId, outcome);
          // Claude memory: the Coach / Ask chat is a thread too (its summary; never throws).
          if (outcome === 'done') rememberInBackground(env, { messageId });
          if (outcome === 'retry') message.retry({ delaySeconds: 10 });
          else message.ack();
        } catch (err) {
          console.error('[Queue] coach reply crashed:', messageId, err);
          message.retry({ delaySeconds: 10 });
        }
      }
    } else if (queueName === 'audio-lesson-queue') {
      // Audio lessons: write → speak → render (services/audio-lessons/job.ts). The job
      // checkpoints in D1 and re-enqueues itself, so every message is acked.
      for (const message of batch.messages) {
        // Podcast episodes (docs/PODCASTS.md) ride this queue too: transcription jobs and their mini lessons.
        // 📺 Watch transcripts (docs/WATCH.md) ride it too: Gemini reads the video window by window.
        // Admin transcript timing checks (docs/PODCASTS.md "Checking the timing"): a podcast's / a video's lines re-transcribed.
        // 🎧 My audio (docs/REAL_VOICES.md): an uploaded file transcribed like a podcast episode.
        if (isUserAudioMessage(message.body)) {
          const m = message.body;
          try {
            console.log('[Queue] my audio', m.audioId, await runUserAudioJob(env, m.audioId));
            message.ack();
          } catch (err) {
            console.error('[Queue] my audio crashed:', m.audioId, err);
            message.retry({ delaySeconds: 60 });
          }
          continue;
        }
        // ✨ Make flashcards from a recording (docs/REAL_VOICES.md): one Claude call; the job row says how it ended.
        if (isRecordingCardsMessage(message.body)) {
          const m = message.body;
          try {
            console.log('[Queue] recording cards', m.jobId, await runRecordingCardsJob(env, m.jobId));
            message.ack();
          } catch (err) {
            console.error('[Queue] recording cards crashed:', m.jobId, err);
            message.retry({ delaySeconds: 30 });
          }
          continue;
        }
        // 🎧 Real voices (docs/REAL_VOICES.md): a ready podcast episode / Watch video indexed by word.
        if (isRealVoicesIndexMessage(message.body)) {
          const m = message.body;
          try {
            console.log('[Queue] real voices index', m.sourceKind, m.sourceId, JSON.stringify(await runRealVoicesIndex(env, m.sourceKind, m.sourceId)));
            message.ack();
          } catch (err) {
            console.error('[Queue] real voices index crashed:', m.sourceKind, m.sourceId, err);
            message.retry({ delaySeconds: 120 });
          }
          continue;
        }
        const timing = message.body as { kind?: string; checkId?: string };
        if (timing.kind === 'timing_check' && timing.checkId) {
          try {
            console.log('[Queue] timing check', timing.checkId, await runTimingCheckJob(env, timing.checkId));
            message.ack();
          } catch (err) {
            console.error('[Queue] timing check crashed:', timing.checkId, err);
            message.retry({ delaySeconds: 60 });
          }
          continue;
        }
        const watch = message.body as { kind?: string; videoId?: string };
        if (watch.kind === 'video_transcript' && watch.videoId) {
          try {
            console.log('[Queue] watch transcript', watch.videoId, await handleWatchQueueMessage(env, message.body as never));
            message.ack();
          } catch (err) {
            console.error('[Queue] watch transcript crashed:', watch.videoId, err);
            message.retry({ delaySeconds: 60 });
          }
          continue;
        }
        const podcast = message.body as { kind?: string; episodeId?: string };
        if (podcast.kind === 'podcast_episode' || podcast.kind === 'podcast_lesson') {
          try {
            console.log('[Queue] podcast', podcast.kind, podcast.episodeId, await handlePodcastQueueMessage(env, message.body as never));
            message.ack();
          } catch (err) {
            console.error('[Queue] podcast job crashed:', podcast.episodeId, err);
            message.retry({ delaySeconds: 60 });
          }
          continue;
        }
        const { lessonId, companion, rerender } = message.body as AudioLessonJobMessage & { companion?: boolean };
        try {
          // A ready story / sleep lesson in an older layout, re-rendered from its own file (services/audio-lessons/rerender.ts).
          if (rerender) {
            console.log('[Queue] audio lesson re-render', JSON.stringify(await rerenderAudioLesson(env, lessonId)));
            message.ack();
            continue;
          }
          // Its companion mini lesson (services/companion-lesson.ts): one Claude call + repairs; failures land on the row.
          if (companion) {
            console.log('[Queue] companion lesson', lessonId, await runCompanionJob(env, lessonId));
            message.ack();
            continue;
          }
          console.log('[Queue] audio lesson', lessonId, await runAudioLessonJob(env, lessonId));
          message.ack();
        } catch (err) {
          console.error('[Queue] audio lesson crashed:', lessonId, err);
          message.retry({ delaySeconds: 30 });
        }
      }
    } else if (queueName === 'tutor-notes-queue') {
      // Session-notes agent: a multi-round tool loop checkpointed in D1. The
      // job re-enqueues itself when it runs long, so one delivery stays short.
      for (const message of batch.messages) {
        const { jobId } = message.body as TutorNotesJobMessage;
        try {
          const outcome = await runTutorNotesJob(env, jobId);
          console.log('[Queue] tutor-notes job', jobId, outcome);
          message.ack();
        } catch (err) {
          // runTutorNotesJob records failures itself; this is a last resort.
          console.error('[Queue] tutor-notes job crashed:', jobId, err);
          message.retry();
        }
      }
    } else if (queueName === 'sentence-set-queue') {
      // Pre-generate a note's sentence set so study never waits on the AI
      for (const message of batch.messages) {
        // 🎧 Tone ear: one tone-mate group's sentence frames (services/tone-ear.ts, docs/TONES.md).
        if ((message.body as { kind?: string }).kind === 'tone_ear') {
          try {
            console.log('[Queue] tone ear', await runToneSentenceJob(env, message.body as unknown as ToneEarJobMessage));
          } catch (err) {
            console.error('[Queue] tone ear crashed', err);
          }
          message.ack();
          continue;
        }
        // 💬 Context mode: one card's conversation (services/context-scenes.ts).
        if ((message.body as { kind?: string }).kind === 'context_scene') {
          try {
            const scene = message.body as unknown as ContextSceneMessage;
            console.log('[Queue] context scene', scene.noteId, await runSceneJob(env, scene));
          } catch (err) {
            console.error('[Queue] context scene crashed', err);
          }
          message.ack();
          continue;
        }
        const { noteId, count, kind, sentenceId, force, round, reason, want, attempt: priorAttempt } = message.body as SentenceSetMessage;

        // Clip-only messages from before tts-queue existed: hand them over (docs/AUDIO.md).
        if (kind === 'clue_audio' || kind === 'note_audio' || kind === 'sentence_audio') {
          if (kind === 'sentence_audio' && sentenceId) await enqueueClip(env, { kind: 'sentence', id: sentenceId });
          else if (kind === 'clue_audio') await enqueueClip(env, { kind: 'clue', id: noteId }, { force });
          else await enqueueNoteClips(env, noteId);
          message.ack();
          continue;
        }
        void priorAttempt;

        try {
          const note = await db.getNoteByIdUnscoped(env.DB, noteId);
          if (!note) {
            console.log('[Queue] Sentence set: note gone, skipping', noteId);
            message.ack();
            continue;
          }

          // A listening card's top-up: ADD sentences after the set (the rows it has stay —
          // ids, clips, breakdowns), only while the note still has fewer than five natural ones.
          if (kind === 'top_up') {
            // Every row counts — the card's own sentence is one of them (migration 0154).
            const current = await db.getNoteSentences(env.DB, noteId);
            const total = current.length;
            // Contrived rows (written around a look-alike, shared/study/sentenceFocus.ts) never make "enough".
            const natural = naturalSentenceCount(current);
            // A listening one asked for simple ones runs while the note still has fewer than two simple ones.
            const simpleShort = want === 'simple' && (listenTopUpPlan(listenTopUpCounts(current, note.hanzi))?.want === 'simple');
            // A 'fresh' top-up (`round`) adds to any set (up to the cap); a listening one only below five natural (or simple ones short).
            if (round ? total >= SENTENCE_SET_MAX_TOTAL : !needsSentenceTopUp(natural) && !simpleShort) {
              await db.markSentenceSetJobDone(env.DB, noteId);
              message.ack();
              continue;
            }
            const learner = await sentenceLearnerContext(env.DB, noteId, note.hanzi);
            const generated = await generateSentenceSet(
              env.ANTHROPIC_API_KEY,
              {
                hanzi: note.hanzi,
                pinyin: note.pinyin,
                english: note.english,
                existing: current.map((s) => s.hanzi),
                bio: learner.bio,
                knownWords: learner.knownWords,
                structures: learner.structures,
                style: learner.style,
                ...(want === 'simple' ? { want: 'simple' as const } : {}),
              },
              round ? Math.max(1, Math.min(count ?? SENTENCE_TOPUP_MIN, SENTENCE_SET_MAX_TOTAL - total)) : count ?? topUpCount(natural),
              { fake: env.E2E_TEST_MODE === 'true', pinyin: pinyinSources(env) }
            );
            const known = new Set(current.map((s) => s.hanzi));
            const fresh = generated.filter((s) => !known.has(s.hanzi));
            const stored = await db.appendNoteSentences(
              env.DB,
              noteId,
              fresh.map((s) => ({
                hanzi: s.hanzi,
                pinyin: s.pinyin,
                translation: s.translation,
                audioUrl: null,
                focus: s.focus,
                focusNote: s.focusNote,
                structure: s.structure ?? null,
                pinyinChecked: SENTENCE_PINYIN_CHECK_VERSION,
                style: learner.style,
              }))
            );
            // The round's buffer is played within minutes: its clips go ahead of the backfill.
            // ("Or say a sentence" asks ahead of time and shows the English: its clips wait their turn.)
            await attachSentenceSetAudio(env, stored.filter((s) => !s.audio_url), round && reason !== 'production' ? 'interactive' : 'batch');
            await db.markSentenceSetJobDone(env.DB, noteId);
            console.log('[Queue] Sentence top-up done:', noteId, fresh.length, 'added', round ? '(round)' : '');
            await trackServer(
              'server.sentence_topup',
              { reason: reason ?? (round ? 'fresh' : 'listen'), added: fresh.length, structured: fresh.filter((s) => s.structure).length, ...(want ? { want } : {}) },
              { env, userId: learner.userId }
            ).catch(() => {});
            message.ack();
            continue;
          }

          // Someone may have generated it by hand between queueing and now (the card's own row isn't a set)
          const existing = await db.getNoteSentences(env.DB, noteId);
          if (existing.some((s) => !s.is_card)) {
            await db.markSentenceSetJobDone(env.DB, noteId);
            message.ack();
            continue;
          }

          const learner = await sentenceLearnerContext(env.DB, noteId, note.hanzi);
          const generated = await generateSentenceSet(
            env.ANTHROPIC_API_KEY,
            {
              hanzi: note.hanzi,
              pinyin: note.pinyin,
              english: note.english,
              existing: existing.map((s) => s.hanzi),
              bio: learner.bio,
              knownWords: learner.knownWords,
              structures: learner.structures,
              style: learner.style,
            },
            count,
            // No E2E stand-in for a note's first set: specs stub GET /api/notes/:id/sentences and expect the
            // device to have none (top-ups and the generate route use the stand-in).
            { pinyin: pinyinSources(env) }
          );

          const stored = await db.replaceNoteSentences(
            env.DB,
            noteId,
            generated.map((s) => ({
              hanzi: s.hanzi,
              pinyin: s.pinyin,
              translation: s.translation,
              audioUrl: null,
              focus: s.focus,
              focusNote: s.focusNote,
              structure: s.structure ?? null,
              pinyinChecked: SENTENCE_PINYIN_CHECK_VERSION,
              style: learner.style,
            }))
          );

          // Every clip through tts-queue at the shared MiniMax rate; the card's own
          // sentence too (often silent, and this job visits every note).
          await attachSentenceSetAudio(env, stored.filter((s) => !s.is_card), 'batch');
          await enqueueClip(env, { kind: 'clue', id: noteId });
          await db.markSentenceSetJobDone(env.DB, noteId);
          console.log('[Queue] Sentence set done:', noteId, stored.length, 'sentences');
          message.ack();
        } catch (err) {
          console.error('[Queue] Sentence set generation failed for note:', noteId, err);
          await db
            .markSentenceSetJobFailed(
              env.DB,
              noteId,
              err instanceof Error ? err.message : 'Unknown error'
            )
            .catch(() => {});
          // One retry (max_retries = 1), a few minutes later so a busy or
          // rate-limited model has cleared; after that the job row's attempt
          // count keeps it out of future prefetch sweeps (3 attempts).
          message.retry({ delaySeconds: 300 });
        }
      }
    } else {
      console.error('[Queue] Unknown queue:', queueName);
      // Ack all messages to avoid infinite retries
      for (const message of batch.messages) {
        message.ack();
      }
    }
}
