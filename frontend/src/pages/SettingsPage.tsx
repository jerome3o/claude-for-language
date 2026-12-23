import { useState, useEffect, useCallback, useMemo } from 'react';
import { CardControlsSettings } from '../components/cardControls/CardControlsSettings';
import { SkipHandwritingSetting } from '../components/settings/SkipHandwritingSetting';
import { RevisionBoxSetting } from '../components/settings/RevisionBoxSetting';
import { StackRevisionsSetting } from '../components/settings/StackRevisionsSetting';
import { MiniGoalSetting } from '../components/settings/MiniGoalSetting';
import { RealVoicesSetting } from '../components/settings/RealVoicesSetting';
import { setCardPicturesEnabled, useCardPicturesEnabled } from '../services/noteImages';
import { NotificationsSection } from '../components/NotificationsSection';
import { ChatListeningSettings } from '../components/chat/ChatListeningSettings';
import { ChatSettingsSection } from '../components/ChatSettingsSection';
import { CardCheckSettingsSection } from '../components/CardCheckSettingsSection';
import { Link } from 'react-router-dom';
import { AuthedScreenshot } from '../components/AuthedScreenshot';
import { API_BASE, getAuthHeaders, getFeatureRequests, getFeatureRequest, addFeatureRequestComment, updateAppMode, updateLandingPage, updateStudyBudget, updateShareUsage } from '../api/client';
import { NewCardOrderSection } from '../components/settings/NewCardOrderSection';
import { AskClaudeLanguageSection } from '../components/settings/AskClaudeLanguageSection';
import { PodcastFeedSection } from '../components/settings/PodcastFeedSection';
import { SignOutSection } from '../components/settings/SignOutSection';
import { FeedbackSettingsSection } from '../components/settings/FeedbackSettingsSection';
import { DayRolloverSetting } from '../components/settings/DayRolloverSetting';
import { SentenceStyleSetting } from '../components/settings/SentenceStyleSetting';
import { ToneCheckSetting } from '../components/settings/ToneCheckSetting';
import { ListeningSpeedSetting } from '../components/settings/ListeningSpeedSetting';
import { readStudyBudget, readStudyBudgetInfo, writeStudyBudget } from '../services/studyBudget';
import { readWordTagsOn, writeWordTagsOn } from '../services/wordTags';
import { readNewCharShimmerOn, writeNewCharShimmerOn } from '../services/newCharacters';
import { readSpokenSkipReview, writeSpokenSkipReview } from '../services/spokenAnswerPrefs';
import { useHardMode, usePassHardMode, useSentencesByEar, writeHardMode, writePassHardMode, writeSentencesByEar } from '../services/hardModePrefs';
import { SENTENCES_BY_EAR_HINT, SENTENCES_BY_EAR_TITLE } from '@shared/study/sentenceRound';
import { studyFeel, useStudyFeelOn, writeStudyFeelOn } from '../services/studyFeel';
import { PASS_HARD_MODE_DESCRIPTION, PASS_HARD_MODE_OPTION, PASS_HARD_MODE_OPTION_HINT, PASS_HARD_MODE_TITLE } from '@shared/homework/pass-angles';
import { HARD_MODES, HARD_MODE_DESCRIPTION, HARD_MODE_OPTION, HARD_MODE_OPTION_HINT, HARD_MODE_TITLE } from '@shared/study/hardMode';
import { isSharingUsage, setSharingUsage, track } from '../services/analytics';
import { budgetSetByLabel } from '@shared/decks';
import { ReviewLoadCapField, reviewLoadCapValid } from '../components/ReviewLoadCapField';
import { BudgetStepper } from '../components/BudgetStepper';
import type { FeatureRequest, FeatureRequestComment } from '../api/client';
import { getAudioCacheStats } from '../services/audioCache';
import { saveBlobAs } from '../utils/download';
import { prefetchAllAudio, checkAudioCoverage, useAudioPrefetchProgress } from '../services/audioPrefetch';
import { getAudioQuality, classifyAudio, regenerateFallbackAudio } from '../api/client';
import type { AudioQualityStats } from '../api/client';
import { useNetwork } from '../contexts/NetworkContext';
import { useAuth } from '../contexts/AuthContext';
import { useNavRole } from '../components/nav/useNavRole';
import { useMaintenanceActions } from '../components/nav/useMaintenanceActions';
import { NavRow } from './MorePage';
import type { LandingPage } from '../types';
import { APP_MODE_OPTIONS, appModeSummary, parseAppMode, type AppLayout, type AppMode } from '@shared/nav/appMode';
import {
  getAudioRecords,
  clearAudioRecords,
  summarize,
  buildAudioDiagnosticsReport,
} from '../utils/audioDiagnostics';
import { copyTextToClipboard } from '../utils/clipboard';
import { hasNativeAudio, nativeBridgeVersion, describeNativeBridge } from '../utils/audioPlayback';
import type { NativeBridgeState } from '../utils/audioPlayback';
import {
  useNativeCompressionPref,
  setNativeCompressionPref,
  useNativeKeepAwakePref,
  setNativeKeepAwakePref,
} from '../services/nativeAudioPrefs';
import './MorePage.css';
import './SettingsPage.css';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  return `${days}d ago`;
}

const STATUS_LABELS: Record<string, string> = {
  new: 'New',
  in_progress: 'In Progress',
  agent_working: 'Agent Working',
  done: 'Done',
  declined: 'Declined',
};

