/**
 * /calls/:id — the live video call (experimental). Pre-join preview → the
 * call (video, whiteboard, chat, screen share, recording) → "call ended"
 * with the upload status and a link to the transcript. Logic lives in
 * hooks/useCall.ts.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../contexts/AuthContext';
import { getCall } from '../api/calls';
import { track, trackError } from '../services/analytics';
import { ACTIVITY_CATALOGUE, DIRECTIONS_ACTIVITY_PREFIX, NUMBERS_DEFAULT_LEVEL, REVIEW_ACTIVITY_ID, findActivity, type PreparedActivity } from '@shared/call-activities';
import { useCall, canShareScreen } from '../hooks/useCall';
import { CallRecorder } from '../services/calls/recorder';
import { markRejoin, setCallReloadHandler, takeRejoin } from '../services/calls/callReload';
import { checkForUpdateNow, isUpdatePending, onUpdatePending } from '../utils/appUpdates';
import { Whiteboard } from '../components/calls/Whiteboard';
import { TextBoard } from '../components/calls/TextBoard';
import { AnnotationLayer, type AnnotTool } from '../components/calls/AnnotationLayer';
import { annotationPipSupported, openAnnotationPip, type AnnotationPip } from '../services/calls/annotationPip';
import { useDesktopOverlay } from '../services/calls/desktopOverlay';
import { ANNOT_COLORS, defaultAnnotColor, myShareTile, myShareHint, shareAudioNote, theirShareSoundLabel, HIDE_MY_SHARE_LABEL, ANNOT_PIP_LABEL, ANNOT_PIP_HINT, DRAW_ON_MY_SHARE_LABEL, canControlTimer, callSoundsLabel, TIMER_UP_LABEL, TIMER_BUTTON_LABEL } from '@shared/calls';
import { loadCallSounds, playChime, saveCallSounds } from '../services/calls/callSounds';
import { loadCallPopups, saveCallPopups, useCallWordPopups } from '../hooks/useCallWordPopups';
import { loadChineseOnly, roundKey, saveChineseOnly, useGameEnglishCheck } from '../hooks/useGameEnglishCheck';
import { CallWordPopup } from '../components/calls/CallWordPopup';
import { callPopupsLabel } from '@shared/conversation';
import { CallTimerPill } from '../components/calls/CallTimerPill';
import { LESSON_PLAN_MENU_LABEL, lessonPlanFreshlyDone, noiseFallbackNote } from '@shared/calls';
import { LessonPlanBoundary, LessonPlanChip, LessonPlanPanel } from '../components/calls/CallLessonPlan';
import {
  arrangeTiles,
  boardButton,
  boardOnStage as isBoardOnStage,
  formatOffset,
  initialLinkHealth,
  shareStoppedNote,
  STOP_THEIR_SHARE_LABEL,
  applyView,
  keepJustShared,
  theirLastView,
  type TheirLastView,
  bringLabel,
  inviteText,
  ownViewHint,
  sameViewHint,
  shouldSendView,
  theyLookAroundText,
  viewChipLabel,
  viewOf,
  viewStep,
  OWN_VIEW_LABEL,
  SAME_VIEW_LABEL,
  type SharedView,
  type StageView,
  type ViewMode,
  layoutReducer,
  layoutShortcut,
  PRESETS,
  sanitizeLayout,
  tileStatus,
  type CallChatMessage,
  type CallLayout,
  type LayoutAction,
  type TileId,
  type VideoSize,
} from '@shared/calls';
import { CallTiles, type TileSpec } from '../components/calls/CallTiles';
import { CallAudio, CallVideo } from '../components/calls/CallVideo';
import { SharingCard } from '../components/calls/SharingCard';
import { MediaProblemCard } from '../components/calls/MediaProblemCard';
import { DevicesSheet } from '../components/calls/DevicesSheet';
import { MaterialTile } from '../components/calls/MaterialTile';
import { PresentMaterialSheet } from '../components/calls/PresentMaterialSheet';
import { GuestAppInvites, GuestInviteSheet, GuestLobbyPrompt } from '../components/calls/GuestInviteSheet';
import { ActivityTile } from '../components/calls/activities/ActivityTile';
import { ActivityPickerSheet } from '../components/calls/activities/ActivityPickerSheet';
import { useGameBests } from '../hooks/useGameBests';
import { useGameHistory } from '../hooks/useGameHistory';
import { usePreparedActivities } from '../hooks/usePreparedActivities';
import './CallPage.css';

function Initials({ name }: { name: string }) {
  const letters = name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
  return <div className="call-initials" aria-hidden="true">{letters}</div>;
}

function useElapsed(startedAt: number | null, live: boolean): string {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);
  return startedAt ? formatOffset(now - startedAt) : '0:00';
}

function ChatPanel({ messages, myUserId, onSend }: { messages: CallChatMessage[]; myUserId: string; onSend: (text: string) => boolean }) {
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onSend(text)) setText('');
  };
  return (
    <div className="call-chat">
      <div className="call-chat-list" ref={listRef}>
        {messages.length === 0 && <p className="call-chat-empty">Type a word or sentence here — it’s saved with the call and goes into the lesson notes.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`call-chat-msg${m.user_id === myUserId ? ' mine' : ''}`}>
            {m.user_id !== myUserId && <span className="call-chat-name">{m.name}</span>}
            <span className="call-chat-text" lang="zh">{m.text}</span>
          </div>
        ))}
      </div>
      <form className="call-chat-form" onSubmit={submit}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message…" lang="zh" aria-label="Chat message" data-testid="call-chat-input" />
        <button type="submit" className="btn btn-primary" disabled={!text.trim()}>Send</button>
      </form>
    </div>
  );
}

/** The last layout, per user on this device. */
function layoutKey(userId: string): string {
  return `call-layout-v1:${userId}`;
}

function loadLayout(userId: string): CallLayout {
  try {
    return sanitizeLayout(JSON.parse(localStorage.getItem(layoutKey(userId)) || 'null'));
  } catch {
    return sanitizeLayout(null);
  }
}

/** "Same view" or "My own view", per call on this device (a reload keeps it). */
function viewModeKey(callId: string): string {
  return `call-view-mode:${callId}`;
}

function loadViewMode(callId: string): ViewMode {
  try {
    return localStorage.getItem(viewModeKey(callId)) === 'own' ? 'own' : 'same';
  } catch {
    return 'same';
  }
}

/** How long Join waits for a new version that is still downloading before it lets you in anyway (ms). */
const PREJOIN_UPDATE_WAIT_MS = 15000;
/** Changes of my stage go out at most this often (dragging the split's divider); the last one always goes. */
const VIEW_SEND_MS = 120;

function isTyping(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null;
  return !!e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT' || e.isContentEditable);
}

