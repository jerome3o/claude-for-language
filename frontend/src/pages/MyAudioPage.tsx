/**
 * `/my-audio` — 🎧 My audio (docs/REAL_VOICES.md "My audio"): his own audio files (bought /
 * downloaded), uploaded in parts, transcribed (Chinese, pinyin, English, sentence by sentence) and
 * then heard in Real voices. A ready file opens in the source page (`/real-voices/source`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatClipTime, sourcePath } from '@shared/real-voices';
import { deleteMyAudio, formatBytes, listMyAudio, retryMyAudio, uploadMyAudio, type MyAudioItem } from '../services/myAudio';
import { track } from '../services/analytics';
import { useNetwork } from '../contexts/NetworkContext';
import '../components/realVoices/realVoices.css';
import { RecordingCardsButton } from '../components/recordingCards/RecordingCards';

const WORKING = new Set(['uploading', 'queued', 'transcribing', 'translating']);

function statusLine(it: MyAudioItem): string {
  if (it.status === 'ready') return `${it.segment_count} sentences${it.duration_ms ? ` · ${formatClipTime(it.duration_ms)}` : ''}`;
  if (it.status === 'failed') return it.error || 'Something went wrong';
  if (it.status === 'uploading') return 'Upload not finished — pick the file again to resume';
  return it.progress || 'Working on it…';
}

export function MyAudioPage() {
  const navigate = useNavigate();
  const { isOnline } = useNetwork();
  const [items, setItems] = useState<MyAudioItem[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [label, setLabel] = useState('');
  const [uploading, setUploading] = useState<number | null>(null);
  const [videoHint, setVideoHint] = useState(false);
  const resumeRef = useRef<MyAudioItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const r = await listMyAudio();
      setItems(r.items);
      setAvailable(r.transcription_available);
      setError(null);
    } catch (err) {
      setError(!navigator.onLine ? 'My audio needs a connection.' : err instanceof Error ? err.message : 'Couldn’t load your audio');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  // While something is being transcribed, look again every 5 s.
  const working = (items ?? []).some((it) => WORKING.has(it.status) && it.status !== 'uploading');
  useEffect(() => {
    if (!working || !isOnline) return;
    const t = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(t);
  }, [working, isOnline, load]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    // A video belongs in 📺 Watch (docs/WATCH.md "Video files"): it plays there with its transcript following.
    setVideoHint(f.type.startsWith('video/') || /\.(mkv|mov|m4v)$/i.test(f.name));
    // The same file again: resume its unfinished upload.
    resumeRef.current = (items ?? []).find((it) => it.status === 'uploading' && it.filename === f.name && it.bytes === f.size) ?? null;
    setTitle(resumeRef.current?.title ?? f.name.replace(/\.[a-z0-9]+$/i, ''));
    setLabel(resumeRef.current?.label ?? '');
  };

  const upload = async () => {
    if (!file) return;
    setError(null);
    setUploading(0);
    try {
      await uploadMyAudio(file, { title: title.trim() || file.name, label: label.trim() || null }, setUploading, resumeRef.current);
      setFile(null);
      resumeRef.current = null;
      await load();
    } catch (err) {
      setError(err instanceof Error ? `${err.message} — pick the file again to resume.` : 'The upload stopped — pick the file again to resume.');
      await load();
    } finally {
      setUploading(null);
    }
  };

  const remove = async (it: MyAudioItem) => {
    if (!window.confirm(`Delete “${it.title}”? Its audio and transcript go too.`)) return;
    await deleteMyAudio(it.id).catch((err) => setError(err instanceof Error ? err.message : 'Couldn’t delete it'));
    track('my_audio.delete', {});
    await load();
  };

  return (
    <div className="page">
      <div className="container rv-source-page" data-testid="my-audio-page">
        <h1 style={{ fontSize: '1.5rem', margin: '0.5rem 0' }}>🎧 My audio</h1>
        <p className="rv-muted">
          Add audio you have — a course, an audiobook, a recording. It is transcribed sentence by sentence (Chinese, pinyin, English),
          and its voices then play your words in the explorer and on listening cards. Only you can hear it. Video files go in 📺 Watch.
        </p>
        {!available && <p className="rv-notice">Transcription isn't set up on the server yet.</p>}

        <section className="rv-row" style={{ marginTop: '0.75rem' }} data-testid="my-audio-add">
          <input ref={fileRef} type="file" accept="audio/*,.mp3,.m4a,.m4b,.aac,.wav,.ogg,.opus,.webm,.flac" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} data-testid="my-audio-file" />
          {!file ? (
            <button type="button" className="rv-btn rv-btn--word" onClick={() => fileRef.current?.click()} disabled={!available || !isOnline} data-testid="my-audio-pick">
              ＋ Add an audio file
            </button>
          ) : (
            <>
              <p className="rv-zh" style={{ fontSize: '1rem' }}>{file.name} · {formatBytes(file.size)}{resumeRef.current ? ' · resuming' : ''}</p>
              {videoHint && (
                <p className="rv-notice" data-testid="my-audio-video-hint">
                  This is a video — add it in 📺 Watch instead to watch it with the transcript following (only its sound is used here).{' '}
                  <button type="button" className="rv-btn" onClick={() => navigate('/watch')}>📺 Go to Watch</button>
                </p>
              )}
              <label className="rv-muted" style={{ display: 'block', marginTop: '0.5rem' }}>
                Title
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} style={{ width: '100%', fontSize: '1rem', minHeight: 44 }} data-testid="my-audio-title" />
              </label>
              <label className="rv-muted" style={{ display: 'block', marginTop: '0.5rem' }}>
                Series or source (optional)
                <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. HSK Standard Course 3" style={{ width: '100%', fontSize: '1rem', minHeight: 44 }} data-testid="my-audio-label" />
              </label>
              {uploading !== null && (
                <div style={{ marginTop: '0.75rem', height: 8, borderRadius: 4, background: 'var(--color-border)' }} role="progressbar" aria-valuenow={Math.round(uploading * 100)}>
                  <div style={{ width: `${Math.round(uploading * 100)}%`, height: '100%', borderRadius: 4, background: 'var(--color-primary)' }} />
                </div>
              )}
              <div className="rv-actions">
                <button type="button" className="rv-btn rv-btn--word" onClick={() => void upload()} disabled={uploading !== null || !isOnline} data-testid="my-audio-upload">
                  {uploading !== null ? `Uploading… ${Math.round(uploading * 100)}%` : 'Upload'}
                </button>
                <button type="button" className="rv-btn rv-btn--quiet" onClick={() => setFile(null)} disabled={uploading !== null}>Cancel</button>
              </div>
            </>
          )}
        </section>
        {error && <p className="rv-notice" role="alert">{error}</p>}

        {items && items.length === 0 && <p className="rv-muted" style={{ marginTop: '1rem' }}>No audio yet.</p>}
        <ul className="rv-rows" style={{ marginTop: '1rem' }}>
          {(items ?? []).map((it) => (
            <li key={it.id} className="rv-row" data-testid="my-audio-item" data-status={it.status}>
              <p className="rv-zh" style={{ fontSize: '1.05rem', fontWeight: 600 }}>{it.title}</p>
              <p className="rv-muted">{[it.label, formatBytes(it.bytes), statusLine(it)].filter(Boolean).join(' · ')}</p>
              <div className="rv-actions">
                {it.status === 'ready' && (
                  <button
                    type="button"
                    className="rv-btn rv-btn--word"
                    onClick={() => {
                      track('my_audio.open', { status: it.status });
                      navigate(sourcePath('upload', it.id, 0, 'web'));
                    }}
                    data-testid="my-audio-open"
                  >
                    ▶ Open
                  </button>
                )}
                {it.status === 'ready' && (
                  <RecordingCardsButton src={`upload:${it.id}`} title={it.title} where="my_audio" className="rv-btn" label="✨ Make flashcards" />
                )}
                {it.status === 'failed' && (
                  <button type="button" className="rv-btn" onClick={() => void retryMyAudio(it.id).then(load).catch((err) => setError(err.message))}>↻ Try again</button>
                )}
                <button type="button" className="rv-btn rv-btn--quiet" onClick={() => void remove(it)} data-testid="my-audio-delete">🗑 Delete</button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default MyAudioPage;
