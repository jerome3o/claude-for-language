import { lazy, Suspense, useEffect, useRef } from 'react';
import { startAnalytics, track, trackScreen } from './services/analytics';
import { noteNotificationTap } from './services/chatNotifications';
import { BUILD_TIME } from './utils/appUpdates';
import { BrowserRouter, Navigate, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { NetworkProvider } from './contexts/NetworkContext';
import { ProtectedRoute, AdminRoute } from './components/ProtectedRoute';
import { Header } from './components/Header';
import { PlanPopup } from './components/plan/PlanPopup';
import { OfflineBanner } from './components/OfflineBanner';
import { FeedbackFAB } from './components/FeedbackFAB';
import { UnknownAddress } from './components/UnknownAddress';
import { FeedbackProvider } from './components/feedback/FeedbackProvider';
import { CallAlerts } from './components/calls/CallAlerts';
import { LessonBanner } from './components/lessons/LessonBanner';
import { ReaderRecapOffer } from './components/readerRecap/ReaderRecapOffer';
import { SignedOutBanner } from './components/auth/SignedOutBanner';
import { MovedBanner } from './components/MovedBanner';
import { TakeBackGuard } from './components/voice/TakeStop';
import { AccountGuards } from './components/auth/AccountGuards';
import { ExplorerProvider } from './components/explorer/ExplorerContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Loading } from './components/Loading';
import { LandingResolver } from './components/nav/LandingResolver';
import { nativeRouteAction } from './components/nav/nativeRoute';
// Eagerly loaded — these are the landing pages
import { HomePage } from './pages/HomePage';
import { SplashPage } from './pages/SplashPage';

// Lazy-loaded pages
const CalendarPage = lazy(() => import('./pages/CalendarPage').then(m => ({ default: m.CalendarPage })));
const DeckDetailPage = lazy(() => import('./pages/DeckDetailPage').then(m => ({ default: m.DeckDetailPage })));
const ClipsPage = lazy(() => import('./pages/ClipsPage').then(m => ({ default: m.ClipsPage })));
const MahjongPage = lazy(() => import('./pages/MahjongPage').then(m => ({ default: m.MahjongPage })));
// 🥽 VR (beta, docs/VR.md): three.js + the Chinese font live only in this chunk.
const VrPage = lazy(() => import('./vr/VrPage').then(m => ({ default: m.VrPage })));
const VrWorldsPage = lazy(() => import('./vr/worlds/WorldsPage').then(m => ({ default: m.WorldsPage })));
const VrWorldPage = lazy(() => import('./vr/worlds/WorldPage').then(m => ({ default: m.WorldPage })));
const ReaderRecapPage = lazy(() => import('./pages/ReaderRecapPage').then(m => ({ default: m.ReaderRecapPage })));
const StudyPage = lazy(() => import('./pages/StudyPage').then(m => ({ default: m.StudyPage })));
const HomeworkLibraryPage = lazy(() => import('./pages/tutor/HomeworkLibraryPage').then(m => ({ default: m.HomeworkLibraryPage })));
const HomeworkDraftPage = lazy(() => import('./pages/tutor/HomeworkDraftPage').then(m => ({ default: m.HomeworkDraftPage })));
const HomeworkPage = lazy(() => import('./pages/HomeworkPage').then(m => ({ default: m.HomeworkPage })));
const TutorNotesPage = lazy(() => import('./pages/TutorNotesPage').then(m => ({ default: m.TutorNotesPage })));
const PlanPage = lazy(() => import('./pages/PlanPage').then(m => ({ default: m.PlanPage })));
const UpNextPage = lazy(() => import('./pages/UpNextPage').then(m => ({ default: m.UpNextPage })));
const HeldCardsPage = lazy(() => import('./pages/HeldCardsPage').then(m => ({ default: m.HeldCardsPage })));
const StudentUpNextPage = lazy(() => import('./pages/tutor/StudentUpNextPage').then(m => ({ default: m.StudentUpNextPage })));
const TutorNotesPracticePage = lazy(() => import('./pages/TutorNotesPracticePage').then(m => ({ default: m.TutorNotesPracticePage })));
const HomeworkPassPage = lazy(() => import('./pages/HomeworkPassPage').then(m => ({ default: m.HomeworkPassPage })));
const GeneratePage = lazy(() => import('./pages/GeneratePage').then(m => ({ default: m.GeneratePage })));
const SentenceAnalysisPage = lazy(() => import('./pages/SentenceAnalysisPage').then(m => ({ default: m.SentenceAnalysisPage })));
const CoachEntry = lazy(() => import('./pages/CoachEntry').then(m => ({ default: m.CoachEntry })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then(m => ({ default: m.ProfilePage })));
const AdminPage = lazy(() => import('./pages/AdminPage').then(m => ({ default: m.AdminPage })));
const AdminAudioPage = lazy(() => import('./pages/AdminAudioPage').then(m => ({ default: m.AdminAudioPage })));
const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage').then(m => ({ default: m.ConnectionsPage })));
const ConnectionDetailPage = lazy(() => import('./pages/ConnectionDetailPage').then(m => ({ default: m.ConnectionDetailPage })));
const ChatRoute = lazy(() => import('./pages/ChatRoute').then(m => ({ default: m.ChatRoute })));
const StudentProgressPage = lazy(() => import('./pages/StudentProgressPage').then(m => ({ default: m.StudentProgressPage })));
const SessionNotesPage = lazy(() => import('./pages/tutor/SessionNotesPage').then(m => ({ default: m.SessionNotesPage })));
const StudentInsightsPage = lazy(() => import('./pages/tutor/StudentInsightsPage').then(m => ({ default: m.StudentInsightsPage })));
const StudentHistoryPage = lazy(() => import('./pages/tutor/StudentHistoryPage').then(m => ({ default: m.StudentHistoryPage })));
const StudentLessonAttemptsPage = lazy(() => import('./pages/LessonAttemptsPage').then(m => ({ default: m.StudentLessonAttemptsPage })));
const MyLessonAttemptsPage = lazy(() => import('./pages/LessonAttemptsPage').then(m => ({ default: m.MyLessonAttemptsPage })));
const ExerciseCataloguePage = lazy(() => import('./pages/editor/ExerciseCataloguePage').then(m => ({ default: m.ExerciseCataloguePage })));
const CatalogueTrialPage = lazy(() => import('./pages/editor/ExerciseCataloguePage').then(m => ({ default: m.CatalogueTrialPage })));
const RecordingsInboxPage = lazy(() => import('./pages/tutor/RecordingsInboxPage').then(m => ({ default: m.RecordingsInboxPage })));
const SharedDeckProgressPage = lazy(() => import('./pages/SharedDeckProgressPage').then(m => ({ default: m.SharedDeckProgressPage })));
const DayDetailPage = lazy(() => import('./pages/DayDetailPage').then(m => ({ default: m.DayDetailPage })));
const CardReviewDetailPage = lazy(() => import('./pages/CardReviewDetailPage').then(m => ({ default: m.CardReviewDetailPage })));
const MyProgressPage = lazy(() => import('./pages/MyProgressPage').then(m => ({ default: m.MyProgressPage })));
const MyDayDetailPage = lazy(() => import('./pages/MyDayDetailPage').then(m => ({ default: m.MyDayDetailPage })));
const MyCardReviewDetailPage = lazy(() => import('./pages/MyCardReviewDetailPage').then(m => ({ default: m.MyCardReviewDetailPage })));
const ReadersListPage = lazy(() => import('./pages/ReadersListPage').then(m => ({ default: m.ReadersListPage })));
const LessonNotesPage = lazy(() => import('./pages/LessonNotesPage').then(m => ({ default: m.LessonNotesPage })));
const StrokePracticePage = lazy(() => import('./pages/StrokePracticePage').then(m => ({ default: m.StrokePracticePage })));
const DatesGamePage = lazy(() => import('./pages/DatesGamePage').then(m => ({ default: m.DatesGamePage })));
const ToneEarPage = lazy(() => import('./pages/ToneEarPage').then(m => ({ default: m.ToneEarPage })));
const MisheardPage = lazy(() => import('./pages/MisheardPage').then(m => ({ default: m.MisheardPage })));
const GeographyPage = lazy(() => import('./pages/GeographyPage').then(m => ({ default: m.GeographyPage })));
const MiniLessonsPage = lazy(() => import('./pages/MiniLessonsPage').then(m => ({ default: m.MiniLessonsPage })));
const RevisionPoolPage = lazy(() => import('./pages/RevisionPoolPage').then(m => ({ default: m.RevisionPoolPage })));
const HomeworkStackPage = lazy(() => import('./pages/HomeworkStackPage').then(m => ({ default: m.HomeworkStackPage })));
const LessonReplayPage = lazy(() => import('./pages/LessonReplayPage').then(m => ({ default: m.LessonReplayPage })));
const StudentClaudeThreadPage = lazy(() => import('./pages/tutor/StudentClaudeThreadPage').then(m => ({ default: m.StudentClaudeThreadPage })));
const ClaudeThreadPage = lazy(() => import('./pages/ClaudeThreadPage').then(m => ({ default: m.ClaudeThreadPage })));
const AddPage = lazy(() => import('./pages/AddPage').then(m => ({ default: m.AddPage })));
const CoachChatRedirect = lazy(() => import('./pages/ClaudeThreadPage').then(m => ({ default: m.CoachChatRedirect })));
const ClaudeChatRecapPage = lazy(() => import('./pages/ClaudeChatRecapPage').then(m => ({ default: m.ClaudeChatRecapPage })));
const CoachQuickPage = lazy(() => import('./pages/CoachQuickPage').then(m => ({ default: m.CoachQuickPage })));
const CoachLessonPage = lazy(() => import('./pages/CoachLessonPage').then(m => ({ default: m.CoachLessonPage })));
const GenerateReaderPage = lazy(() => import('./pages/GenerateReaderPage').then(m => ({ default: m.GenerateReaderPage })));
const NewReaderPage = lazy(() => import('./pages/NewReaderPage').then(m => ({ default: m.NewReaderPage })));
const ReaderPage = lazy(() => import('./pages/ReaderPage').then(m => ({ default: m.ReaderPage })));
const ReaderEditorPage = lazy(() => import('./pages/editor/ReaderEditorPage').then(m => ({ default: m.ReaderEditorPage })));
const ReaderPrintPage = lazy(() => import('./pages/editor/ReaderPrintPage').then(m => ({ default: m.ReaderPrintPage })));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage').then(m => ({ default: m.SettingsPage })));
const SettingsCategoryPage = lazy(() => import('./pages/settings/SettingsCategoryPage').then(m => ({ default: m.SettingsCategoryPage })));
const SentenceCoveragePage = lazy(() => import('./pages/SentenceCoveragePage').then(m => ({ default: m.SentenceCoveragePage })));
const ConversationVoicesPage = lazy(() => import('./pages/ConversationVoicesPage').then(m => ({ default: m.ConversationVoicesPage })));
const SearchPage = lazy(() => import('./pages/SearchPage').then(m => ({ default: m.SearchPage })));
const DecksPage = lazy(() => import('./pages/DecksPage').then(m => ({ default: m.DecksPage })));
const FindCardPage = lazy(() => import('./pages/FindCardPage').then(m => ({ default: m.FindCardPage })));
const ChatsShell = lazy(() => import('./components/chats/ChatsShell').then(m => ({ default: m.ChatsShell })));
const ChatsIndex = lazy(() => import('./components/chats/ChatsShell').then(m => ({ default: m.ChatsIndex })));
const ChatsPage = lazy(() => import('./pages/ChatsPage').then(m => ({ default: m.ChatsPage })));
const MorePage = lazy(() => import('./pages/MorePage').then(m => ({ default: m.MorePage })));
const MoreGroupPage = lazy(() => import('./pages/more/MoreGroupPage').then(m => ({ default: m.MoreGroupPage })));
const DuplicateFinderPage = lazy(() => import('./pages/DuplicateFinderPage').then(m => ({ default: m.DuplicateFinderPage })));
const QuestsPage = lazy(() => import('./pages/QuestsPage').then(m => ({ default: m.QuestsPage })));
const QuestPlayPage = lazy(() => import('./pages/QuestPlayPage').then(m => ({ default: m.QuestPlayPage })));
const IdiomsPage = lazy(() => import('./pages/IdiomsPage').then(m => ({ default: m.IdiomsPage })));
const IdiomPage = lazy(() => import('./pages/IdiomPage').then(m => ({ default: m.IdiomPage })));
const WatchPage = lazy(() => import('./pages/WatchPage').then(m => ({ default: m.WatchPage })));
const WatchPlayerPage = lazy(() => import('./pages/WatchPlayerPage').then(m => ({ default: m.WatchPlayerPage })));
const MyAudioPage = lazy(() => import('./pages/MyAudioPage').then(m => ({ default: m.MyAudioPage })));
const RealVoicesSourcePage = lazy(() => import('./pages/RealVoicesSourcePage').then(m => ({ default: m.RealVoicesSourcePage })));
const WatchSharePage = lazy(() => import('./pages/WatchSharePage').then(m => ({ default: m.WatchSharePage })));
// 📱 Phone practice (docs/PHONE_PRACTICE.md): the simulated apps live only in these chunks.
const ConversationPage = lazy(() => import('./pages/ConversationPage').then(m => ({ default: m.ConversationPage })));
const InPersonPage = lazy(() => import('./pages/InPersonPage').then(m => ({ default: m.InPersonPage })));
const InPersonGamePage = lazy(() => import('./pages/InPersonGamePage').then(m => ({ default: m.InPersonGamePage })));
const PartyGamesPage = lazy(() => import('./pages/PartyGamesPage').then(m => ({ default: m.PartyGamesPage })));
const PartyRoomPage = lazy(() => import('./pages/PartyRoomPage').then(m => ({ default: m.PartyRoomPage })));
const ConversationHistoryPage = lazy(() => import('./pages/ConversationHistoryPage').then(m => ({ default: m.ConversationHistoryPage })));
const ConversationSessionPage = lazy(() => import('./pages/ConversationHistoryPage').then(m => ({ default: m.ConversationSessionPage })));
const PhonePracticePage = lazy(() => import('./pages/PhonePracticePage').then(m => ({ default: m.PhonePracticePage })));
const PhoneScenarioPage = lazy(() => import('./pages/PhoneScenarioPage').then(m => ({ default: m.PhoneScenarioPage })));
const MemeReviewPage = lazy(() => import('./pages/MemeReviewPage').then(m => ({ default: m.MemeReviewPage })));
const MemeIssuePage = lazy(() => import('./pages/MemeIssuePage').then(m => ({ default: m.MemeIssuePage })));
const PictureHuntsPage = lazy(() => import('./pages/PictureHuntsPage').then(m => ({ default: m.PictureHuntsPage })));
const NameItMakerPage = lazy(() => import('./pages/NameItMakerPage').then(m => ({ default: m.NameItMakerPage })));
const PictureHuntPlayPage = lazy(() => import('./pages/PictureHuntPlayPage').then(m => ({ default: m.PictureHuntPlayPage })));
const AudioLessonsPage = lazy(() => import('./pages/AudioLessonsPage').then(m => ({ default: m.AudioLessonsPage })));
const AudioLessonPlayerPage = lazy(() => import('./pages/AudioLessonPlayerPage').then(m => ({ default: m.AudioLessonPlayerPage })));
const LessonEditorPage = lazy(() => import('./pages/editor/LessonEditorPage').then(m => ({ default: m.LessonEditorPage })));
const LessonLibraryPage = lazy(() => import('./pages/editor/LessonLibraryPage').then(m => ({ default: m.LessonLibraryPage })));
const LibraryItemPage = lazy(() => import('./pages/editor/LibraryItemPage').then(m => ({ default: m.LibraryItemPage })));
const LessonTryPage = lazy(() => import('./pages/editor/LessonTryPage').then(m => ({ default: m.LessonTryPage })));
const DeckTryPage = lazy(() => import('./pages/DeckTryPage').then(m => ({ default: m.DeckTryPage })));
const LessonPrintPage = lazy(() => import('./pages/editor/LessonPrintPage').then(m => ({ default: m.LessonPrintPage })));
const JoinPage = lazy(() => import('./pages/invites/JoinPage').then(m => ({ default: m.JoinPage })));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then(m => ({ default: m.PrivacyPage })));
const LicencesPage = lazy(() => import('./pages/LicencesPage').then(m => ({ default: m.LicencesPage })));
const CardHubPage = lazy(() => import('./pages/CardHubPage').then(m => ({ default: m.CardHubPage })));
const ClaudeChatsPage = lazy(() => import('./pages/ClaudeChatsPage').then(m => ({ default: m.ClaudeChatsPage })));
const LessonBoardPage = lazy(() => import('./pages/LessonBoardPage').then(m => ({ default: m.LessonBoardPage })));
const MaterialsPage = lazy(() => import('./pages/MaterialsPage').then(m => ({ default: m.MaterialsPage })));
const MaterialViewerPage = lazy(() => import('./pages/MaterialsPage').then(m => ({ default: m.MaterialViewerPage })));
const CallsListPage = lazy(() => import('./pages/CallsListPage').then(m => ({ default: m.CallsListPage })));
const CallPage = lazy(() => import('./pages/CallPage').then(m => ({ default: m.CallPage })));
const CallReviewPage = lazy(() => import('./pages/CallReviewPage').then(m => ({ default: m.CallReviewPage })));
// 🧪 Group classes — experimental web-only prototype (docs/GROUP_CLASSES.md)
const GroupClassesPage = lazy(() => import('./pages/group/GroupClassesPage').then(m => ({ default: m.GroupClassesPage })));
const GroupClassPage = lazy(() => import('./pages/group/GroupClassPage').then(m => ({ default: m.GroupClassPage })));

// Preload the study page since it's the most-used route
const studyPagePreload = () => import('./pages/StudyPage');

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60, // 1 minute
      retry: 1,
    },
  },
});

