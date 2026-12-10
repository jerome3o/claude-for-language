/**
 * "📞 Lesson with Minghui now · Join" — a slim bar at the top of every main screen, for the
 * student AND the tutor, from 10 minutes before a scheduled lesson until its end
 * (docs/VIDEO_CALLS.md "Scheduled lessons"; which lesson: `pickLessonBanner`,
 * shared/calls/scheduledLessons.ts). Rendered once in App.tsx, in the page flow (it pushes
 * the page down, so it never covers anything), and not on full-screen pages — a study
 * session, a call — so it is never over the rating buttons and never during a call.
 *
 * Join joins the relationship's live call when there is one, otherwise starts it (the way
 * the 📹 Video call button does). Offline it says joining needs the network. ✕ hides it for
 * that lesson (on this device).
 */

import { useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { pickCallBanner, pickLessonBanner, type LessonBanner as Banner } from '@shared/calls';
import { useAuth } from '../../contexts/AuthContext';
import { useNetwork } from '../../contexts/NetworkContext';
import { useLiveCalls } from '../../hooks/useLiveCalls';
import { useNow, useScheduledLessons } from '../../hooks/useScheduledLessons';
import { createCall, listCalls } from '../../api/calls';
import { track } from '../../services/analytics';
import { isImmersiveRoute } from '../nav/tabs';
import { useDismissedCalls } from '../calls/CallBanner';
import './LessonBanner.css';

// ---- lessons the user closed the banner for (this device)

const DISMISSED_KEY = 'lesson-banners-dismissed';
const listeners = new Set<() => void>();
let dismissedCache: string[] | null = null;

function readDismissed(): string[] {
  if (dismissedCache) return dismissedCache;
  try {
    const parsed = JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]');
    dismissedCache = Array.isArray(parsed) ? parsed : [];
  } catch {
    dismissedCache = [];
  }
  return dismissedCache!;
}

export function dismissLessonBanner(lessonId: string): void {
  dismissedCache = [...readDismissed().filter((id) => id !== lessonId), lessonId].slice(-100);
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissedCache));
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

function useDismissedLessons(): string[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readDismissed,
    readDismissed,
  );
}

// ---- Join: the relationship's live call, or a new one

export function useJoinLesson() {
  const navigate = useNavigate();
  const { isOnline } = useNetwork();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const join = async (relationshipId: string, props: { phase: string; role: string }) => {
    if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      track('lesson_banner.join', { ...props, live: false, offline: true });
      setError("You're offline — joining the lesson needs the network.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const live = (await listCalls({ relationshipId, live: true })).calls[0];
      const callId = live ? live.id : (await createCall({ relationship_id: relationshipId })).call.id;
      track('lesson_banner.join', { ...props, live: !!live, offline: false });
      if (!live) track('call.start', { solo: false });
      navigate(`/calls/${callId}`);
    } catch (err) {
      setError(err instanceof Error && err.message ? `Couldn't join: ${err.message}` : "Couldn't join the lesson — try again.");
    } finally {
      setBusy(false);
    }
  };
  return { join, busy, error, clearError: () => setError(null) };
}

// ---- the banner

export function LessonBannerView({ banner, onJoin, onDismiss, busy, error }: { banner: Banner; onJoin: () => void; onDismiss?: () => void; busy?: boolean; error?: string | null }) {
  return (
    <div className={`lesson-banner lesson-banner-${banner.phase}`} role="status" data-testid="lesson-banner">
      <div className="lesson-banner-row">
        <span className="lesson-banner-icon" aria-hidden="true">📞</span>
        <strong className="lesson-banner-title">{banner.title}</strong>
        <button type="button" className="lesson-banner-join" onClick={onJoin} disabled={busy} data-testid="lesson-banner-join">
          {busy ? 'Joining…' : 'Join'}
        </button>
        {onDismiss && (
          <button type="button" className="lesson-banner-close" onClick={onDismiss} aria-label="Hide for this lesson" data-testid="lesson-banner-close">
            ✕
          </button>
        )}
      </div>
      {error && (
        <div className="lesson-banner-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function LessonBanner() {
  const { user } = useAuth();
  const lessons = useScheduledLessons();
  const calls = useLiveCalls();
  const callDismissed = useDismissedCalls();
  const dismissed = useDismissedLessons();
  const now = useNow();
  const location = useLocation();
  const { join, busy, error } = useJoinLesson();
  const path = location.pathname;
  if (!user || !lessons.length || isImmersiveRoute(path)) return null;
  // Not for a relationship whose call I'm already in, nor one the call banner already announces.
  const hidden = calls.filter((c) => c.relationship_id && c.status === 'live' && (c.present_user_ids ?? []).includes(user.id)).map((c) => c.relationship_id!);
  const callBanner = pickCallBanner(calls, { myUserId: user.id, path, now, dismissed: callDismissed });
  if (callBanner?.relationship_id) hidden.push(callBanner.relationship_id);
  const banner = pickLessonBanner(lessons, { now, dismissed, hiddenRelationshipIds: hidden });
  if (!banner) return null;
  const role = lessons.find((l) => l.id === banner.lesson_id)?.my_role ?? 'student';
  return (
    <LessonBannerView
      banner={banner}
      busy={busy}
      error={error}
      onJoin={() => void join(banner.relationship_id, { phase: banner.phase, role })}
      onDismiss={() => dismissLessonBanner(banner.lesson_id)}
    />
  );
}