export function CallPage() {
  const { id } = useParams<{ id: string }>();
  const callId = id!;
  const { user } = useAuth();
  const navigate = useNavigate();
  const callQuery = useQuery({ queryKey: ['call', callId], queryFn: () => getCall(callId), staleTime: 30_000 });
  const call = useCall(callId, user!.id);
  const [record, setRecord] = useState(CallRecorder.supported());
  const [layout, setLayout] = useState<CallLayout>(() => loadLayout(user!.id));
  const dispatch = useCallback((a: LayoutAction) => setLayout((l) => layoutReducer(l, a)), []);
  useEffect(() => {
    try {
      localStorage.setItem(layoutKey(user!.id), JSON.stringify(layout));
    } catch {
      /* private mode */
    }
  }, [layout, user]);
  const [layoutOpen, setLayoutOpen] = useState(false);
  // Analytics: when I joined (call.leave / call.end carry the time in the call).
  const joinedAtRef = useRef<number | null>(null);
  const trackLeft = (event: 'call.leave' | 'call.end') => {
    track(event, { duration_ms: joinedAtRef.current ? Date.now() - joinedAtRef.current : null });
    joinedAtRef.current = null;
  };
  useEffect(() => {
    if (call.phase === 'error') trackError('call', call.error ?? 'error');
  }, [call.phase, call.error]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [endConfirm, setEndConfirm] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  /** 🎧 "Strong couldn't start…": shown over the call until dismissed, or for a while. */
  const [noiseNoteDismissed, setNoiseNoteDismissed] = useState(false);
  useEffect(() => {
    setNoiseNoteDismissed(false);
    if (!call.noise.fallback) return;
    const t = setTimeout(() => setNoiseNoteDismissed(true), 12_000);
    return () => clearTimeout(t);
  }, [call.noise.fallback]);
  const [presentOpen, setPresentOpen] = useState(false);
  // 🔗 Invite a guest (docs/VIDEO_CALLS.md "Guest links"): opened at once for "Call with a guest" (?guest=1).
  const [guestOpen, setGuestOpen] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('guest') === '1');
  const [activitiesOpen, setActivitiesOpen] = useState(false);
  // 🎲 The student's best per game: the menu's ★, the tile's "New best!" (fresh each time the menu opens).
  const gameBests = useGameBests(callId);
  const refetchBests = gameBests.refetch;
  useEffect(() => {
    if (activitiesOpen) void refetchBests();
  }, [activitiesOpen, refetchBests]);
  /** The picker opened from 📋 This lesson's directions item: scrolled to the 🧭 cities. */
  const [pickerFocus, setPickerFocus] = useState<'directions' | null>(null);
  // A device problem in the call is shown until dismissed (a new problem shows again).
  const [dismissedProblem, setDismissedProblem] = useState('');
  const [seenChat, setSeenChat] = useState(0);
  const elapsed = useElapsed(call.startedAt, call.phase === 'live');
  // The camera's real shape (a phone's is portrait, a webcam's landscape) sizes the preview and the self-view.
  const [localSize, setLocalSize] = useState<VideoSize | null>(null);
  const [selfSize, setSelfSize] = useState<VideoSize | null>(null);
  const [remoteCamSize, setRemoteCamSize] = useState<VideoSize | null>(null);
  // Drawing on the other person's shared screen / seeing drawings on mine.
  const [remoteSize, setRemoteSize] = useState<VideoSize | null>(null);
  const [annotating, setAnnotating] = useState(false);
  const [annotColor, setAnnotColor] = useState<string | null>(null); // null = my default for this role
  /** Pen or Text (round 4: type on the shared screen too). */
  const [annotTool, setAnnotTool] = useState<AnnotTool>('pen');
  const [myScreenSize, setMyScreenSize] = useState<VideoSize | null>(null);
  const [annotPip, setAnnotPip] = useState<AnnotationPip | null>(null);
  const [theyDrawAt, setTheyDrawAt] = useState(0);
  /**
   * While I share: my own screen in its tile (true), the compact card (false), or not chosen (null —
   * shown, except a whole screen, which would mirror itself; shared/calls/share.ts `myShareTile`).
   */
  const [shownMine, setShownMine] = useState<boolean | null>(null);
  // Call sounds (shared/calls/chime.ts): on unless switched off on this device.
  const [soundsOn, setSoundsOn] = useState(loadCallSounds);
  const soundsRef = useRef(soundsOn);
  soundsRef.current = soundsOn;
  const [timerOpenSignal, setTimerOpenSignal] = useState(0);
  const [timeUpAt, setTimeUpAt] = useState(0);
  const remoteSharing = !!call.remote?.peer.state.screen;
  const iShare = !!call.screenStream && !remoteSharing;
  const pen = annotColor ?? defaultAnnotColor(iShare);
  const sharing = remoteSharing || !!call.screenStream;
  useEffect(() => {
    if (!sharing) setAnnotating(false);
  }, [sharing]);
  useEffect(() => {
    if (!call.screenStream) setShownMine(null);
  }, [call.screenStream]);
  // The other person joined / left: a soft chime (unless switched off) and a toast for a few seconds.
  const lastAlertRef = useRef(0);
  const presenceAlerts = call.presenceAlerts;
  useEffect(() => {
    const fresh = presenceAlerts.filter((a) => a.id > lastAlertRef.current);
    if (!fresh.length) return;
    lastAlertRef.current = fresh[fresh.length - 1].id;
    const last = fresh[fresh.length - 1];
    if (soundsRef.current) playChime(last.kind, call.devicePrefs.speakerId ?? null);
    track('call.presence_alert', { kind: last.kind, sound: soundsRef.current });
    // Each toast goes by itself (not cleared by the next alert's render; dismissing a gone one is a no-op).
    for (const a of fresh) setTimeout(() => call.dismissPresenceAlert(a.id), 4500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenceAlerts]);
  const onTimerFinished = useCallback(() => {
    if (soundsRef.current) playChime('timer', call.devicePrefs.speakerId ?? null);
    setTimeUpAt(Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.devicePrefs.speakerId]);
  useEffect(() => {
    if (!timeUpAt) return;
    const t = setTimeout(() => setTimeUpAt(0), 5000);
    return () => clearTimeout(t);
  }, [timeUpAt]);
  useEffect(() => {
    // A screen share starts (theirs or mine): it goes on the stage for both of us — the sharer sees it too —
    // with both faces over it (or the cameras separately, if chosen).
    if (sharing) dispatch({ type: 'shareStarted' });
  }, [sharing, dispatch]);
  // A sideways swipe moves between tiles: it must never be the browser's "back" gesture.
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.style.overscrollBehaviorX;
    root.style.overscrollBehaviorX = 'none';
    document.body.style.overscrollBehaviorX = 'none';
    return () => {
      root.style.overscrollBehaviorX = prev;
      document.body.style.overscrollBehaviorX = '';
    };
  }, []);
  // 🧭 Directions on the stage (any phase): W A S D Q E are the walker's keys, never shortcuts — the game
  // pauses on 找到了 / the results and stops swallowing them, so a key still held (or tapped) then sent the
  // stage away from the game for both of us (A = activity → camera, D = draw, S = screen).
  const walkingKeysRef = useRef(false);
  // Desktop shortcuts: 1–5 presets, B board, D draw, C chat, V video, S screen (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // defaultPrevented: someone used the key already (🧭 Directions' walking keys). A held key's repeats
      // are never a shortcut (holding B would flip between the board and the camera).
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (walkingKeysRef.current && /^Key[WASDQE]$/.test(e.code)) return;
      const action = layoutShortcut(e.key);
      if (action) {
        e.preventDefault();
        dispatch(action);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch]);
  // "… is drawing on your screen" while I share.
  useEffect(() => call.annotations.subscribe(() => setTheyDrawAt(call.annotations.lastRemoteAt)), [call.annotations]);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!theyDrawAt) return;
    const t = setTimeout(() => setTick((n) => n + 1), 6100); // the "is drawing" note goes away
    return () => clearTimeout(t);
  }, [theyDrawAt]);
  useEffect(() => {
    if (!call.screenStream && annotPip) {
      annotPip.close();
      setAnnotPip(null);
    }
  }, [call.screenStream, annotPip]);
  useEffect(() => () => annotPip?.close(), [annotPip]);
  // The desktop app (desktop/) draws the annotations over the real screen I share; inert in a browser.
  const desktopOverlay = useDesktopOverlay(call.screenStream, call.annotations, {
    stroke: call.sendAnnotation, ping: call.sendPing, text: call.sendAnnotText, clear: call.clearAnnotations,
  });

  /** The Document Picture-in-Picture mini window (Chrome desktop): my share + both people's drawings over my other windows. */
  const openPip = async () => {
    if (!call.screenStream) return;
    const p = await openAnnotationPip(call.screenStream, call.annotations, () => setAnnotPip(null));
    if (p) {
      setAnnotPip(p);
      track('call.annot_pip', {});
    }
  };

  const detail = callQuery.data;
  const other = detail?.participants.find((p) => p.id !== user!.id);
  const otherName = call.remote?.peer.name || other?.name || other?.email?.split('@')[0] || 'your partner';

  // Show the camera as soon as the page opens (the browser asks once).
  useEffect(() => {
    if (detail?.call.status === 'live') void call.startPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.call.status]);

  // ↻ Reload (services/calls/callReload.ts): leave cleanly, reload (the newest version loads — the automatic
  // update reload is held back during a call), and come straight back in — no pre-join screen.
  const rejoinTried = useRef(false);
  useEffect(() => {
    if (rejoinTried.current || detail?.call.status !== 'live' || call.phase !== 'prejoin') return;
    rejoinTried.current = true;
    const mark = takeRejoin(callId);
    if (!mark) return;
    setRecord(mark.record);
    joinedAtRef.current = Date.now();
    track('call.join', { role: 'rejoin' });
    void call.join({ record: mark.record });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.call.status, call.phase, callId]);
  const [updateReady, setUpdateReady] = useState(isUpdatePending);
  useEffect(() => {
    const off = onUpdatePending(() => setUpdateReady(true));
    return off;
  }, []);
  // Before joining, a reload costs nothing: look for a new version now, and if one is waiting, load it — so
  // nobody starts a lesson on an old build that can't show the newer activities (Dec 2026).
  // And if the new version is still DOWNLOADING, Join waits for it (at most PREJOIN_UPDATE_WAIT_MS): a lesson
  // on 9 Dec 2026 was played on a day-old build because the download finished a few seconds after Join —
  // the reload is held back during a call, so the whole lesson ran the old activities (the booking card in
  // Chinese).
  const [updating, setUpdating] = useState(false);
  useEffect(() => {
    let stop = false;
    let poll: ReturnType<typeof setInterval> | null = null;
    const done = () => {
      if (poll) clearInterval(poll);
      poll = null;
      if (!stop) setUpdating(false);
    };
    void checkForUpdateNow().then((r) => {
      if (stop || r !== 'updating') return;
      setUpdating(true);
      // The download can also fail: stop waiting once nothing is installing any more.
      poll = setInterval(() => {
        void navigator.serviceWorker?.getRegistration().then((reg) => {
          if (!reg?.installing && !reg?.waiting) done();
        }).catch(done);
      }, 1000);
    }).catch(() => {});
    const cap = setTimeout(done, PREJOIN_UPDATE_WAIT_MS);
    return () => {
      stop = true;
      clearTimeout(cap);
      if (poll) clearInterval(poll);
    };
  }, []);
  useEffect(() => {
    if (updateReady && call.phase === 'prejoin') window.location.reload();
  }, [updateReady, call.phase]);
  const reloadRef = useRef<(where: 'menu' | 'activity') => void>(() => {});
  reloadRef.current = (where) => {
    track('call.reload', { where, update: isUpdatePending() });
    markRejoin(callId, call.recording);
    void call.leave().catch(() => {}).finally(() => window.location.reload());
  };
  useEffect(() => {
    setCallReloadHandler((where) => reloadRef.current(where));
    return () => setCallReloadHandler(null);
  }, []);

  const available = { screen: remoteSharing || !!call.screenStream, material: !!call.presenting, activity: !!call.activity };
  // A material someone starts presenting comes onto the stage (like a shared screen).
  const presentingId = call.presenting?.material_id ?? null;
  useEffect(() => {
    if (presentingId) dispatch({ type: 'materialStarted' });
  }, [presentingId]);
  // An activity either person starts comes onto the stage for both.
  const activityId = call.activity?.session_id ?? null;
  useEffect(() => {
    if (activityId) dispatch({ type: 'activityStarted' });
  }, [activityId]);
  const stageTiles = arrangeTiles(layout, available, typeof window !== 'undefined' ? window.innerWidth : 1024).stage;
  walkingKeysRef.current = call.activity?.spec.kind === 'directions' && stageTiles.includes('activity');
  const chatVisible = stageTiles.includes('chat') || (layout.open.includes('chat') && layout.mode === 'grid');

  // ---- "Same view" (shared/calls/view.ts): the stage is shared — either of us changes it, both screens follow.
  const iLead = !!call.tutorId && call.tutorId === user!.id;
  // 🕘 His own game history in the games menu (not the tutor's: hers would be empty; she sees his on the student page).
  const gameHistory = useGameHistory(activitiesOpen && !iLead);
  // Activities prepared for this student from their earlier lessons — the tutor's list (docs/VIDEO_CALLS.md "Prepared activities").
  const callRelId = detail?.call.relationship_id ?? null;
  /** 🔗 Guest links are for my own solo calls. */
  const guestLinksHere = !!detail && !detail.call.relationship_id && detail.call.created_by === user!.id;
  const guestInCall = call.guests.some((g) => g.status === 'in_call');
  const prep = usePreparedActivities(callRelId, { enabled: iLead && !!callRelId, source: 'call' });
  // ---- 🔔 Word pop-ups (docs/CONVERSATION_HELPER.md "In a video call"): their audio → words I don't know.
  const [popupsOn, setPopupsOn] = useState(loadCallPopups);
  const wordPopups = useCallWordPopups({
    callId,
    live: call.phase === 'live',
    enabled: popupsOn,
    remoteTrack: call.remote?.stream?.getAudioTracks()[0] ?? null,
    micTrack: call.localStream?.getAudioTracks()[0] ?? null,
    micOn: call.micOn,
    soundsOn,
  });
  // ---- 🇨🇳 Chinese only (docs/VIDEO_CALLS.md "the English check"): the games menu's switch; my mic → English flags.
  const [chineseOnly, setChineseOnly] = useState(loadChineseOnly);
  // 🎲 Game feedback: on the student's device the same stream sends each finished round → its ✓ / ●.
  const gameCheck = useGameEnglishCheck({
    session: call.activity,
    me: call.myUserId,
    live: call.phase === 'live',
    micTrack: call.localStream?.getAudioTracks()[0] ?? null,
    micOn: call.micOn,
    act: call.actInActivity,
    callId,
    isStudent: !call.tutorId || call.tutorId !== call.myUserId,
  });
  // ---- 📋 this lesson (shared/calls/lessonPlan.ts): the checklist both see; the room ticks an item when its activity is finished.
  const [planOpen, setPlanOpen] = useState(false);
  const [planFlashAt, setPlanFlashAt] = useState(0);
  const planRef = useRef<typeof call.lessonPlan>(null);
  useEffect(() => {
    const plan = call.lessonPlan;
    const before = planRef.current;
    planRef.current = plan;
    const fresh = lessonPlanFreshlyDone(before, plan);
    if (!fresh.length || !plan) return;
    // A soft ding and a flash, on both devices.
    if (soundsRef.current) playChime('goal', call.devicePrefs.speakerId ?? null);
    setPlanFlashAt(Date.now());
    // Counted once: by the device whose action finished the activity (a hand tick is counted at the tap).
    if (call.lessonPlanFrom && call.lessonPlanFrom === call.selfClientId()) {
      for (const id of fresh) {
        const it = plan.items.find((i) => i.id === id);
        if (it?.done?.how === 'auto') track('call.lesson_plan_item', { item: id, how: 'auto' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.lessonPlan]);
  useEffect(() => {
    if (!planFlashAt) return;
    const t = setTimeout(() => setPlanFlashAt(0), 3000);
    return () => clearTimeout(t);
  }, [planFlashAt]);
  /** Start an activity for both (the picker, 📋 This lesson). */
  const startActivityById = (id: string, prepared?: PreparedActivity) => {
    call.startActivity(id, chineseOnly);
    const picked = ACTIVITY_CATALOGUE.find((a) => a.id === id);
    track('call.activity_start', {
      activity_kind: prepared ? prepared.spec.kind : id === REVIEW_ACTIVITY_ID ? 'review' : id === 'mahjong' ? 'mahjong' : id.startsWith(DIRECTIONS_ACTIVITY_PREFIX) ? 'directions' : picked?.kind ?? null,
      role: !call.remote ? 'solo' : call.tutorId === call.myUserId ? 'tutor' : 'student',
      // Numbers: the level the game opens on (the level actually played is in call.numbers_round).
      ...(picked?.kind === 'arrange' ? { scene: picked.scene } : picked?.kind === 'booking' ? { scene: picked.venue } : picked?.kind === 'numbers' ? { scene: NUMBERS_DEFAULT_LEVEL } : picked?.kind === 'haggle' || picked?.kind === 'bill' ? { scene: picked.id.replace(/^(haggle|bill)-/, '').replace(/-/g, '_') } : {}),
    });
    if (prepared) {
      prep.markUsed(prepared.id);
      track('call.prepared_activity_start', { activity_kind: prepared.spec.kind, position: prep.activities.indexOf(prepared) });
    }
  };
  // The board page I'm on (the text board's session changes it).
  const [boardPage, setBoardPage] = useState(call.textBoard.page);
  useEffect(() => call.textBoard.subscribe(() => setBoardPage(call.textBoard.page)), [call.textBoard]);
  const [viewMode, setViewModeState] = useState<ViewMode>(() => loadViewMode(callId));
  /** The view I last applied or sent: a stage equal to it is not news. */
  const knownViewRef = useRef<StageView | null>(null);
  const appliedSeqRef = useRef(0);
  const welcomeRef = useRef(0);
  const [inviteSeq, setInviteSeq] = useState<number | null>(null);
  /** The other person's last change on my stage (a 📝 / 💬 press right after it keeps their tile). */
  const theirViewRef = useRef<TheirLastView | null>(null);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const pageRef = useRef(boardPage);
  pageRef.current = boardPage;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSendAtRef = useRef(0);
  useEffect(() => {
    try {
      localStorage.setItem(viewModeKey(callId), viewMode);
    } catch {
      /* private mode */
    }
    call.announceViewMode(viewMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, callId]);
  useEffect(() => () => {
    if (sendTimerRef.current) clearTimeout(sendTimerRef.current);
  }, []);
  /** Put the shared view on my stage (and its board page) without sending it back. */
  const applyShared = useCallback((v: SharedView) => {
    appliedSeqRef.current = Math.max(appliedSeqRef.current, v.seq);
    if (v.by !== user!.id) theirViewRef.current = theirLastView(viewOf(layoutRef.current, null), v, Date.now());
    const page = v.page ?? call.textBoard.page ?? null;
    knownViewRef.current = { mode: v.mode, main: v.main, second: v.second, ratio: v.ratio, dir: v.dir, open: v.open, page };
    setLayout((l) => applyView(l, v));
    if (v.page && v.page !== call.textBoard.page) call.textBoard.openPage(v.page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call.textBoard]);
  /** Send my stage now, or (dragging the divider) a moment later — whatever it is then. */
  const flushView = useCallback((cid?: string) => {
    sendTimerRef.current = null;
    const mine = viewOf(layoutRef.current, pageRef.current || null);
    if (!shouldSendView(viewModeRef.current, knownViewRef.current, mine)) return;
    lastSendAtRef.current = Date.now();
    if (call.sendView(mine, false, cid)) knownViewRef.current = mine;
  }, [call]);
  const scheduleView = useCallback(() => {
    if (sendTimerRef.current) return;
    const wait = VIEW_SEND_MS - (Date.now() - lastSendAtRef.current);
    if (wait <= 0) flushView();
    else {
      // The trailing send's cid now: the echo of my earlier send must not undo this newer change meanwhile.
      const cid = call.reserveViewCid();
      sendTimerRef.current = setTimeout(() => flushView(cid), wait);
    }
  }, [flushView, call]);
  useEffect(() => {
    if (call.phase !== 'live' || call.viewWelcome === 0) return;
    const mine = viewOf(layout, boardPage || null);
    // A (re)join: take the room's shared view, or give it mine when there is none yet.
    if (welcomeRef.current !== call.viewWelcome) {
      welcomeRef.current = call.viewWelcome;
      appliedSeqRef.current = 0;
      knownViewRef.current = null;
      if (viewMode === 'same') {
        if (call.sharedView) applyShared(call.sharedView);
        else flushView();
      } else if (call.sharedView) appliedSeqRef.current = call.sharedView.seq;
      return;
    }
    // The room's view moved: follow it (Same view), or an invitation (my own view, they asked me over).
    const v = call.sharedView;
    if (v && v.seq > appliedSeqRef.current) {
      const step = viewStep(v, { myId: user!.id, lastSentCid: call.lastViewCid(), mode: viewMode, appliedSeq: appliedSeqRef.current });
      appliedSeqRef.current = v.seq;
      if (step === 'apply') {
        applyShared(v);
        return;
      }
      if (step === 'invite') setInviteSeq(v.seq);
    }
    // My stage moved: it becomes the shared view.
    if (shouldSendView(viewMode, knownViewRef.current, mine)) scheduleView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, boardPage, call.sharedView, call.viewWelcome, viewMode, call.phase]);
  const theyOwnView = call.remote?.peer.state.view === 'own';
  const chooseViewMode = (mode: ViewMode) => {
    setViewMenuOpen(false);
    setInviteSeq(null);
    if (mode === viewMode) return;
    track('call.view_mode', { mode });
    setViewModeState(mode);
    viewModeRef.current = mode;
    if (mode === 'same') {
      // Back to the shared view as it is now (whoever set it); none yet → mine becomes it.
      if (call.sharedView) applyShared(call.sharedView);
      else {
        knownViewRef.current = null;
        flushView();
      }
    }
  };
  /** "Bring <name> to my view": my view becomes the shared one; they follow, or are invited if on their own view. */
  const bringThem = () => {
    setViewMenuOpen(false);
    track('call.view_bring', { mode: viewMode });
    if (viewMode !== 'same') {
      setViewModeState('same');
      viewModeRef.current = 'same';
    }
    const mine = viewOf(layoutRef.current, pageRef.current || null);
    if (call.sendView(mine, true)) knownViewRef.current = mine;
  };
  const joinInvite = () => {
    track('call.view_join', {});
    setInviteSeq(null);
    setViewModeState('same');
    viewModeRef.current = 'same';
    if (call.sharedView) applyShared(call.sharedView);
  };
  const invite = inviteSeq !== null && call.sharedView && call.sharedView.seq === inviteSeq && viewMode === 'own' ? call.sharedView : null;
  // "Minghui stopped your screen share": a few seconds.
  useEffect(() => {
    if (!call.shareStoppedBy) return;
    const t = setTimeout(call.dismissShareStopped, 6000);
    return () => clearTimeout(t);
  }, [call.shareStoppedBy, call.dismissShareStopped]);
  useEffect(() => {
    if (chatVisible) setSeenChat(call.chat.length);
  }, [chatVisible, call.chat.length]);

  const problemKey = `${call.mediaProblems.audio ?? ''}|${call.mediaProblems.video ?? ''}`;
  const retryMedia = () => void call.requestMedia({ audio: !call.hasMic, video: !call.hasCamera });
  const currentDevices = {
    audio: call.localStream?.getAudioTracks()[0]?.getSettings().deviceId ?? null,
    video: call.localStream?.getVideoTracks()[0]?.getSettings().deviceId ?? null,
  };
  const devicesSheet = devicesOpen && (
    <DevicesSheet prefs={call.devicePrefs} current={currentDevices} onChoose={(kind, id) => void call.chooseDevice(kind, id)} noise={call.noise} onNoise={call.setNoiseMode} onClose={() => setDevicesOpen(false)} />
  );

  if (callQuery.isLoading) return <div className="call-page call-center"><p>Loading the call…</p></div>;
  if (callQuery.error || !detail) {
    return (
      <div className="call-page call-center">
        <p>Call not found.</p>
        <Link to="/calls" className="btn btn-secondary">Back to calls</Link>
      </div>
    );
  }
  if (detail.call.status === 'ended' && call.phase === 'prejoin') return <Navigate to={`/calls/${callId}/review`} replace />;

  // ------------------------------------------------ ended
  if (call.phase === 'left') {
    return (
      <div className="call-page call-center" data-testid="call-left">
        <div className="call-ended-card">
          <div className="call-ended-emoji" aria-hidden="true">🚪</div>
          <h1>You left the call</h1>
          <p className="call-muted">
            It goes on for {detail.participants.find((p) => p.id !== call.myUserId)?.name?.split(' ')[0] ?? 'the other person'} — rejoin from here or from another device. A call nobody is in ends by itself after 10 minutes.
          </p>
          <div className="call-ended-actions">
            <button type="button" className="btn btn-primary" onClick={() => { joinedAtRef.current = Date.now(); track('call.join', { role: 'rejoin' }); void call.rejoin(); }} data-testid="rejoin-call">Rejoin</button>
            <Link to="/calls" className="btn btn-secondary">All calls</Link>
          </div>
        </div>
      </div>
    );
  }
  if (call.phase === 'ended' || call.phase === 'error') {
    return (
      <div className="call-page call-center" data-testid="call-ended">
        <div className="call-ended-card">
          <div className="call-ended-emoji" aria-hidden="true">{call.phase === 'ended' ? '👋' : '⚠️'}</div>
          <h1>{call.phase === 'ended' ? 'Call ended' : 'Left the call'}</h1>
          {call.error && <p className="call-muted">{call.error}</p>}
          {call.pendingUploads > 0 ? (
            <p className="call-muted">Uploading your recording… {call.pendingUploads} part{call.pendingUploads === 1 ? '' : 's'} left. You can close this page — it finishes on the next sync.</p>
          ) : (
            <p className="call-muted">The transcript and lesson notes appear on the call page in a few minutes.</p>
          )}
          {guestLinksHere && <GuestAppInvites callId={callId} />}
          <div className="call-ended-actions">
            <button type="button" className="btn btn-primary" onClick={() => navigate(`/calls/${callId}/review`)}>Transcript &amp; notes</button>
            <Link to="/calls" className="btn btn-secondary">All calls</Link>
          </div>
        </div>
      </div>
    );
  }

  // ------------------------------------------------ pre-join
  if (call.phase === 'prejoin' || call.phase === 'joining') {
    return (
      <div className="call-page call-prejoin">
        <div className="call-prejoin-top">
          <Link to={detail.call.relationship_id ? `/connections/${detail.call.relationship_id}` : '/calls'} className="call-back">‹ Back</Link>
          <span className="call-beta">Beta</span>
        </div>
        <div className="call-prejoin-preview" style={localSize ? { aspectRatio: `${localSize.width} / ${localSize.height}` } : undefined}>
          {call.localStream && call.hasCamera && call.camOn ? (
            <CallVideo stream={call.localStream} muted mirrored className="call-prejoin-video" testId="local-preview" onVideoSize={setLocalSize} />
          ) : (
            <Initials name={user!.name || user!.email || 'You'} />
          )}
          <div className="call-prejoin-toggles">
            <button type="button" className={`call-btn${call.micOn && call.hasMic ? '' : ' off'}`} onClick={call.toggleMic} aria-label={!call.hasMic ? 'Turn microphone on' : call.micOn ? 'Mute microphone' : 'Unmute microphone'} data-testid="prejoin-mic">{call.micOn && call.hasMic ? '🎙️' : '🔇'}</button>
            <button type="button" className={`call-btn${call.camOn && call.hasCamera ? '' : ' off'}`} onClick={call.toggleCam} aria-label={!call.hasCamera ? 'Turn camera on' : call.camOn ? 'Turn camera off' : 'Turn camera on'} data-testid="prejoin-cam">{call.camOn && call.hasCamera ? '📷' : '🚫'}</button>
            <button type="button" className="call-btn" onClick={() => setDevicesOpen(true)} aria-label="Devices" title="Camera, microphone and speaker" data-testid="open-devices">⚙️</button>
          </div>
        </div>
        <div className="call-prejoin-body">
          <h1>{detail.call.title || `Lesson with ${otherName}`}</h1>
          <MediaProblemCard problems={call.mediaProblems} pending={call.mediaPending} onRetry={retryMedia} />
          <label className={`call-record-toggle${CallRecorder.supported() ? '' : ' disabled'}`}>
            <input type="checkbox" checked={record} disabled={!CallRecorder.supported()} onChange={(e) => setRecord(e.target.checked)} data-testid="record-toggle" />
            <span>
              <strong>Record my microphone for the transcript</strong>
              <span className="call-muted"> Chinese + English, transcribed after the call, with lesson notes and flashcards. Both of you see a ● REC badge.</span>
            </span>
          </label>
          <button
            type="button"
            className="btn btn-primary call-join-btn"
            onClick={() => {
              joinedAtRef.current = Date.now();
              const c = callQuery.data?.call;
              track('call.join', { role: !c?.relationship_id ? 'solo' : c.created_by === user!.id ? 'host' : 'guest' });
              void call.join({ record });
            }}
            disabled={call.phase === 'joining' || updating}
            data-testid="join-call"
            data-updating={updating ? '1' : '0'}
          >
            {call.phase === 'joining'
              ? 'Joining…'
              : updating
                ? 'Getting the newest version…'
              : call.mediaPending || !call.mediaAsked || (call.hasMic && call.hasCamera)
                ? 'Join call'
                : call.hasMic
                  ? 'Join with audio only'
                  : call.hasCamera
                    ? 'Join without microphone'
                    : 'Join without camera & mic'}
          </button>
          {call.mediaPending && !call.mediaProblems.audio && !call.mediaProblems.video && (
            <p className="call-muted">Your browser will ask to use the camera and microphone — choose Allow.</p>
          )}
          {guestLinksHere && (
            <button type="button" className="btn btn-secondary call-join-btn" onClick={() => setGuestOpen(true)} data-testid="prejoin-invite-guest">
              🔗 Invite a guest
            </button>
          )}
        </div>
        {devicesSheet}
        {guestOpen && guestLinksHere && <GuestInviteSheet callId={callId} guests={call.guests} where="prejoin" onClose={() => setGuestOpen(false)} />}
      </div>
    );
  }

  // ------------------------------------------------ live
  const remote = call.remote;
  const remoteState = remote?.peer.state;
  const someoneRecording = call.recording || !!remoteState?.recording;
  // An older app sends its screen on the camera stream (no screen channel).
  const legacyShare = remoteSharing && !!remote && !remote.screenChannel;
  const remoteCamOn = !!remote?.stream && !!remoteState?.cam && !legacyShare;
  const remoteScreenStream = remoteSharing ? (legacyShare ? remote?.stream ?? null : remote?.screenStream ?? null) : null;
  const unread = Math.max(0, call.chat.length - seenChat);
  const status = remote ? tileStatus(remote.health ?? { ...initialLinkHealth(0), pc: remote.connection === 'new' ? 'new' : remote.connection }, remote.away) : 'live';
  const boardOnStage = isBoardOnStage(layout);
  const chatOnStage = chatVisible;
  const first = otherName.split(' ')[0];

  const boardSwitch = (current: 'text' | 'draw') => (
    <div className="call-board-switch" role="tablist">
      <button type="button" role="tab" aria-selected={current === 'text'} className={current === 'text' ? 'active' : ''} onClick={() => dispatch({ type: 'swap', from: 'draw', to: 'text' })} data-testid={current === 'draw' ? 'board-tab-text' : undefined}>Board</button>
      <button type="button" role="tab" aria-selected={current === 'draw'} className={current === 'draw' ? 'active' : ''} onClick={() => { if (current !== 'draw') track('call.board', { tile: 'draw' }); dispatch({ type: 'swap', from: 'text', to: 'draw' }); }} data-testid={current === 'text' ? 'board-tab-draw' : undefined}>Draw</button>
    </div>
  );

  const tiles: Partial<Record<TileId, TileSpec>> = {
    remote: {
      label: otherName,
      content: remote ? (
        <div className="call-tile-body call-tile-video" data-testid="remote-tile">
          {remote.stream && (
            // Always mounted while they're here: a dropout freezes the last frame instead of going blank.
            <CallVideo stream={remote.stream} className={`call-remote-video${remoteCamOn ? '' : ' hidden'}`} testId="remote-video" onVideoSize={setRemoteCamSize} sinkId={call.devicePrefs.speakerId ?? null} />
          )}
          {!remoteCamOn && <Initials name={otherName} />}
          {status !== 'live' && (
            <div className={`call-tile-status ${status}`} data-testid="remote-status" role="status">
              <span className="call-spinner" aria-hidden="true" /> {status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
            </div>
          )}
          <div className="call-remote-label">
            {remoteState && !remoteState.mic && <span aria-label="muted">🔇 </span>}
            {otherName}
          </div>
        </div>
      ) : (
        <div className="call-tile-body call-waiting" data-testid="call-waiting">
          <p>{guestLinksHere ? 'Waiting for your guest…' : `Waiting for ${otherName} to join…`}</p>
          <p className="call-muted">{guestLinksHere ? 'Send them the link (⋯ → 🔗 Invite a guest) — you let them in.' : 'They got a Join link in your chat.'}</p>
        </div>
      ),
    },
    self: {
      label: 'You',
      content: (
        <div className="call-tile-body call-tile-video" data-testid="self-view">
          {call.hasCamera && call.camOn ? (
            <CallVideo stream={call.localStream} muted mirrored={call.facing === 'user'} fit="cover" className="call-self-video" onVideoSize={setSelfSize} />
          ) : (
            <div className="call-self-off">{call.micOn && call.hasMic ? 'You' : '🔇 You'}</div>
          )}
        </div>
      ),
    },
    screen: {
      label: remoteSharing ? `${first}’s screen` : 'Your screen',
      actions: sharing ? (
        <>
          {remoteSharing && iLead && (
            <button type="button" className="call-stop-their-share" onClick={() => call.stopTheirShare()} data-testid="stop-their-share">
              ⏹ {STOP_THEIR_SHARE_LABEL}
            </button>
          )}
        </>
      ) : null,
      content: !sharing ? null : !remoteSharing && myShareTile({ annotating, shown: shownMine, surface: call.screenSurface ?? 'unknown' }) === 'card' ? (
        // I share: no mirror of my own screen on my stage — the other person has it on theirs.
        <SharingCard
          otherName={call.remote?.peer.name || other?.name || null}
          audio={call.screenAudio ?? 'none'}
          wholeScreen={call.screenSurface === 'monitor'}
          onStop={() => void call.stopScreenShare()}
          onDraw={() => {
            dispatch({ type: 'preset', preset: 'screen' });
            setAnnotating(true);
          }}
          onShow={() => setShownMine(true)}
        />
      ) : (
        <div className="call-tile-body call-tile-video" data-testid="screen-tile">
          {remoteSharing ? (
            remoteScreenStream && <CallVideo stream={remoteScreenStream} screen muted className="call-remote-screen" testId="remote-screen" onVideoSize={setRemoteSize} />
          ) : (
            // My own shared screen, as big as any tile: I can draw on it too.
            <CallVideo stream={call.screenStream} muted screen className="call-self-screen" testId="my-screen" onVideoSize={setMyScreenSize} />
          )}
          <AnnotationLayer
            store={call.annotations}
            video={remoteSharing ? remoteSize : myScreenSize}
            interactive={annotating}
            color={pen}
            onStroke={call.sendAnnotation}
            onPing={call.sendPing}
            tool={annotTool}
            onText={call.sendAnnotText}
            onTextDelete={call.deleteAnnotText}
            className={remoteSharing ? 'annot-over-remote' : 'annot-over-mine'}
            testId={remoteSharing ? 'annot-remote' : 'annot-self'}
          />
          <div className="annot-tools" data-testid="annot-tools">
            <button type="button" className={`annot-toggle${annotating ? ' on' : !remoteSharing ? ' lead' : ''}`} onClick={() => setAnnotating((v) => !v)} data-testid="annot-toggle">
              {annotating ? '✓ Done' : remoteSharing ? `✏️ Draw or type on ${first}’s screen` : DRAW_ON_MY_SHARE_LABEL}
            </button>
            {annotating && (
              <>
                <span className="annot-toolset" role="radiogroup" aria-label="Tool">
                  <button type="button" role="radio" aria-checked={annotTool === 'pen'} className={`annot-tool${annotTool === 'pen' ? ' on' : ''}`} onClick={() => setAnnotTool('pen')} data-testid="annot-tool-pen" title="Pen: drag to circle, tap to point">✏️ Pen</button>
                  <button type="button" role="radio" aria-checked={annotTool === 'text'} className={`annot-tool${annotTool === 'text' ? ' on' : ''}`} onClick={() => setAnnotTool('text')} data-testid="annot-tool-text" title="Text: tap to type; tap a text to select, drag to move">T Text</button>
                </span>
                {ANNOT_COLORS.map((c) => (
                  <button key={c} type="button" className={`annot-swatch${c === pen ? ' active' : ''}`} style={{ background: c }} onClick={() => setAnnotColor(c)} aria-label={`Colour ${c}`} />
                ))}
                <button type="button" className="annot-clear" onClick={call.clearAnnotations} data-testid="annot-clear">Clear</button>
                <label className="annot-keep" title="Keep drawings and text until cleared (for both of you) — off: they fade after a few seconds">
                  <input type="checkbox" checked={call.annotPersist} onChange={(e) => call.setAnnotationsKept(e.target.checked)} data-testid="annot-keep" /> Keep
                </label>
                <span className="annot-hint">{annotTool === 'text' ? 'Tap to type · drag a text to move · tap it again to edit' : 'Drag to circle · tap to point'}</span>
              </>
            )}
            {!remoteSharing && !annotating && annotationPipSupported() && !desktopOverlay.shown && !annotPip && (
              <button type="button" className="annot-toggle" onClick={() => void openPip()} title={ANNOT_PIP_HINT} data-testid="annot-pip-tile">{ANNOT_PIP_LABEL}</button>
            )}
            {!remoteSharing && !annotating && (
              <button type="button" className="annot-toggle quiet" onClick={() => setShownMine(false)} data-testid="sharing-hide">{HIDE_MY_SHARE_LABEL}</button>
            )}
          </div>
          {!remoteSharing && !annotating && (
            <div className="call-myshare-hint" data-testid="myshare-hint">{myShareHint(call.remote?.peer.name || other?.name || null)}</div>
          )}
          {remoteSharing && remoteState?.screen_audio && (
            <div className="call-share-sound" data-testid="share-sound-badge">{theirShareSoundLabel(otherName, true)}</div>
          )}
        </div>
      ),
    },
    material: {
      label: call.presenting ? `📑 ${call.presenting.title}` : 'Material',
      content: call.presenting ? (
        <MaterialTile
          presenting={call.presenting}
          store={call.materialAnnotations}
          persist={call.annotPersist}
          onPersist={call.setAnnotationsKept}
          myColor={pen}
          onTurn={call.turnMaterialPage}
          onStop={() => void call.stopPresenting()}
          annot={call.materialAnnot}
          active={stageTiles.includes('material')}
        />
      ) : null,
    },
    activity: {
      label: call.activity ? `🎲 ${call.activity.spec.title}` : 'Activity',
      content: call.activity ? (
        <ActivityTile
          session={call.activity}
          myUserId={call.myUserId}
          act={call.actInActivity}
          close={call.closeActivity}
          poses={call.poseBus}
          sendPose={call.sendPose}
          mahjongView={call.mahjongView}
          sendMahjong={call.sendMahjong}
          active={stageTiles.includes('activity')}
          now={call.roomNow}
          updateReady={updateReady}
          bests={gameBests.bests}
          englishCheck={gameCheck.state}
          roundVerdict={gameCheck.verdicts[roundKey(call.activity.session_id, call.activity.round)] ?? null}
        />
      ) : null,
    },
    text: {
      label: 'Board',
      closable: true,
      content: (
        <div className="call-tile-body call-paper" data-testid="call-panel-text">
          {boardSwitch('text')}
          <TextBoard session={call.textBoard} gloss={{ callId, userId: call.myUserId }} />
        </div>
      ),
    },
    draw: {
      label: 'Draw',
      closable: true,
      content: (
        <div className="call-tile-body call-paper" data-testid="call-panel-board">
          {boardSwitch('draw')}
          <Whiteboard items={call.board} live={call.liveStrokes} myUserId={call.myUserId} onCommit={call.commitBoard} onLive={call.sendLiveStroke} />
        </div>
      ),
    },
    chat: {
      label: 'Chat',
      closable: true,
      content: (
        <div className="call-tile-body call-paper" data-testid="call-panel-chat">
          <ChatPanel messages={call.chat} myUserId={call.myUserId} onSend={call.sendChat} />
        </div>
      ),
    },
  };

  return (
    <div className="call-page call-live" data-testid="call-live">
      <div className="call-topbar">
        <span className="call-title">{otherName}</span>
        <span className="call-time">{elapsed}</span>
        {someoneRecording && <span className="call-rec" data-testid="rec-badge">● REC</span>}
        {call.roomStatus === 'reconnecting' && <span className="call-chip warn">Reconnecting…</span>}
        <CallTimerPill
          timer={call.timer}
          roomNow={call.roomNow}
          canControl={canControlTimer(call.myUserId, call.tutorId)}
          myUserId={call.myUserId}
          onAction={(a) => {
            call.timerAction(a);
            track('call.timer', { action: a.kind, mode: a.kind === 'set' ? a.mode : null, minutes: a.kind === 'set' && a.duration_ms ? Math.round(a.duration_ms / 60_000) : null });
          }}
          onFinished={onTimerFinished}
          openSignal={timerOpenSignal}
        />
        <LessonPlanBoundary>
          <LessonPlanChip plan={call.lessonPlan} open={planOpen} onToggle={() => setPlanOpen((o) => !o)} flash={planFlashAt > 0} />
        </LessonPlanBoundary>
        <div className="call-view-wrap">
          {theyOwnView && <span className="call-view-note" data-testid="they-own-view">{theyLookAroundText(otherName)}</span>}
          <button
            type="button"
            className={`call-view-chip${viewMode === 'own' ? ' own' : ''}`}
            onClick={() => setViewMenuOpen((v) => !v)}
            aria-expanded={viewMenuOpen}
            aria-haspopup="menu"
            title="Same view: you both see the same thing"
            data-testid="view-chip"
          >
            {viewChipLabel(viewMode)}
          </button>
          {viewMenuOpen && (
            <div className="call-view-menu" role="menu" data-testid="view-menu">
              <button type="button" role="menuitemradio" aria-checked={viewMode === 'same'} className={viewMode === 'same' ? 'active' : ''} onClick={() => chooseViewMode('same')} data-testid="view-same">
                <strong>👥 {SAME_VIEW_LABEL}</strong>
                <small>{sameViewHint(otherName)}</small>
              </button>
              <button type="button" role="menuitemradio" aria-checked={viewMode === 'own'} className={viewMode === 'own' ? 'active' : ''} onClick={() => chooseViewMode('own')} data-testid="view-own">
                <strong>👤 {OWN_VIEW_LABEL}</strong>
                <small>{ownViewHint(otherName)}</small>
              </button>
              {(viewMode === 'own' || theyOwnView) && remote && (
                <button type="button" role="menuitem" className="call-view-bring" onClick={bringThem} data-testid="view-bring">
                  <strong>👁 {bringLabel(otherName)}</strong>
                  {theyOwnView && <small>{theyLookAroundText(otherName)} — they’ll be asked to join.</small>}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="call-main">
        {invite && (
          <div className="call-showing-banner" role="status" data-testid="view-invite">
            <span>👁 {inviteText(invite.name)}</span>
            <button type="button" className="call-banner-action" onClick={joinInvite} data-testid="view-invite-join">Join</button>
            <button type="button" onClick={() => setInviteSeq(null)} aria-label="Dismiss">✕</button>
          </div>
        )}
        {(call.presenceAlerts.length > 0 || timeUpAt > 0) && (
          <div className="call-toasts" role="status" aria-live="polite" data-testid="call-toasts">
            {timeUpAt > 0 && <div className="call-toast time-up" data-testid="timer-up-toast">⏱ {TIMER_UP_LABEL}</div>}
            {call.presenceAlerts.map((a) => (
              <div key={a.id} className={`call-toast ${a.kind}`} data-testid={`presence-toast-${a.kind}`}>
                <span aria-hidden="true">{a.kind === 'join' ? '👋' : '🚪'}</span> {a.text}
              </div>
            ))}
          </div>
        )}
        {call.shareStoppedBy && (
          <div className="call-showing-banner note" role="status" data-testid="share-stopped-note">
            <span>⏹ {shareStoppedNote(call.shareStoppedBy.name.split(' ')[0])}</span>
            <button type="button" onClick={call.dismissShareStopped} aria-label="Dismiss">✕</button>
          </div>
        )}
        {wordPopups.popup && <CallWordPopup popup={wordPopups.popup} onDismiss={wordPopups.dismiss} />}
        {planOpen && call.lessonPlan && (
          <LessonPlanBoundary>
            <LessonPlanPanel
              plan={call.lessonPlan}
              has={(id) => !!findActivity(id)}
              runningActivity={call.activity && call.activity.phase !== 'done' ? call.activity.spec.id : null}
              onStart={(_item, id) => {
                startActivityById(id);
                setPlanOpen(false); // the activity comes onto the stage: nothing covers it
              }}
              onDirections={() => {
                setPlanOpen(false);
                setPickerFocus('directions');
                setActivitiesOpen(true);
              }}
              onAction={(a) => {
                call.lessonPlanAction(a);
                if (a.kind === 'tick') track('call.lesson_plan_item', { item: a.id, how: 'manual' });
              }}
              onClose={() => setPlanOpen(false)}
            />
          </LessonPlanBoundary>
        )}
        <CallTiles
          layout={layout}
          dispatch={dispatch}
          replace={setLayout}
          available={available}
          tiles={tiles}
          aspects={{ remote: remoteCamSize, self: selfSize ?? localSize }}
        />
      </div>

      {/* Their shared screen's sound: its own element, so it plays whatever is on my stage. */}
      {remoteSharing && remoteState?.screen_audio && remote?.screenAudio && !legacyShare && (
        <CallAudio stream={remote.screenAudio} sinkId={call.devicePrefs.speakerId ?? null} testId="remote-screen-audio" />
      )}
      {call.screenStream && (
        <div className={`call-share-bar${Date.now() - theyDrawAt < 6000 ? ' drawing' : ''}`} data-testid="share-bar">
          <span>
            {Date.now() - theyDrawAt < 6000
              ? `✏️ ${call.annotations.lastRemoteName || otherName} is drawing on your screen`
              : '🖥️ You’re sharing your screen.'}
          </span>
          {call.screenAudio === 'none' && (
            <span className="call-share-note" data-testid="share-audio-note">🔇 {shareAudioNote('none', 'web')}</span>
          )}
          <button
            type="button"
            className="call-share-btn"
            data-testid="draw-on-my-screen"
            onClick={() => {
              dispatch({ type: 'preset', preset: 'screen' });
              setAnnotating(true);
            }}
          >
            ✏️ Draw on it
          </button>
          {desktopOverlay.shown && (
            <button type="button" className="call-share-btn" data-testid="desktop-overlay-draw" onClick={() => desktopOverlay.setDrawing(!desktopOverlay.drawing)}>
              {desktopOverlay.drawing ? '✋ Stop drawing on my screen' : '🖍️ Draw on my real screen'}
            </button>
          )}
          {annotationPipSupported() && !desktopOverlay.shown && (
            annotPip ? (
              <button type="button" className="call-share-btn" onClick={() => { annotPip.close(); setAnnotPip(null); }}>Close mini window</button>
            ) : (
              <button
                type="button"
                className="call-share-btn"
                data-testid="annot-pip"
                onClick={() => void openPip()}
                title={ANNOT_PIP_HINT}
              >
                {ANNOT_PIP_LABEL}
              </button>
            )
          )}
        </div>
      )}

      {(call.mediaProblems.audio || call.mediaProblems.video) && dismissedProblem !== problemKey && (
        <div className="call-media-toast">
          <MediaProblemCard problems={call.mediaProblems} pending={call.mediaPending} onRetry={retryMedia} compact />
          <button type="button" className="call-panel-close" aria-label="Dismiss" onClick={() => setDismissedProblem(problemKey)}>✕</button>
        </div>
      )}
      {call.noise.fallback && !noiseNoteDismissed && !devicesOpen && (
        <div className="call-media-toast" role="status" data-testid="noise-fallback-toast">
          <p className="call-noise-toast">{noiseFallbackNote(call.noise.fallback)}</p>
          <button type="button" className="call-panel-close" aria-label="Dismiss" onClick={() => setNoiseNoteDismissed(true)}>✕</button>
        </div>
      )}
      {activitiesOpen && (
        <ActivityPickerSheet
          mahjong
          running={call.activity && call.activity.phase !== 'done' ? call.activity.spec.title : null}
          prepared={
            iLead && callRelId
              ? {
                  studentName: otherName,
                  activities: prep.activities,
                  loading: prep.query.isLoading,
                  preparing: prep.preparing,
                  canPrepare: prep.data?.can_prepare !== false && !prep.prepare.isPending,
                  onMakeMore: () => prep.prepare.mutate(),
                  error: prep.prepare.isError
                    ? prep.prepare.error instanceof Error ? prep.prepare.error.message : 'Could not start'
                    : prep.data?.job?.status === 'failed' ? 'The last try failed — try again.' : null,
                }
              : null
          }
          focus={pickerFocus}
          bests={gameBests.bests}
          history={iLead ? null : gameHistory}
          chineseOnly={chineseOnly}
          onChineseOnly={(on) => {
            setChineseOnly(on);
            saveChineseOnly(on);
          }}
          onPick={(id, prepared) => {
            startActivityById(id, prepared);
            setActivitiesOpen(false);
            setPickerFocus(null);
          }}
          onClose={() => { setActivitiesOpen(false); setPickerFocus(null); }}
        />
      )}
      {presentOpen && (
        <PresentMaterialSheet
          onPick={(id) => {
            call.presentMaterial(id);
            setPresentOpen(false);
          }}
          onClose={() => setPresentOpen(false)}
        />
      )}
      {devicesSheet}
      {guestOpen && guestLinksHere && (
        <GuestInviteSheet callId={callId} guests={call.guests} roomError={call.roomError} where="in_call" onAction={call.guestAction} onClose={() => setGuestOpen(false)} />
      )}
      {guestLinksHere && !guestOpen && <GuestLobbyPrompt guests={call.guests} onAction={call.guestAction} onOpen={() => setGuestOpen(true)} />}

      <div className="call-controls" role="toolbar" aria-label="Call controls">
        <button type="button" className={`call-btn${call.micOn && call.hasMic ? '' : ' off'}`} onClick={call.toggleMic} aria-label={!call.hasMic ? 'Turn microphone on' : call.micOn ? 'Mute' : 'Unmute'} title={!call.hasMic ? 'Turn microphone on' : call.micOn ? 'Mute' : 'Unmute'} data-testid="call-mic">{call.micOn && call.hasMic ? '🎙️' : '🔇'}</button>
        <button type="button" className={`call-btn${call.camOn && call.hasCamera ? '' : ' off'}`} onClick={call.toggleCam} aria-label={!call.hasCamera ? 'Turn camera on' : call.camOn ? 'Camera off' : 'Camera on'} title="Camera" data-testid="call-cam">{call.camOn && call.hasCamera ? '📷' : '🚫'}</button>
        <button
          type="button"
          className={`call-btn${boardOnStage ? ' active' : ''}`}
          onClick={() => {
            if (!boardOnStage) track('call.board', { tile: 'text' });
            // They just opened it for both of us: my press (for the same reason) must not close it.
            else if (viewMode === 'same' && keepJustShared(theirViewRef.current, layout.main === 'draw' || layout.second === 'draw' ? 'draw' : 'text', Date.now())) return;
            dispatch(boardButton(layout, typeof window !== 'undefined' && window.innerWidth < 640));
          }}
          aria-label="Board"
          title="Board — type together, or draw (B)"
          data-testid="open-board"
        >
          📝
        </button>
        <button type="button" className={`call-btn${chatOnStage ? ' active' : ''}`} onClick={() => { if (!chatOnStage) track('call.board', { tile: 'chat' }); else if (viewMode === 'same' && keepJustShared(theirViewRef.current, 'chat', Date.now())) return; dispatch({ type: 'focus', tile: chatOnStage ? 'remote' : 'chat' }); }} aria-label="Chat" title="Chat (C)" data-testid="open-chat">
          💬{unread > 0 && !chatOnStage && <span className="call-badge">{unread}</span>}
        </button>
        {canShareScreen() && (
          <button type="button" className={`call-btn${call.screenStream ? ' active' : ''}`} onClick={() => void (call.screenStream ? call.stopScreenShare() : call.startScreenShare())} aria-label={call.screenStream ? 'Stop sharing' : 'Share screen'} title="Share screen">🖥️</button>
        )}
        <div className="call-more call-layout-wrap">
          <button type="button" className={`call-btn${layoutOpen ? ' active' : ''}`} onClick={() => setLayoutOpen((v) => !v)} aria-label="Layout" aria-expanded={layoutOpen} title="Layout" data-testid="open-layout">▦</button>
          {layoutOpen && (
            <div className="call-more-menu call-layout-menu" role="menu" data-testid="layout-menu">
              <div className="call-layout-presets">
                {PRESETS.filter((p) => p.id !== 'screen' || available.screen).map((p) => (
                  <button key={p.id} type="button" role="menuitem" onClick={() => { track('call.layout', { preset: p.id }); dispatch({ type: 'preset', preset: p.id }); setLayoutOpen(false); }} data-testid={`preset-${p.id}`}>
                    <span className={`call-preset-icon preset-${p.id}`} aria-hidden="true" />
                    <span>{p.label}</span>
                    <kbd>{p.key}</kbd>
                  </button>
                ))}
              </div>
              <div className="call-layout-open">
                {(['text', 'draw', 'chat'] as TileId[]).map((t) => (
                  <button key={t} type="button" role="menuitem" onClick={() => { dispatch({ type: 'focus', tile: t }); setLayoutOpen(false); }}>
                    {t === 'text' ? '📝 Board' : t === 'draw' ? '✏️ Draw' : '💬 Chat'}
                  </button>
                ))}
              </div>
              <div className="call-layout-cams" role="group" aria-label="Cameras over the board / screen">
                <span>Cameras</span>
                <button type="button" role="menuitemradio" aria-checked={layout.pip === 'pair'} className={layout.pip === 'pair' ? 'active' : ''} onClick={() => dispatch({ type: 'pip', pip: 'pair' })} data-testid="pip-pair">Together</button>
                <button type="button" role="menuitemradio" aria-checked={layout.pip === 'separate'} className={layout.pip === 'separate' ? 'active' : ''} onClick={() => dispatch({ type: 'pip', pip: 'separate' })} data-testid="pip-separate">Separate</button>
              </div>
              <label className="call-layout-toggle">
                <input type="checkbox" checked={layout.remoteFloat} onChange={(e) => dispatch({ type: 'remoteFloat', on: e.target.checked })} />
                Float {first}’s camera over the board / screen
              </label>
              <label className="call-layout-toggle">
                <input type="checkbox" checked={layout.dir === 'column'} onChange={(e) => dispatch({ type: 'dir', dir: e.target.checked ? 'column' : 'row' })} />
                Stack split panes
              </label>
            </div>
          )}
        </div>
        <div className="call-more">
          <button type="button" className="call-btn" onClick={() => setMoreOpen((v) => !v)} aria-label="More" aria-expanded={moreOpen}>⋯</button>
          {moreOpen && (
            <div className="call-more-menu" role="menu" onClick={() => setMoreOpen(false)}>
              <button type="button" role="menuitem" onClick={() => setPresentOpen(true)} data-testid="menu-present-material">📑 Present material</button>
              {guestLinksHere && <button type="button" role="menuitem" onClick={() => setGuestOpen(true)} data-testid="menu-invite-guest">🔗 Invite a guest{call.guests.length ? ` (${call.guests.length})` : ''}</button>}
              {/* Games write to the account (results, bests): not while a guest is in the call. */}
              {!guestInCall && <button type="button" role="menuitem" onClick={() => setActivitiesOpen(true)} data-testid="menu-activities">🎲 Activities</button>}
              {call.lessonPlan && <button type="button" role="menuitem" onClick={() => setPlanOpen(true)} data-testid="menu-lesson-plan">{LESSON_PLAN_MENU_LABEL}</button>}
              {canControlTimer(call.myUserId, call.tutorId) && (
                <button type="button" role="menuitem" onClick={() => setTimerOpenSignal((n) => n + 1)} data-testid="menu-timer">{TIMER_BUTTON_LABEL}</button>
              )}
              <button type="button" role="menuitem" onClick={() => setDevicesOpen(true)} data-testid="menu-devices">🎛️ Camera, mic &amp; speaker</button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={soundsOn}
                onClick={() => {
                  const next = !soundsOn;
                  setSoundsOn(next);
                  saveCallSounds(next);
                  track('call.sounds', { on: next });
                }}
                data-testid="menu-sounds"
              >
                {callSoundsLabel(soundsOn)}
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={popupsOn}
                onClick={() => {
                  const next = !popupsOn;
                  setPopupsOn(next);
                  saveCallPopups(next);
                  track('call.word_popups', { on: next });
                }}
                data-testid="menu-word-popups"
              >
                {callPopupsLabel(popupsOn)}
              </button>
              {call.hasCamera && <button type="button" role="menuitem" onClick={() => void call.flipCamera()}>🔄 Flip camera</button>}
              {CallRecorder.supported() && (
                <button type="button" role="menuitem" onClick={() => void (call.recording ? call.stopRecording() : call.startRecording())}>
                  {call.recording ? '⏹ Stop recording my mic' : '⏺ Record my mic'}
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => reloadRef.current('menu')} data-testid="menu-reload">
                {updateReady ? '↻ Reload — a new version is ready (you rejoin)' : '↻ Reload (you rejoin straight away)'}
              </button>
              <button type="button" role="menuitem" className="call-menu-leave" onClick={() => { trackLeft('call.leave'); void call.leave(); }} data-testid="menu-leave">🚪 Leave — the call goes on</button>
              {!call.turn && <div className="call-more-note">No TURN relay configured — calls on strict networks may not connect.</div>}
            </div>
          )}
        </div>
        <span className="call-controls-sep" aria-hidden="true" />
        <button
          type="button"
          className="call-btn leave"
          onClick={() => { trackLeft('call.leave'); void call.leave(); }}
          aria-label="Leave — the call continues"
          title="Leave — the call continues (rejoin any time, e.g. from another device)"
          data-testid="leave-call"
        >
          <span aria-hidden="true">🚪</span>
          <span className="call-btn-label">Leave</span>
        </button>
        <button
          type="button"
          className="call-btn end"
          onClick={() => setEndConfirm(true)}
          aria-label="End the call for everyone"
          title="End the call for everyone"
          data-testid="end-call"
        >
          📞
        </button>
        {endConfirm && (
          <div className="call-end-confirm" role="alertdialog" aria-label="End the call?" data-testid="end-confirm">
            <p>
              <strong>End the call for everyone?</strong>
              <br />
              To switch device or step away, <em>Leave</em> instead — the call goes on.
            </p>
            <div className="call-end-confirm-actions">
              <button type="button" className="btn btn-secondary" onClick={() => { setEndConfirm(false); trackLeft('call.leave'); void call.leave(); }} data-testid="end-confirm-leave">Just leave</button>
              <button type="button" className="btn btn-danger" onClick={() => { setEndConfirm(false); trackLeft('call.end'); void call.endForEveryone(); }} data-testid="end-confirm-end">End for everyone</button>
              <button type="button" className="btn btn-link" onClick={() => setEndConfirm(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default CallPage;