function HomeOrSplash() {
  const { isAuthenticated, isLoading } = useAuth();

  // Preload the study page as soon as the user is authenticated
  if (isAuthenticated) {
    studyPagePreload();
  }

  if (isLoading) {
    return (
      <div className="container" style={{ textAlign: 'center', padding: '3rem' }}>
        <p>Loading...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <SplashPage />;
  }

  // `/` applies the "Start on" preference on the app's initial entry only
  // (see components/nav/LandingResolver); the Study tab always shows home.
  return (
    <>
      <Header />
      <LandingResolver>
        <HomePage />
      </LandingResolver>
    </>
  );
}

function LazyFallback() {
  return <Loading message="Loading page..." />;
}

/**
 * Lets the native Android shell navigate the SPA without a full page reload.
 * MainActivity dispatches a 'native-navigate' CustomEvent (detail = route)
 * when the widget/shortcut fires while the app is already loaded.
 */
function NativeNavigationListener() {
  const navigate = useNavigate();
  const location = useLocation();
  const here = useRef('');
  here.current = location.pathname + location.search;
  useEffect(() => {
    const handler = (e: Event) => {
      const route = (e as CustomEvent<string>).detail;
      // A study reminder / the widget never stacks a second Study and leaves a homework pass,
      // a reader… on screen (components/nav/nativeRoute.ts); chat links always open.
      if (typeof route === 'string' && route.startsWith('/') && nativeRouteAction(here.current, route) === 'navigate') {
        navigate(route);
      }
    };
    window.addEventListener('native-navigate', handler);
    return () => window.removeEventListener('native-navigate', handler);
  }, [navigate]);
  return null;
}

/**
 * Usage analytics (docs/ANALYTICS.md): one hook on the router records every
 * screen change (screen views with time on screen).
 */
function AnalyticsListener() {
  const location = useLocation();
  useEffect(() => {
    startAnalytics();
    // A new app version is running (the previous launch had another build): app.update_applied.
    try {
      const last = localStorage.getItem('analytics-last-build');
      if (last !== BUILD_TIME) {
        if (last) track('app.update_applied');
        localStorage.setItem('analytics-last-build', BUILD_TIME);
      }
    } catch {
      // private mode
    }
    // Opened from a notification (public/push-sw.js adds ?notif=<kind>): record it, then drop the marker.
    try {
      const url = new URL(window.location.href);
      const kind = url.searchParams.get('notif');
      if (kind) {
        track('notification.tapped', { kind });
        if (kind === 'chat_message' || kind === 'chat_correction') noteNotificationTap(url.pathname, 0); // the tap started the app
        url.searchParams.delete('notif');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // never
    }
  }, []);
  useEffect(() => {
    trackScreen(location.pathname);
  }, [location.pathname]);
  return null;
}

/**
 * 🌍 /maps inside the app (an in-app link, or Pages handing an unknown /maps/<x> to the app): load the public page
 * itself. Once only — `?mq=1` marks the hop, so a misconfigured server can never loop.
 */
function MapQuizRedirect() {
  const location = useLocation();
  const looped = new URLSearchParams(location.search).has('mq');
  useEffect(() => {
    if (looped) return;
    const known = /^\/maps(\/(china|india|usa|brazil|russia))?\/?$/.test(location.pathname);
    window.location.replace(`${known ? location.pathname.replace(/\/$/, '') || '/maps' : '/maps'}?mq=1`);
  }, [looped, location.pathname]);
  return looped ? <p style={{ padding: 16 }}><a href="/maps">Open the Map Quiz</a></p> : <LazyFallback />;
}

/** 🌍 Name It is its own page (name-it.html, docs/NAME_IT.md): when the app is handed its address, load the page — once. */
function NameItRedirect() {
  const { pathname, search } = useLocation();
  const looped = new URLSearchParams(search).has('ni');
  const id = /^\/name-it\/([a-zA-Z0-9]{1,64})\/?$/.exec(pathname)?.[1];
  const to = `/name-it${id ? `?g=${id}` : ''}`;
  useEffect(() => {
    if (!looped) window.location.replace(`${to}${id ? '&' : '?'}ni=1`);
  }, [looped, to, id]);
  return looped ? <p style={{ padding: 16 }}><a href={to}>Open Name It</a></p> : <LazyFallback />;
}

/** A chat that couldn't be drawn says so in its place; the next chat starts afresh (the frame around them stays). */
function ChatOrError() {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary key={pathname} fallbackTitle="Chat couldn't load">
      <ChatRoute />
    </ErrorBoundary>
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<LazyFallback />}>
    <Routes>
      <Route path="/" element={<HomeOrSplash />} />
      {/* Public: the invite landing page works before sign-in and has no Header. */}
      <Route path="/join/:token" element={<JoinPage />} />
      {/* Public: the privacy policy (Google Play listing of the Lab app links here). */}
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/about/licences" element={<LicencesPage />} />
      {/* 🌍 Map quiz (docs/MAP_QUIZ.md) is its own page (maps.html), not the app: an app link to it reloads there. */}
      <Route path="/maps" element={<MapQuizRedirect />} />
      <Route path="/maps/*" element={<MapQuizRedirect />} />
      <Route path="/name-it" element={<NameItRedirect />} />
      <Route path="/name-it/*" element={<NameItRedirect />} />
      {/* Bottom tab bar destinations: Chats (every conversation) and More. Decks (deck list + card
          search) left the bar for More's first row; /decks is unchanged. */}
      {/* Every chat in one frame (components/chats/ChatsShell.tsx, docs/CHAT.md "Desktop"): on a wide window the
          list stays beside the open chat; on a phone each route is its own screen, as ever. */}
      <Route element={<ProtectedRoute><ChatsShell /></ProtectedRoute>}>
        <Route path="/chats" element={<ChatsIndex phone={<><Header /><ChatsPage /></>} />} />
        <Route path="/connections/:relId/chat/:convId" element={<ChatOrError />} />
        {/* The one chat with that person (docs/CHAT.md "One chat per pair") */}
        <Route path="/connections/:relId/chat" element={<ChatOrError />} />
        <Route path="/chats/claude/:id" element={<ClaudeThreadPage />} />
      </Route>
      <Route
        path="/decks"
        element={
          <ProtectedRoute>
            <Header />
            <DecksPage />
          </ProtectedRoute>
        }
      />
      {/* "Find a card" — the 🔍 bar at the bottom of Home (docs/STUDY_SESSION.md "Find a card"). */}
      <Route path="/find" element={<ProtectedRoute><Header /><FindCardPage /></ProtectedRoute>} />
      <Route
        path="/more"
        element={
          <ProtectedRoute>
            <Header />
            <MorePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/more/:group"
        element={
          <ProtectedRoute>
            <Header />
            <MoreGroupPage />
          </ProtectedRoute>
        }
      />
      {/* "Try it": a deck / library lesson as the student sees it, nothing recorded (immersive). */}
      <Route path="/decks/:id/try" element={<ProtectedRoute><DeckTryPage /></ProtectedRoute>} />
      <Route path="/library/:id/try" element={<ProtectedRoute><LessonTryPage /></ProtectedRoute>} />
      <Route
        path="/decks/:id"
        element={
          <ProtectedRoute>
            <Header />
            <ErrorBoundary fallbackTitle="Couldn't load this deck">
              <DeckDetailPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      <Route
        path="/study"
        element={
          <ProtectedRoute>
            <Header />
            <ErrorBoundary fallbackTitle="Study session interrupted">
              <StudyPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      <Route
        path="/generate"
        element={
          <ProtectedRoute>
            <Header />
            <GeneratePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/analyze"
        element={
          <ProtectedRoute>
            <Header />
            <SentenceAnalysisPage />
          </ProtectedRoute>
        }
      />
      {/* The Coach lives in the Chats tab (its bottom box): /coach redirects there or to a Claude thread
          ("Open in Coach" from a chat message included) — there is no Coach page (pages/CoachEntry.tsx). */}
      <Route
        path="/coach"
        element={
          <ProtectedRoute>
            <CoachEntry />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <AdminRoute>
            <Header />
            <AdminPage />
          </AdminRoute>
        }
      />
      <Route
        path="/admin/audio"
        element={
          <AdminRoute>
            <Header />
            <AdminAudioPage />
          </AdminRoute>
        }
      />
      <Route
        path="/progress"
        element={
          <ProtectedRoute>
            <Header />
            <MyProgressPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/progress/day/:date"
        element={
          <ProtectedRoute>
            <Header />
            <MyDayDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/progress/day/:date/card/:cardId"
        element={
          <ProtectedRoute>
            <Header />
            <MyCardReviewDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections"
        element={
          <ProtectedRoute>
            <Header />
            <ConnectionsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections/:relId"
        element={
          <ProtectedRoute>
            <Header />
            <ConnectionDetailPage />
          </ProtectedRoute>
        }
      />
      <Route path="/connections/:relId/cards/:noteId" element={<ProtectedRoute><Header /><CardHubPage /></ProtectedRoute>} />
      <Route path="/connections/:relId/claude-chats" element={<ProtectedRoute><Header /><ClaudeChatsPage /></ProtectedRoute>} />
      <Route path="/connections/:relId/claude/:threadId" element={<ProtectedRoute><StudentClaudeThreadPage /></ProtectedRoute>} />
      <Route path="/connections/:relId/board" element={<ProtectedRoute><Header /><LessonBoardPage /></ProtectedRoute>} />
      <Route path="/connections/:relId/lesson-attempts" element={<ProtectedRoute><Header /><StudentLessonAttemptsPage /></ProtectedRoute>} />
      <Route path="/connections/:relId/lesson-attempts/:attemptId" element={<ProtectedRoute><Header /><StudentLessonAttemptsPage /></ProtectedRoute>} />
      <Route path="/cards/held" element={<ProtectedRoute><Header /><HeldCardsPage /></ProtectedRoute>} />
      <Route path="/cards/:noteId" element={<ProtectedRoute><Header /><CardHubPage /></ProtectedRoute>} />
      <Route path="/claude-chats" element={<ProtectedRoute><Header /><ClaudeChatsPage /></ProtectedRoute>} />
      {/* 🗓️ The calendar shared with a tutor / student (docs/CALENDAR.md) */}
      <Route path="/calendar" element={<ProtectedRoute><Header /><CalendarPage /></ProtectedRoute>} />
      <Route path="/calendar/:relId" element={<ProtectedRoute><Header /><CalendarPage /></ProtectedRoute>} />
      <Route path="/calls" element={<ProtectedRoute><Header /><CallsListPage /></ProtectedRoute>} />
      <Route path="/materials" element={<ProtectedRoute><Header /><MaterialsPage /></ProtectedRoute>} />
      <Route path="/materials/:id" element={<ProtectedRoute><Header /><MaterialViewerPage /></ProtectedRoute>} />
      <Route path="/calls/:id" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't open the call"><CallPage /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/calls/:id/review" element={<ProtectedRoute><Header /><CallReviewPage /></ProtectedRoute>} />
      <Route path="/group-classes" element={<ProtectedRoute><Header /><GroupClassesPage /></ProtectedRoute>} />
      <Route path="/group-class/:id" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't open the class"><GroupClassPage /></ErrorBoundary></ProtectedRoute>} />
      <Route
        path="/connections/:relId/progress"
        element={
          <ProtectedRoute>
            <Header />
            <StudentProgressPage />
          </ProtectedRoute>
        }
      />
      <Route path="/connections/:relId/homework" element={<ProtectedRoute><Header /><HomeworkLibraryPage /></ProtectedRoute>} />
      <Route path="/connections/:relId/homework/:jobId" element={<ProtectedRoute><Header /><HomeworkDraftPage /></ProtectedRoute>} />
      <Route path="/homework-library" element={<ProtectedRoute><Header /><HomeworkLibraryPage /></ProtectedRoute>} />
      <Route
        path="/connections/:relId/session-notes"
        element={
          <ProtectedRoute>
            <Header />
            <SessionNotesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections/:relId/insights"
        element={
          <ProtectedRoute>
            <Header />
            <StudentInsightsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections/:relId/history"
        element={
          <ProtectedRoute>
            <Header />
            <StudentHistoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections/:relId/recordings"
        element={
          <ProtectedRoute>
            <Header />
            <RecordingsInboxPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections/:relId/progress/day/:date"
        element={
          <ProtectedRoute>
            <Header />
            <DayDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections/:relId/progress/day/:date/card/:cardId"
        element={
          <ProtectedRoute>
            <Header />
            <CardReviewDetailPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections/:relId/shared-decks/:sharedDeckId/progress"
        element={
          <ProtectedRoute>
            <Header />
            <SharedDeckProgressPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/connections/:relId/student-shared-decks/:studentSharedDeckId/progress"
        element={
          <ProtectedRoute>
            <Header />
            <SharedDeckProgressPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/search"
        element={
          <ProtectedRoute>
            <Header />
            <SearchPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <Header />
            <SettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/:category"
        element={
          <ProtectedRoute>
            <Header />
            <SettingsCategoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <Header />
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/sentences"
        element={
          <ProtectedRoute>
            <Header />
            <SentenceCoveragePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/voices"
        element={
          <ProtectedRoute>
            <Header />
            <ConversationVoicesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/lessons"
        element={
          <ProtectedRoute>
            <Header />
            <MiniLessonsPage />
          </ProtectedRoute>
        }
      />
      <Route path="/homework" element={<ProtectedRoute><Header /><HomeworkPage /></ProtectedRoute>} />
      <Route path="/tutor-notes" element={<ProtectedRoute><Header /><TutorNotesPage /></ProtectedRoute>} />
      <Route path="/plan" element={<ProtectedRoute><Header /><PlanPage /></ProtectedRoute>} />
      <Route path="/up-next" element={<ProtectedRoute><Header /><UpNextPage /></ProtectedRoute>} />
      <Route path="/connections/:relId/up-next" element={<ProtectedRoute><Header /><StudentUpNextPage /></ProtectedRoute>} />
      <Route
        path="/tutor-notes/practice"
        element={
          <ProtectedRoute>
            <Header />
            <ErrorBoundary fallbackTitle="Practice interrupted">
              <TutorNotesPracticePage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      <Route
        path="/homework/:id"
        element={
          <ProtectedRoute>
            <Header />
            <ErrorBoundary fallbackTitle="Homework interrupted">
              <HomeworkPassPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      <Route
        path="/lesson-notes"
        element={
          <ProtectedRoute>
            <Header />
            <LessonNotesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/readers"
        element={
          <ProtectedRoute>
            <Header />
            <ReadersListPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/readers/generate"
        element={
          <ProtectedRoute>
            <Header />
            <GenerateReaderPage />
          </ProtectedRoute>
        }
      />
      <Route path="/readers/new/edit" element={<ProtectedRoute><Header /><NewReaderPage /></ProtectedRoute>} />
      <Route
        path="/readers/:id/edit"
        element={
          <ProtectedRoute>
            <ErrorBoundary fallbackTitle="Couldn't load the editor"><ReaderEditorPage /></ErrorBoundary>
          </ProtectedRoute>
        }
      />
      <Route path="/readers/:id/print" element={<ProtectedRoute><ReaderPrintPage /></ProtectedRoute>} />
      <Route path="/readers/:id/recap" element={<ProtectedRoute><ReaderRecapPage /></ProtectedRoute>} />
      <Route
        path="/readers/:id"
        element={
          <ProtectedRoute>
            <ReaderPage />
          </ProtectedRoute>
        }
      />
      <Route path="/practice/strokes" element={<ProtectedRoute><Header /><StrokePracticePage /></ProtectedRoute>} />
      {/* 📅 Dates by ear (docs/DATES_GAME.md): a timed listening round — immersive, its own chrome. */}
      <Route path="/practice/dates" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load Dates by ear"><DatesGamePage /></ErrorBoundary></ProtectedRoute>} />
      {/* 🎧 Tone ear (docs/TONES.md): quick-fire tone listening from his own words — immersive, its own chrome. */}
      <Route path="/practice/tones" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load Tone ear"><ToneEarPage /></ErrorBoundary></ProtectedRoute>} />
      {/* 🗺️ China map (docs/GEOGRAPHY.md): name the provinces, then each province's cities — immersive, its own chrome. */}
      <Route path="/practice/tones/misheard" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load Things you misheard"><MisheardPage /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/practice/geography" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load the China map"><GeographyPage /></ErrorBoundary></ProtectedRoute>} />
      <Route
        path="/quests"
        element={
          <ProtectedRoute>
            <Header />
            <QuestsPage />
          </ProtectedRoute>
        }
      />
      <Route path="/idioms" element={<ProtectedRoute><Header /><IdiomsPage /></ProtectedRoute>} />
      <Route
        path="/idioms/:hanzi"
        element={
          <ProtectedRoute>
            <Header />
            <ErrorBoundary fallbackTitle="Couldn't load this idiom">
              <IdiomPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      {/* 🥽 VR (beta, docs/VR.md): a WebXR room (flat 3D preview without a headset) — immersive, its own chrome. */}
      <Route path="/vr" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load VR"><VrPage /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/vr/worlds" element={<ProtectedRoute><VrWorldsPage /></ProtectedRoute>} />
      <Route path="/vr/worlds/:id" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load this world"><VrWorldPage /></ErrorBoundary></ProtectedRoute>} />
      {/* 🎬 Clips (experimental, docs/CLIPS.md): the vertical feed — immersive, its own chrome. */}
      <Route path="/clips" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load clips"><ClipsPage /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/clips/:id" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load clips"><ClipsPage /></ErrorBoundary></ProtectedRoute>} />
      {/* 📺 Watch (docs/WATCH.md): my videos + add one; the share target; the player (immersive, its own chrome). */}
      <Route path="/watch" element={<ProtectedRoute><Header /><WatchPage /></ProtectedRoute>} />
      <Route path="/watch/share" element={<ProtectedRoute><Header /><WatchSharePage /></ProtectedRoute>} />
      <Route path="/my-audio" element={<ProtectedRoute><Header /><MyAudioPage /></ProtectedRoute>} />
      <Route path="/real-voices/source" element={<ProtectedRoute><Header /><RealVoicesSourcePage /></ProtectedRoute>} />
      <Route path="/watch/:id" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load this video"><WatchPlayerPage /></ErrorBoundary></ProtectedRoute>} />
      {/* 📱 Phone practice (docs/PHONE_PRACTICE.md): the task list, and one task on the simulated phone (immersive, its own chrome). */}
      {/* 💬 Conversation helper (beta, docs/CONVERSATION_HELPER.md): the live screen (immersive, dark), past conversations. */}
      <Route path="/conversation" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't start the conversation helper"><ConversationPage /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/conversation/history" element={<ProtectedRoute><Header /><ConversationHistoryPage /></ProtectedRoute>} />
      <Route path="/conversation/history/:id" element={<ProtectedRoute><Header /><ConversationSessionPage /></ProtectedRoute>} />
      {/* 🤝 Games in person (docs/IN_PERSON_GAMES.md): pick a game + past games; one game (immersive). The guest's page is play.html (/play). */}
      <Route path="/mahjong" element={<ProtectedRoute><Header /><ErrorBoundary fallbackTitle="Couldn't open mahjong"><MahjongPage /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/in-person" element={<ProtectedRoute><Header /><InPersonPage /></ProtectedRoute>} />
      <Route path="/in-person/:id" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't open the game"><InPersonGamePage /></ErrorBoundary></ProtectedRoute>} />
      {/* 🎉 Party games with family who speak no Chinese (docs/PARTY_GAMES.md): start; one party (immersive). The family's page is party.html (/party). */}
      <Route path="/party-games" element={<ProtectedRoute><Header /><ErrorBoundary fallbackTitle="Couldn't open the party games"><PartyGamesPage /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/party-games/:id" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't open the party"><PartyRoomPage /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/phone" element={<ProtectedRoute><Header /><PhonePracticePage /></ProtectedRoute>} />
      <Route path="/phone/:id" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load this task"><PhoneScenarioPage /></ErrorBoundary></ProtectedRoute>} />
      {/* 梗 Meme review (prototype, docs/MEME_REVIEW.md): one issue a month. */}
      <Route path="/meme-review" element={<ProtectedRoute><Header /><MemeReviewPage /></ProtectedRoute>} />
      <Route
        path="/meme-review/:month"
        element={
          <ProtectedRoute>
            <Header />
            <ErrorBoundary fallbackTitle="Couldn't load this issue">
              <MemeIssuePage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      <Route
        path="/picture-hunt"
        element={
          <ProtectedRoute>
            <Header />
            <PictureHuntsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/audio-lessons"
        element={
          <ProtectedRoute>
            <Header />
            <AudioLessonsPage />
          </ProtectedRoute>
        }
      />
      {/* No <Header /> — the player is a full-screen (dark) page: it is listened to in bed. */}
      <Route
        path="/audio-lessons/:id"
        element={
          <ProtectedRoute>
            <ErrorBoundary fallbackTitle="Couldn't load this audio lesson">
              <AudioLessonPlayerPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      {/* 🌍 Name It: this picture as a public game for friends (docs/NAME_IT.md). */}
      <Route
        path="/picture-hunt/:id/game"
        element={
          <ProtectedRoute>
            <Header />
            <ErrorBoundary fallbackTitle="Couldn't load this game">
              <NameItMakerPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      {/* No <Header /> — a picture hunt takes over the whole screen while it is open. */}
      <Route
        path="/picture-hunt/:id"
        element={
          <ProtectedRoute>
            <ErrorBoundary fallbackTitle="Couldn't load this picture hunt">
              <PictureHuntPlayPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      {/* No <Header /> — a quest takes over the whole screen while it is open. */}
      <Route
        path="/quests/:id"
        element={
          <ProtectedRoute>
            <ErrorBoundary fallbackTitle="Couldn't load this quest">
              <QuestPlayPage />
            </ErrorBoundary>
          </ProtectedRoute>
        }
      />
      {/* Lesson library + editor. The editor and print view have their own chrome (no <Header />). */}
      <Route path="/library" element={<ProtectedRoute><Header /><LessonLibraryPage /></ProtectedRoute>} />
      <Route path="/library/catalogue" element={<ProtectedRoute><Header /><ExerciseCataloguePage /></ProtectedRoute>} />
      <Route path="/library/catalogue/:sampleId" element={<ProtectedRoute><CatalogueTrialPage /></ProtectedRoute>} />
      <Route path="/lesson-attempts" element={<ProtectedRoute><Header /><MyLessonAttemptsPage /></ProtectedRoute>} />
      <Route path="/lesson-attempts/:attemptId" element={<ProtectedRoute><Header /><MyLessonAttemptsPage /></ProtectedRoute>} />
      <Route path="/library/:id" element={<ProtectedRoute><Header /><LibraryItemPage /></ProtectedRoute>} />
      <Route path="/library/:id/edit" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load the editor"><LessonEditorPage target="library" /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/library/:id/print" element={<ProtectedRoute><LessonPrintPage target="library" /></ProtectedRoute>} />
      <Route path="/lessons/:id/edit" element={<ProtectedRoute><ErrorBoundary fallbackTitle="Couldn't load the editor"><LessonEditorPage target="lesson" /></ErrorBoundary></ProtectedRoute>} />
      <Route path="/lessons/:id/print" element={<ProtectedRoute><LessonPrintPage target="lesson" /></ProtectedRoute>} />
      <Route path="/lessons/:id/play" element={<ProtectedRoute><LessonReplayPage /></ProtectedRoute>} />
      <Route path="/revision" element={<ProtectedRoute><RevisionPoolPage /></ProtectedRoute>} />
      <Route path="/homework-stack" element={<ProtectedRoute><HomeworkStackPage /></ProtectedRoute>} />
      {/* ⚡ Quick check (beta, docs/CHAT.md): the Coach's Jev-only mode. */}
      <Route path="/coach/quick" element={<ProtectedRoute><CoachQuickPage /></ProtectedRoute>} />
      <Route path="/coach/:conversationId/lesson/:messageId" element={<ProtectedRoute><CoachLessonPage /></ProtectedRoute>} />
      {/* Claude threads (docs/CHAT.md "Claude thread view"): every chat with Claude, one screen. The
          Coach's "💬 Ask Claude" chats were /coach/chat/:id — the same rows, redirected. */}
      {/* The learner's ＋ Add tab (docs/ADD_TAB.md). The old ✦ Claude tab (/claude) → the Chats tab's Claude box. */}
      <Route path="/add" element={<ProtectedRoute><Header /><AddPage /></ProtectedRoute>} />
      <Route path="/claude" element={<Navigate to="/chats?compose=1" replace />} />
      <Route path="/chats/claude/:id/recap" element={<ProtectedRoute><ClaudeChatRecapPage /></ProtectedRoute>} />
      <Route path="/coach/chat/:id" element={<ProtectedRoute><CoachChatRedirect /></ProtectedRoute>} />
      <Route path="/coach/chat/:id/recap" element={<ProtectedRoute><ClaudeChatRecapPage /></ProtectedRoute>} />
      <Route
        path="/duplicate-finder"
        element={
          <ProtectedRoute>
            <Header />
            <DuplicateFinderPage />
          </ProtectedRoute>
        }
      />
      {/* Never a blank screen: an address made after this copy of the app was saved, or a mistyped one. */}
      <Route path="*" element={<UnknownAddress />} />
    </Routes>
    </Suspense>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <NetworkProvider>
          <BrowserRouter>
            <ExplorerProvider>
              <FeedbackProvider>
                <NativeNavigationListener />
                <AnalyticsListener />
                {/* Back stops a recording voice take instead of leaving (docs/STUDY_SESSION.md "While a take is recording"). */}
                <TakeBackGuard />
                {/* In the page flow above everything (normal pages); a fixed pill on full-screen ones. */}
                <SignedOutBanner />
                {/* Old web address only: "The app has moved", its button live once everything has uploaded. */}
                <MovedBanner />
                {/* "📞 Lesson with <name> now · Join" around a scheduled lesson (docs/VIDEO_CALLS.md "Scheduled lessons"). */}
                <LessonBanner />
                <AppRoutes />
                <PlanPopup />
                <OfflineBanner />
                <FeedbackFAB />
                <CallAlerts />
                <ReaderRecapOffer />
                <AccountGuards />
              </FeedbackProvider>
            </ExplorerProvider>
          </BrowserRouter>
        </NetworkProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