function FeatureRequestDetail({ requestId, onClose }: { requestId: string; onClose: () => void }) {
  const [request, setRequest] = useState<FeatureRequest | null>(null);
  const [comments, setComments] = useState<FeatureRequestComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      const data = await getFeatureRequest(requestId);
      setRequest(data.request);
      setComments(data.comments);
    } catch (err) {
      console.error('Failed to load feature request:', err);
    }
  }, [requestId]);

  useEffect(() => { loadDetail(); }, [loadDetail]);

  const handleAddComment = async () => {
    if (!newComment.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await addFeatureRequestComment(requestId, newComment.trim());
      setNewComment('');
      loadDetail();
    } catch (err) {
      console.error('Failed to add comment:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!request) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal feature-request-detail-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Feature Request</h2>
          <button className="modal-close" onClick={onClose}>&times;</button>
        </div>

        <div className="feature-request-content">{request.content}</div>

        <div className="feature-request-meta">
          <span className={`feature-request-status status-${request.status}`}>
            {STATUS_LABELS[request.status] || request.status}
          </span>
          <KindBadge kind={request.kind} />
          <span>{timeAgo(request.created_at)}</span>
          {request.page_context && !request.context_line && <span>from {request.page_context}</span>}
        </div>
        {request.context_line && <div className="feature-request-context" data-testid="feature-request-context">{request.context_line}</div>}
        {request.context?.recent_events && request.context.recent_events.length > 0 && (
          <div className="feature-request-context">Just before: {request.context.recent_events.slice(-6).join(' → ')}</div>
        )}

        {request.screenshot_url && (
          <div style={{ marginTop: '0.75rem' }}>
            <AuthedScreenshot
              path={request.screenshot_url}
              style={{ maxWidth: '100%', maxHeight: '60dvh', objectFit: 'contain', border: '1px solid var(--border-color, #ccc)', borderRadius: 4 }}
            />
          </div>
        )}

        {comments.length > 0 && (
          <div className="feature-request-comments">
            <h3 style={{ fontSize: '0.9rem', marginBottom: '0.5rem' }}>Comments</h3>
            {comments.map((c) => (
              <div key={c.id} className="feature-request-comment">
                <div className="feature-request-comment-author">
                  {c.author_name} · {timeAgo(c.created_at)}
                </div>
                <div className="feature-request-comment-content">{c.content}</div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: '1rem' }}>
          <textarea
            className="feedback-textarea"
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder="Add a comment..."
            rows={2}
            disabled={isSubmitting}
          />
          <div className="feedback-actions">
            <button
              className="btn btn-primary"
              onClick={handleAddComment}
              disabled={!newComment.trim() || isSubmitting}
            >
              {isSubmitting ? 'Sending...' : 'Comment'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * One status line. Audio downloads itself after every sync (see
 * services/audioPrefetch.ts); this only says how far along that is and offers
 * "Download now" when something is still missing.
 */
function OfflineAudioLine() {
  const { isOnline } = useNetwork();
  const progress = useAudioPrefetchProgress();
  const [deviceCount, setDeviceCount] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    getAudioCacheStats().then((s) => setDeviceCount(s.count)).catch(() => setDeviceCount(0));
  }, [progress.status]);

  // Ask the server what we should have (needs a connection; silent otherwise)
  useEffect(() => {
    checkAudioCoverage().finally(() => setChecked(true));
  }, []);

  const isDownloading = progress.status === 'running';
  const haveManifest = progress.manifestTotal > 0;
  const missing = haveManifest ? Math.max(0, progress.manifestTotal - progress.cachedCount) : 0;

  let text: string;
  if (isDownloading) {
    text = `Audio for your words: downloading… ${progress.done}/${progress.total}`;
  } else if (haveManifest) {
    text = `Audio for your words: ${progress.cachedCount} of ${progress.manifestTotal} clips on this device${missing === 0 ? ' ✓' : ''}`;
  } else if (deviceCount !== null && checked) {
    text = `Audio for your words: ${deviceCount} clip${deviceCount === 1 ? '' : 's'} on this device`;
  } else {
    text = 'Audio for your words: checking…';
  }

  return (
    <div className="settings-section settings-audio-line" data-testid="offline-audio">
      <span>{text}</span>
      {!isDownloading && missing > 0 && (
        <button
          type="button"
          className="settings-link-btn"
          onClick={() => { prefetchAllAudio({ force: true }); }}
          disabled={!isOnline}
          title={!isOnline ? 'Requires internet connection' : ''}
        >
          Download now
        </button>
      )}
      {progress.status === 'done' && progress.failed > 0 && (
        <span className="settings-audio-warn">{progress.failed} failed — will retry on the next sync.</span>
      )}
    </div>
  );
}

/**
 * Which TTS provider made the stored clips. The Google fallback is a different
 * voice at half the bitrate with time-stretched slow speech — the "crunchy"
 * audio — so this counts those clips, classifies the ones stored before the
 * provider was recorded, and queues their replacement.
 */
function AudioQualityPanel() {
  const { isOnline } = useNetwork();
  const [stats, setStats] = useState<AudioQualityStats | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'classify' | 'regenerate' | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStats(await getAudioQuality());
      setLoadError(null);
    } catch (err) {
      // Say so rather than sitting on "Loading…" forever.
      setStats(null);
      setLoadError(err instanceof Error ? err.message : 'Could not load audio quality');
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const total = (pick: (c: AudioQualityStats['notes']) => number) =>
    stats ? pick(stats.notes) + pick(stats.clues) + pick(stats.sentences) : 0;
  const fallback = total((c) => c.gtts);
  const unknown = total((c) => c.unknown);
  const good = total((c) => c.minimax);

  const handleClassify = async () => {
    setBusy('classify');
    setStatus('Checking clips…');
    let checked = 0;
    let found = 0;
    try {
      // Bounded per call; keep going until the server says nothing is left.
      for (let round = 0; round < 200; round++) {
        const result = await classifyAudio(300);
        checked += result.classified;
        found += result.found_fallback;
        setStatus(`Checked ${checked} clips, ${found} are fallback audio…`);
        if (!result.remaining || result.classified === 0) break;
      }
      setStatus(`Checked ${checked} clips — ${found} are low-quality fallback audio.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Check failed');
    } finally {
      setBusy(null);
      load();
    }
  };

  const handleRegenerate = async () => {
    setBusy('regenerate');
    setStatus('Queueing…');
    let queued = 0;
    try {
      for (let round = 0; round < 50; round++) {
        const result = await regenerateFallbackAudio(250);
        queued += result.queued;
        setStatus(`Queued ${queued} clips for regeneration…`);
        if (result.queued === 0 || result.remaining <= queued) break;
      }
      setStatus(
        `Queued ${queued} clips. They regenerate in the background over the next while; ` +
        'new audio arrives on the next sync and downloads automatically.'
      );
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Could not queue regeneration');
    } finally {
      setBusy(null);
      load();
    }
  };

  return (
    <div className="settings-section">
      <h2>Audio Quality</h2>
      <p className="settings-section-desc" style={{ marginBottom: '0.5rem' }}>
        Clips are normally generated by MiniMax. When it was rate-limited, some
        fell back to Google — a different voice at half the quality that sounds
        crunchy. Those can be found and regenerated here.
      </p>

      {stats === null ? (
        <p style={{ fontSize: '0.85rem', color: loadError ? '#b45309' : 'var(--color-text-light)' }}>
          {!isOnline ? 'Requires internet connection.' : loadError ?? 'Loading…'}
        </p>
      ) : (
        <p style={{ fontSize: '0.85rem', marginBottom: '0.75rem' }}>
          <strong>{fallback}</strong> low-quality fallback clip{fallback === 1 ? '' : 's'},{' '}
          {good} good, {unknown} not yet checked.
          {' '}<span style={{ color: 'var(--color-text-light)' }}>
            (words {stats.notes.gtts}, card sentences {stats.clues.gtts}, sentence sets {stats.sentences.gtts})
          </span>
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button
          className="btn btn-secondary"
          onClick={handleClassify}
          disabled={busy !== null || !isOnline || unknown === 0}
          title={unknown === 0 ? 'Every clip has been checked' : ''}
        >
          {busy === 'classify' ? 'Checking…' : `Check ${unknown} Unchecked Clips`}
        </button>
        <button
          className="btn btn-primary"
          onClick={handleRegenerate}
          disabled={busy !== null || !isOnline || fallback === 0}
          title={fallback === 0 ? 'No fallback clips to regenerate' : ''}
        >
          {busy === 'regenerate' ? 'Queueing…' : `Regenerate ${fallback} Clips`}
        </button>
      </div>

      {status && (
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-light)', marginTop: '0.5rem' }}>
          {status}
        </div>
      )}
    </div>
  );
}

function describeEffect(state: NativeBridgeState): string {
  switch (state.effect) {
    case 'on':
      return 'compressor active';
    case 'unavailable':
      return 'compressor unavailable on this device';
    case 'unsupported':
      return 'compressor needs Android 9+';
    default:
      return 'compressor off';
  }
}

/**
 * Tuning for the Android app's native player (see services/nativeAudioPrefs.ts).
 * Only rendered inside the app; a browser has nothing to tune. Each toggle is
 * an experiment Jerome can A/B on the phone, and the status line says what the
 * app is actually doing so the report and the ear can be lined up.
 */
function NativePlaybackPanel() {
  const compression = useNativeCompressionPref();
  const keepAwake = useNativeKeepAwakePref();
  const [state, setState] = useState<NativeBridgeState | null>(() => describeNativeBridge());

  useEffect(() => {
    if (!hasNativeAudio()) return;
    const id = setInterval(() => setState(describeNativeBridge()), 2000);
    return () => clearInterval(id);
  }, []);

  if (!hasNativeAudio()) return null;
  const version = nativeBridgeVersion();

  return (
    <div className="settings-section">
      <h2>Native Playback (Android app)</h2>
      {version < 2 ? (
        <p className="settings-section-desc">
          This version of the app can only play clips. Update it (Obtainium) to get the
          compressor, the keep-awake stream, the clip cache, and playback measurement.
        </p>
      ) : (
        <>
          <p className="settings-section-desc" style={{ marginBottom: '0.5rem' }}>
            Two experiments for popping and crackly clips. Flip one, play a few cards,
            then copy the report below — each clip records which were on.
          </p>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minHeight: '44px', fontSize: '0.9rem' }}>
            <input
              type="checkbox"
              checked={compression}
              onChange={(e) => {
                setNativeCompressionPref(e.target.checked);
                track('settings.change', { setting: 'audio_compression', value: e.target.checked });
                setState(describeNativeBridge());
              }}
            />
            <span>
              <strong>Compress &amp; limit</strong> — evens out the speech level and keeps peaks
              off the speaker's ceiling, so it plays loud without crackle.
            </span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minHeight: '44px', fontSize: '0.9rem' }}>
            <input
              type="checkbox"
              checked={keepAwake}
              onChange={(e) => {
                setNativeKeepAwakePref(e.target.checked);
                track('settings.change', { setting: 'audio_keep_awake', value: e.target.checked });
                setState(describeNativeBridge());
              }}
            />
            <span>
              <strong>Keep audio output awake</strong> — holds the output open while studying
              so the first clip after a pause doesn't start on a cold output and pop.
              Doesn't interrupt other apps' music, and pauses while any app uses the mic.
            </span>
          </label>
          {state && (
            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-light)', marginTop: '0.5rem' }}>
              Now: {describeEffect(state)}; output{' '}
              {state.output_held ? 'held open' : state.recording_active ? 'paused while the mic is in use' : 'idle'}
              ; route {state.route}; volume {state.volume}/{state.volume_max}
              ; {state.cached_clips} clips in the app cache.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Playback quality report. Every clip is measured as it plays (see
 * utils/audioDiagnostics.ts); this surfaces the tally and copies the detail
 * out, so "the audio sounds choppy" can be handed over as numbers.
 */
function AudioDiagnosticsPanel() {
  const [status, setStatus] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  // Re-read on mount and whenever the user acts; records accumulate while
  // studying, so a stale count here would be misleading.
  const records = useMemo(() => getAudioRecords(), [tick]);
  const summary = useMemo(() => summarize(records), [records]);

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 2000);
    return () => clearInterval(id);
  }, []);

  const handleCopy = async () => {
    const report = buildAudioDiagnosticsReport();
    if (await copyTextToClipboard(report)) {
      setStatus(`Copied ${records.length} clips (${(report.length / 1024).toFixed(1)} KB). Paste it into the Claude chat.`);
      return;
    }
    console.log('[audioDiagnostics]', report);
    setStatus('Could not access the clipboard — printed to the debug console instead.');
  };

  const handleClear = () => {
    clearAudioRecords();
    setTick((t) => t + 1);
    setStatus('Cleared. Play some cards, then copy the report.');
  };

  return (
    <div className="settings-section">
      <h2>Playback Quality</h2>
      <p className="settings-section-desc" style={{ marginBottom: '0.5rem' }}>
        If audio sounds choppy, clear this, play the cards that sound bad, then
        copy the report and paste it into the Claude chat.
      </p>

      {records.length === 0 ? (
        <p style={{ fontSize: '0.85rem', color: 'var(--color-text-light)' }}>
          No clips measured yet.
        </p>
      ) : (
        <p style={{ fontSize: '0.85rem', marginBottom: '0.75rem' }}>
          {summary.clips} clips measured — <strong>{summary.choppy_clips} choppy</strong>
          {summary.truncated_clips > 0 ? `, ${summary.truncated_clips} cut short` : ''}
          {summary.errored > 0 ? `, ${summary.errored} failed` : ''}.
          {' '}{summary.from_network} of {summary.clips} streamed instead of playing from the cache.
          {summary.low_bitrate_clips > 0
            ? ` ${summary.low_bitrate_clips} played low-quality fallback audio — see Audio Quality above.`
            : ''}
          {summary.worst_gap_ms > 0 ? ` Worst gap ${summary.worst_gap_ms} ms.` : ''}
        </p>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button className="btn btn-secondary" onClick={handleCopy} disabled={records.length === 0}>
          Copy Audio Report
        </button>
        <button className="btn btn-secondary" onClick={handleClear}>
          Clear
        </button>
      </div>

      {status && (
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-light)', marginTop: '0.5rem' }}>
          {status}
        </div>
      )}
    </div>
  );
}

/** 🐛 Bug / 💬 Feedback on in-app feedback items (docs/FEEDBACK.md); nothing on classic requests. */
function KindBadge({ kind }: { kind?: string }) {
  if (kind !== 'bug' && kind !== 'feedback') return null;
  return <span className={`feature-request-kind kind-${kind}`}>{kind === 'bug' ? '🐛 Bug' : '💬 Feedback'}</span>;
}

function FeatureRequestsSection() {
  const { user } = useAuth();
  const [requests, setRequests] = useState<FeatureRequest[]>([]);
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  // Admins: everyone's requests and feedback (the author always sees their own).
  const [everyone, setEveryone] = useState(false);

  const loadRequests = useCallback(async () => {
    try {
      const data = await getFeatureRequests({ all: everyone });
      setRequests(data);
    } catch (err) {
      console.error('Failed to load feature requests:', err);
    }
  }, [everyone]);

  useEffect(() => { loadRequests(); }, [loadRequests]);

  return (
    <div className="settings-section">
      <h2>Feature Requests</h2>
      <p className="settings-section-desc">
        Your submitted feedback and feature requests. Send new ones from More → Send feedback, the 💬 button, or by shaking your phone.
      </p>
      {!!user?.is_admin && (
        <div className="feature-requests-scope" role="tablist">
          <button type="button" role="tab" aria-selected={!everyone} className={!everyone ? 'is-on' : ''} onClick={() => setEveryone(false)}>Mine</button>
          <button type="button" role="tab" aria-selected={everyone} className={everyone ? 'is-on' : ''} onClick={() => setEveryone(true)} data-testid="feature-requests-everyone">Everyone</button>
        </div>
      )}

      {requests.length === 0 ? (
        <p style={{ color: 'var(--color-text-light)', fontSize: '0.9rem' }}>
          No feature requests yet. Use the 💬 button in the bottom-right corner to submit feedback.
        </p>
      ) : (
        <div className="feature-requests-list">
          {requests.map((req) => (
            <div
              key={req.id}
              className="feature-request-card"
              onClick={() => setSelectedRequestId(req.id)}
            >
              <div className="feature-request-header">
                <span className={`feature-request-status status-${req.status}`}>
                  {STATUS_LABELS[req.status] || req.status}
                </span>
                <KindBadge kind={req.kind} />
                {everyone && <span className="feature-request-author">{req.user_name || req.user_email}</span>}
              </div>
              <div className="feature-request-body">
                <div className="feature-request-content">
                  {req.content.length > 150 ? req.content.slice(0, 150) + '...' : req.content}
                </div>
                {req.screenshot_url && req.kind && req.kind !== 'request' && (
                  <AuthedScreenshot path={req.screenshot_url} thumb />
                )}
              </div>
              <div className="feature-request-meta">
                <span>{timeAgo(req.created_at)}</span>
                {req.comment_count > 0 && <span>{req.comment_count} comment{req.comment_count !== 1 ? 's' : ''}</span>}
                {(req.context_line || req.page_context) && <span>from {req.context_line || req.page_context}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedRequestId && (
        <FeatureRequestDetail
          requestId={selectedRequestId}
          onClose={() => { setSelectedRequestId(null); loadRequests(); }}
        />
      )}
    </div>
  );
}

const LANDING_OPTIONS: { value: LandingPage | ''; label: string; tutorOnly?: boolean }[] = [
  { value: '', label: 'Automatic' },
  { value: 'study', label: 'Study' },
  { value: 'students', label: 'Students', tutorOnly: true },
  { value: 'decks', label: 'Decks' },
];

/**
 * The daily new-card budget: ONE pair of numbers for every deck, filled from
 * the top of the deck queue down (shared/decks/budget.ts). This is the lever
 * that controls the daily workload; a tutor can send any amount of homework.
 */
/**
 * Settings → Advanced → "Share usage data to help improve the app" (on by default):
 * which screens and features are used, never content (docs/ANALYTICS.md). Off
 * stops recording on this device at once and deletes what the server holds.
 */
function UsageDataSection() {
  const { user, refreshUser } = useAuth();
  const [on, setOn] = useState(() => user?.share_usage ?? isSharingUsage());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (typeof user?.share_usage === 'boolean') setOn(user.share_usage);
  }, [user?.share_usage]);

  const change = async (next: boolean) => {
    setSaving(true);
    setError(null);
    const before = on;
    setOn(next);
    if (!next) track('settings.analytics', { on: false });
    try {
      await updateShareUsage(next);
      setSharingUsage(next);
      if (next) track('settings.analytics', { on: true });
      await refreshUser();
    } catch (err) {
      setOn(before);
      setError(err instanceof Error && navigator.onLine ? err.message : 'You are offline — try again when you have a connection.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-section" data-testid="usage-data">
      <h2>Usage data</h2>
      <label className="settings-toggle-row">
        <input
          type="checkbox"
          checked={on}
          disabled={saving}
          onChange={(e) => void change(e.target.checked)}
          data-testid="usage-data-toggle"
        />
        <span>Share usage data to help improve the app</span>
      </label>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>
        {on
          ? 'Which screens and features you use — never your messages, cards or recordings.'
          : 'Off — nothing is recorded, and what was collected has been deleted.'}
      </p>
      {error && <div className="export-error">{error}</div>}
    </div>
  );
}

/**
 * Settings → Study → "Hard mode" (Off by default, per device; services/hardModePrefs.ts, also the study
 * header's 🎯 chip): the question's own answer checked first, then the Sentence round, then the answer
 * (shared/study/hardMode.ts). Off · Red cards only · All cards.
 */
function HardModeSetting() {
  const mode = useHardMode();
  return (
    <fieldset className="settings-hard-mode" style={{ marginTop: '1rem', border: 0, padding: 0 }} data-testid="hard-mode-setting">
      <legend style={{ fontWeight: 600 }}>🎯 {HARD_MODE_TITLE}</legend>
      <p className="settings-section-desc" style={{ marginTop: '0.25rem' }}>{HARD_MODE_DESCRIPTION}</p>
      {HARD_MODES.map((m) => (
        <label key={m} className="settings-toggle-row" style={{ alignItems: 'flex-start' }}>
          <input
            type="radio"
            name="hard-mode"
            value={m}
            checked={mode === m}
            onChange={() => {
              writeHardMode(m);
              track('settings.change', { setting: 'hard_mode', value: m });
              track('study.hard_mode', { action: 'set', mode: m, where: 'settings' });
            }}
            data-testid={`hard-mode-setting-${m}`}
          />
          <span>
            {HARD_MODE_OPTION[m]}
            <span className="settings-section-desc" style={{ display: 'block', margin: 0 }}>{HARD_MODE_OPTION_HINT[m]}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Settings → Study → "Sentences by ear in Hard mode" (ON by default, per device; services/hardModePrefs.ts):
 * the Sentence round's read exercises become listen ones when the sentence has a clip — hear it, say what
 * it means in English (shared/study/sentenceRound.ts; docs/STUDY_SESSION.md "Sentences by ear").
 */
function SentencesByEarSetting() {
  const on = useSentencesByEar();
  return (
    <label className="settings-toggle-row" style={{ marginTop: '0.75rem', alignItems: 'flex-start' }}>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          writeSentencesByEar(e.target.checked);
          track('settings.change', { setting: 'sentences_by_ear', value: e.target.checked ? 'on' : 'off' });
        }}
        data-testid="sentences-by-ear-toggle"
      />
      <span>
        👂 {SENTENCES_BY_EAR_TITLE}
        <span className="settings-section-desc" style={{ display: 'block', margin: 0 }}>{SENTENCES_BY_EAR_HINT}</span>
      </span>
    </label>
  );
}

/**
 * Settings → Study → "Haptics and sounds on right answers" (on by default, per device; services/studyFeel.ts):
 * a firm buzz + chime when Hard mode's check is right, a sentence is said right, the round is done.
 */
function StudyFeelSetting() {
  const on = useStudyFeelOn();
  return (
    <label className="settings-toggle-row" style={{ marginTop: '0.75rem' }}>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          writeStudyFeelOn(e.target.checked);
          track('settings.change', { setting: 'study_feel', value: e.target.checked ? 'on' : 'off' });
          if (e.target.checked) studyFeel('success');
        }}
        data-testid="study-feel-toggle"
      />
      <span>📳 Haptics and sounds on right answers</span>
    </label>
  );
}

/**
 * Settings → Study → "Hard mode in homework" (docs/HOMEWORK.md §3e): the one-off pass's own setting,
 * per device, All by default (services/hardModePrefs.ts `usePassHardMode`, also the pass header's 🎯
 * chip) — the session's setting above is untouched.
 */
function PassHardModeSetting() {
  const mode = usePassHardMode();
  return (
    <fieldset className="settings-hard-mode" style={{ marginTop: '1rem', border: 0, padding: 0 }} data-testid="pass-hard-mode-setting">
      <legend style={{ fontWeight: 600 }}>🎯 {PASS_HARD_MODE_TITLE}</legend>
      <p className="settings-section-desc" style={{ marginTop: '0.25rem' }}>{PASS_HARD_MODE_DESCRIPTION}</p>
      {HARD_MODES.map((m) => (
        <label key={m} className="settings-toggle-row" style={{ alignItems: 'flex-start' }}>
          <input
            type="radio"
            name="pass-hard-mode"
            value={m}
            checked={mode === m}
            onChange={() => {
              writePassHardMode(m);
              track('settings.change', { setting: 'pass_hard_mode', value: m });
              track('homework.pass_hard_mode', { mode: m, where: 'settings' });
            }}
            data-testid={`pass-hard-mode-setting-${m}`}
          />
          <span>
            {PASS_HARD_MODE_OPTION[m]}
            <span className="settings-section-desc" style={{ display: 'block', margin: 0 }}>{PASS_HARD_MODE_OPTION_HINT[m]}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Settings → Study → "Skip the review — submit spoken answers as soon as I stop" (off by default):
 * off, the 🎤 on a typing card shows what was said first (🔁 Retry · ✏️ Edit · ✓ Submit); on, it is
 * checked as soon as he stops.
 */
function SpokenAnswerSection() {
  const [on, setOn] = useState(readSpokenSkipReview);
  return (
    <div className="settings-section" data-testid="spoken-answers">
      <h2>Study</h2>
      <DayRolloverSetting />
      <label className="settings-toggle-row">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            writeSpokenSkipReview(next);
            track('settings.change', { setting: 'spoken_auto_submit', value: next ? 'on' : 'off' });
          }}
          data-testid="spoken-auto-submit-toggle"
        />
        <span>Skip the review — submit spoken answers as soon as I stop</span>
      </label>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>
        {on
          ? 'On the typing cards, 🎤 checks what you said as soon as you stop.'
          : 'On the typing cards, 🎤 shows what you said first — Retry, Edit or Submit it.'}
      </p>
      <ToneCheckSetting />
      <ListeningSpeedSetting />
      <HardModeSetting />
      <SentencesByEarSetting />
      <SentenceStyleSetting />
      <StudyFeelSetting />
      <PassHardModeSetting />
      <WordTagsSetting />
      <CardPicturesSetting />
      <NewCharShimmerSetting />
      <CardControlsSettings />
      <MiniGoalSetting />
      <RevisionBoxSetting />
      <StackRevisionsSetting />
      <SkipHandwritingSetting />
      <RealVoicesSetting />
    </div>
  );
}

/**
 * Settings → Study → "Show pictures on cards" (on by default, per device): a note's picture shows
 * with the English on meaning → hanzi cards and on the answer side of the others
 * (shared/cards/note-image.ts).
 */
function CardPicturesSetting() {
  const on = useCardPicturesEnabled();
  return (
    <>
      <label className="settings-toggle-row" style={{ marginTop: '1rem' }}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            const next = e.target.checked;
            setCardPicturesEnabled(next);
            track('settings.change', { setting: 'card_pictures', value: next ? 'on' : 'off' });
          }}
          data-testid="card-pictures-toggle"
        />
        <span>Show pictures on cards</span>
      </label>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>
        {on
          ? 'A card’s picture shows with the English when you write the Chinese, and on the answer side of the other cards — never where it would give the answer away.'
          : 'Off — cards show no pictures.'}
      </p>
    </>
  );
}

/**
 * Settings → Study → "Word tags on the answer" (on by default, per device): the small pills
 * under the meaning — part of speech, register, measure word, HSK level (docs/STUDY_SESSION.md
 * "Word tags").
 */
function WordTagsSetting() {
  const [on, setOn] = useState(readWordTagsOn);
  return (
    <>
      <label className="settings-toggle-row" style={{ marginTop: '1rem' }}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            writeWordTagsOn(next);
            track('settings.change', { setting: 'word_tags', value: next ? 'on' : 'off' });
          }}
          data-testid="word-tags-toggle"
        />
        <span>Word tags on the answer</span>
      </label>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>
        {on
          ? 'Small tags under the meaning: noun / verb, polite / colloquial, measure word, HSK level. Tap one to see what it means.'
          : 'Off — the answer shows just the word, pinyin and meaning.'}
      </p>
    </>
  );
}

/**
 * Settings → Study → "Shimmer new characters" (on by default, per device): a character never
 * seen on a reviewed card shimmers on the study card (shared/study/newCharacters.ts).
 */
function NewCharShimmerSetting() {
  const [on, setOn] = useState(readNewCharShimmerOn);
  return (
    <>
      <label className="settings-toggle-row" style={{ marginTop: '1rem' }}>
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            writeNewCharShimmerOn(next);
            track('settings.change', { setting: 'new_char_shimmer', value: next ? 'on' : 'off' });
          }}
          data-testid="new-char-shimmer-toggle"
        />
        <span>Shimmer new characters</span>
      </label>
      <p className="settings-section-desc" style={{ marginTop: '0.4rem' }}>
        {on ? NEW_CHAR_SHIMMER_ON_DESC : NEW_CHAR_SHIMMER_OFF_DESC}
      </p>
    </>
  );
}

const NEW_CHAR_SHIMMER_ON_DESC = 'A character you have never studied before shimmers softly on the card, so you can see it is new.';
const NEW_CHAR_SHIMMER_OFF_DESC = 'Off — new characters look like every other character.';

function DailyBudgetSection() {
  const { user, refreshUser } = useAuth();
  const initial = useMemo(() => ({
    new_cards_per_day: user?.new_cards_per_day ?? readStudyBudget().new_cards_per_day,
    secondary_cards_per_day: user?.secondary_cards_per_day ?? readStudyBudget().secondary_cards_per_day,
  }), [user?.new_cards_per_day, user?.secondary_cards_per_day]);
  // "Set by Minghui · 3 Oct" while the numbers are the tutor's (they can still be changed here).
  const info = user?.study_budget ?? readStudyBudgetInfo();
  // "Pause new cards on heavy days" (shared/decks/review-load.ts): null = off.
  const initialCap = info?.pause_new_when_reviews_over ?? null;
  const [primary, setPrimary] = useState(initial.new_cards_per_day);
  const [secondary, setSecondary] = useState(initial.secondary_cards_per_day);
  const [cap, setCap] = useState<number | null>(initialCap);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setPrimary(initial.new_cards_per_day); setSecondary(initial.secondary_cards_per_day); }, [initial]);
  useEffect(() => { setCap(initialCap); }, [initialCap]);
  const capChanged = cap !== initialCap;
  const dirty = primary !== initial.new_cards_per_day || secondary !== initial.secondary_cards_per_day || capChanged;
  const setBy = budgetSetByLabel(info, info?.set_at ? new Date(info.set_at).getTimezoneOffset() : 0);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const numbersChanged = primary !== initial.new_cards_per_day || secondary !== initial.secondary_cards_per_day;
      // Only what changed: switching the pause alone leaves the numbers (and "Set by …") as they are.
      const next = await updateStudyBudget({
        ...(numbersChanged || !capChanged ? { new_cards_per_day: primary, secondary_cards_per_day: secondary } : {}),
        ...(capChanged ? { pause_new_when_reviews_over: cap } : {}),
      });
      if (numbersChanged) track('settings.change', { setting: 'study_budget', value: primary });
      if (capChanged) track('settings.change', { setting: 'review_load_cap', value: cap ?? 'off' });
      writeStudyBudget(next);
      await refreshUser();
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-section" data-testid="daily-budget">
      <h2>New cards a day</h2>
      <p className="settings-section-desc">
        One budget for all your decks, filled from the top of your deck list down. Your tutor can send as much homework as she likes; this is what decides your daily load.
      </p>
      {setBy && <p className="settings-budget-set-by" data-testid="budget-set-by">{setBy}</p>}
      <BudgetStepper tone="primary" label="New words" hint="Words you have never seen (blue)" value={primary} onChange={setPrimary} disabled={saving} testId="budget-primary" />
      <BudgetStepper tone="secondary" label="Extra cards" hint="More card types of words you have started (purple)" value={secondary} onChange={setSecondary} disabled={saving} testId="budget-secondary" />
      <ReviewLoadCapField
        value={cap}
        onChange={setCap}
        disabled={saving}
        testId="review-cap"
        hint="On a day with more reviews due than this you get no new cards — nothing from Up next either — just the reviews. ⚡ bumps, homework and Study 10 more still work."
      />
      <div className="feedback-actions">
        <button className="btn btn-primary" onClick={save} disabled={saving || !dirty || !reviewLoadCapValid(cap)} data-testid="budget-save">
          {saving ? 'Saving…' : saved ? 'Saved ✓' : 'Save'}
        </button>
      </div>
      {error && <div className="export-error">{error}</div>}
    </div>
  );
}

/**
 * "Use the app as" (users.app_mode, shared/nav/appMode.ts): the learner's or the teacher's tabs and opening
 * page. On the account, so the web and the Lab app agree.
 */
function AppModeSection({ layout }: { layout: AppLayout }) {
  const { user, refreshUser } = useAuth();
  const stored = parseAppMode(user?.app_mode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async (next: AppMode | '') => {
    if ((stored ?? '') === next) return;
    setSaving(true);
    setError(null);
    try {
      await updateAppMode(next === '' ? null : next);
      track('settings.change', { setting: 'app_mode', value: next || 'auto' });
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-section" data-testid="app-mode">
      <h2>Use the app as</h2>
      <p className="settings-section-desc">{appModeSummary(stored, layout)}</p>
      <div className="settings-segmented" role="radiogroup" aria-label="Use the app as">
        {APP_MODE_OPTIONS.map((o) => (
          <button
            key={o.value || 'auto'}
            type="button"
            role="radio"
            aria-checked={(stored ?? '') === o.value}
            className={`settings-segment${(stored ?? '') === o.value ? ' selected' : ''}`}
            onClick={() => choose(o.value)}
            disabled={saving}
          >
            {o.label}
          </button>
        ))}
      </div>
      {error && <div className="export-error">{error}</div>}
    </div>
  );
}

function StartOnSection({ hasStudents }: { hasStudents: boolean }) {
  const { user, refreshUser } = useAuth();
  const [value, setValue] = useState<LandingPage | ''>(user?.landing_page ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setValue(user?.landing_page ?? ''); }, [user?.landing_page]);

  const choose = async (next: LandingPage | '') => {
    const prev = value;
    setValue(next);
    setSaving(true);
    setError(null);
    try {
      await updateLandingPage(next === '' ? null : next);
      track('settings.change', { setting: 'landing_page', value: next || 'auto' });
      await refreshUser();
    } catch (err) {
      setValue(prev);
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-section" data-testid="start-on">
      <h2>Start on</h2>
      <p className="settings-section-desc">
        The page the app opens on. Automatic follows “Use the app as”: Study for a learner, Students for a teacher.
      </p>
      <div className="settings-segmented" role="radiogroup" aria-label="Start on">
        {LANDING_OPTIONS.filter((o) => !o.tutorOnly || hasStudents || value === 'students').map((o) => (
          <button
            key={o.value || 'auto'}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            className={`settings-segment${value === o.value ? ' selected' : ''}`}
            onClick={() => choose(o.value)}
            disabled={saving}
          >
            {o.label}
          </button>
        ))}
      </div>
      {error && <div className="export-error">{error}</div>}
    </div>
  );
}

export function SettingsPage() {
  const role = useNavRole();
  const maintenance = useMaintenanceActions();
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastExport = localStorage.getItem('lastExportDate');
  const lastExportSize = localStorage.getItem('lastExportSize');

  const handleExport = async () => {
    setIsExporting(true);
    setError(null);

    try {
      const response = await fetch(`${API_BASE}/api/export`, {
        credentials: 'include',
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        throw new Error(`Export failed (${response.status})`);
      }

      const blob = await response.blob();

      // Store export metadata
      localStorage.setItem('lastExportDate', new Date().toISOString());
      localStorage.setItem('lastExportSize', String(blob.size));

      // Native app: opens the system "Save as" dialog. Browsers: normal download.
      const today = new Date().toISOString().slice(0, 10);
      await saveBlobAs(blob, `chinese-learning-backup-${today}.json`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="page">
      <div className="container settings-page">
        <h1>Settings</h1>

        {/* Name, photo, About me, time zone and the private bio live on the Profile screen. */}
        <section className="nav-section" data-testid="settings-profile">
          <div className="nav-list">
            <NavRow
              icon="👤"
              label="Profile"
              desc={role.isTutorOnly || role.isTutorAccount ? 'Name, photo, about me for students, time zone' : 'Name, photo, about me, bio for Claude, time zone'}
              to="/profile"
            />
          </div>
        </section>

        <AppModeSection layout={role.layout} />
        <StartOnSection hasStudents={role.hasStudents} />

        {!role.isTutorOnly && <OfflineAudioLine />}

        <div className="settings-section">
          <h2>Backup</h2>
          <p className="settings-section-desc">
            Download a backup of all your data as a JSON file. Includes decks,
            notes, cards, and review history.
          </p>

          <button
            className="btn btn-primary export-btn"
            onClick={handleExport}
            disabled={isExporting}
          >
            {isExporting ? 'Preparing backup...' : 'Download Backup'}
          </button>

          {error && <div className="export-error">{error}</div>}

          <div className="export-meta">
            {lastExport && (
              <div className="export-meta-item">
                Last export: {new Date(lastExport).toLocaleDateString()}
              </div>
            )}
            {lastExportSize && (
              <div className="export-meta-item">
                Last file size: {formatBytes(parseInt(lastExportSize, 10))}
              </div>
            )}
          </div>
        </div>

        {!role.isTutorOnly && <DailyBudgetSection />}
        {!role.isTutorOnly && <NewCardOrderSection />}
        {!role.isTutorOnly && <AskClaudeLanguageSection />}
        {!role.isTutorOnly && <SpokenAnswerSection />}

        <PodcastFeedSection />

        <NotificationsSection />
        <ChatListeningSettings />

        <ChatSettingsSection />

        <CardCheckSettingsSection />

        <FeedbackSettingsSection />

        <div className="settings-section">
          <Link className="btn btn-secondary export-btn" to="/about/licences">
            About · Licences
          </Link>
        </div>

        <SignOutSection />

        <section className="nav-section">
          <button
            type="button"
            className="nav-section-toggle"
            onClick={() => setShowAdvanced(v => !v)}
            aria-expanded={showAdvanced}
            aria-controls="settings-advanced"
            data-testid="settings-advanced-toggle"
          >
            <span className="nav-section-title" style={{ margin: 0 }}>Advanced</span>
            <span className="nav-section-toggle-hint">
              {showAdvanced ? 'Hide' : 'Usage data · Audio quality · Conversation voices · VR · Sentence coverage · Feature requests · Sync · Debug'}
            </span>
            <span className={`nav-row-chevron nav-section-toggle-chevron${showAdvanced ? ' open' : ''}`} aria-hidden="true">›</span>
          </button>

          {showAdvanced && (
            <div id="settings-advanced">
              <UsageDataSection />
              <AudioQualityPanel />
              <NativePlaybackPanel />
              <AudioDiagnosticsPanel />

              <div className="nav-list" style={{ marginBottom: '1rem' }}>
                <NavRow
                  icon="🗣️"
                  label="Conversation voices"
                  desc="Hear and choose the voices in lesson conversations"
                  to="/settings/voices"
                />
                <NavRow icon="🥽" label="VR (beta)" desc="Study, readers and homework in a VR headset (WebXR) — docs/VR.md" to="/vr" />
              </div>

              <div className="settings-section">
                <h2>Example Sentences</h2>
                <p className="settings-section-desc">
                  How many of your words have example sentences, what the background
                  generation is doing, and a button to push a batch through now.
                </p>
                <Link className="btn btn-secondary export-btn" to="/settings/sentences">
                  Sentence Coverage →
                </Link>
              </div>

              <FeatureRequestsSection />

              <div className="nav-list" style={{ marginBottom: '1rem' }}>
                <NavRow icon="🪞" label="Duplicate Finder" desc="Find words that appear in more than one deck" to="/duplicate-finder" />
                <NavRow
                  icon="🔄"
                  label={maintenance.isSyncing ? 'Syncing…' : 'Full Sync'}
                  desc="Reconcile all reviews with the server and recompute every card"
                  onClick={maintenance.fullSync}
                  disabled={maintenance.isSyncing}
                />
                <NavRow
                  icon="⬇️"
                  label={maintenance.isUpdating ? 'Checking…' : 'Update App'}
                  desc="Check for a new version now"
                  onClick={maintenance.updateApp}
                  disabled={maintenance.isUpdating}
                />
                <NavRow
                  icon="🐞"
                  label={maintenance.debugConsoleOn ? 'Debug Console: On' : 'Debug Console: Off'}
                  desc="On-device devtools (reloads the app)"
                  onClick={maintenance.toggleDebugConsole}
                />
                <NavRow
                  icon="🧪"
                  label={maintenance.isDumping ? 'Building dump…' : 'Copy Debug Dump'}
                  desc="Copy logs and local state for a bug report"
                  onClick={maintenance.copyDump}
                  disabled={maintenance.isDumping}
                />
                <NavRow
                  icon="📡"
                  label={maintenance.isSendingReport ? 'Sending report…' : 'Send debug report'}
                  desc={maintenance.reportStatus ?? 'Upload what this device thinks is due, to compare with the Lab app'}
                  onClick={maintenance.sendReport}
                  disabled={maintenance.isSendingReport}
                />
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
