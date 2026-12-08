/**
 * 📺 Watch — "📁 Add a video file" (docs/WATCH.md "Video files"): pick one of his own downloaded
 * episodes, give it a title and a series, and upload it with progress. On the way the device reads
 * its length and pulls its audio track out (what the transcript is made from — services/videoTrack.ts).
 * The same file picked again resumes an unfinished upload. When it is up, the player opens: the video
 * streams at once and the transcript follows as it is made.
 */
import { useRef, useState } from 'react';
import { WATCH_FILE_ACCEPT, formatFileSize, watchFileTitle, type WatchVideoSummary } from '@shared/watch';
import { prepareVideoFile, unfinishedUploadFor, uploadWatchFile, type PreparedVideo } from '../../services/watchFiles';

type Step = { kind: 'idle' } | { kind: 'preparing'; fraction: number } | { kind: 'ready' } | { kind: 'uploading'; fraction: number };

export function WatchFileAdd({
  videos,
  available,
  online,
  onUploaded,
}: {
  videos: readonly WatchVideoSummary[];
  available: boolean;
  online: boolean;
  onUploaded: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File | null>(null);
  const [prepared, setPrepared] = useState<PreparedVideo | null>(null);
  const [resume, setResume] = useState<WatchVideoSummary | null>(null);
  const [title, setTitle] = useState('');
  const [label, setLabel] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const again = unfinishedUploadFor(videos, file);
    setPicked(file);
    setResume(again);
    setTitle(again?.title ?? watchFileTitle(file.name));
    setLabel(again?.channel ?? '');
    setPrepared(null);
    setStep({ kind: 'preparing', fraction: 0 });
    const p = await prepareVideoFile(file, (fraction) => setStep({ kind: 'preparing', fraction }));
    setPrepared(p);
    setStep({ kind: 'ready' });
  };

  const cancel = () => {
    setPicked(null);
    setPrepared(null);
    setResume(null);
    setError(null);
    setStep({ kind: 'idle' });
  };

  const upload = async () => {
    if (!prepared || prepared.problem) return;
    setError(null);
    setStep({ kind: 'uploading', fraction: 0 });
    try {
      const item = await uploadWatchFile(prepared, { title: title.trim() || watchFileTitle(prepared.file.name), label: label.trim() || null }, (fraction) => setStep({ kind: 'uploading', fraction }), resume?.id);
      setPrepared(null);
      setResume(null);
      setStep({ kind: 'idle' });
      onUploaded(item.id);
    } catch (err) {
      setError(`${err instanceof Error ? err.message : 'The upload stopped'} — pick the same file again to carry on from where it stopped.`);
      setStep({ kind: 'ready' });
    }
  };

  const busy = step.kind === 'preparing' || step.kind === 'uploading';
  const percent = step.kind === 'preparing' || step.kind === 'uploading' ? Math.round(step.fraction * 100) : 0;

  return (
    <div className="watch-file-add" data-testid="watch-file-add">
      <input
        ref={input}
        type="file"
        accept={WATCH_FILE_ACCEPT}
        hidden
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = '';
        }}
        data-testid="watch-file-input"
      />
      {step.kind === 'idle' ? (
        <>
          <button type="button" className="watch-file-pick" onClick={() => input.current?.click()} disabled={!online || !available} data-testid="watch-file-pick">
            📁 Add a video file
          </button>
          <p className="watch-note">
            {available
              ? 'Your own downloaded episodes — mp4, mov, mkv or webm, up to 4 GB. Only you can see them.'
              : 'Video files need transcription set up on the server.'}
          </p>
        </>
      ) : (
        <div data-testid="watch-file-form">
          <p className="watch-file-name">
            📁 {picked?.name}
            {picked ? ` · ${formatFileSize(picked.size)}` : ''}
            {resume ? ' · carrying on' : ''}
          </p>
          {prepared?.problem && (
            <p className="watch-problem" role="alert" data-testid="watch-file-problem">
              {prepared.problem}
            </p>
          )}
          {prepared && !prepared.problem && prepared.playable === false && (
            <p className="watch-note" data-testid="watch-file-wont-play">
              This browser can’t play this file, but its transcript can still be made — and the Lab app plays most files.
            </p>
          )}
          {!prepared?.problem && (
            <>
              <label className="watch-file-field">
                Title
                <input className="form-input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={step.kind === 'uploading'} data-testid="watch-file-title" />
              </label>
              <label className="watch-file-field">
                Series (optional)
                <input className="form-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. 小欢喜" disabled={step.kind === 'uploading'} data-testid="watch-file-series" />
              </label>
            </>
          )}
          {busy && (
            <>
              <div className="watch-file-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
                <span style={{ width: `${percent}%` }} />
              </div>
              <p className="watch-file-step" data-testid="watch-file-step">
                {step.kind === 'preparing' ? `Getting the sound ready for the transcript… ${percent}%` : `Uploading… ${percent}%`}
              </p>
            </>
          )}
          {step.kind === 'ready' && prepared && !prepared.problem && (
            <p className="watch-file-step">
              {prepared.trackStatus === 'extracted'
                ? `The sound is ready (${formatFileSize(prepared.audio!.bytes.byteLength)}) — the transcript is made from it.`
                : 'The transcript will be made from the video itself.'}
            </p>
          )}
          {error && (
            <p className="watch-problem" role="alert">
              {error}
            </p>
          )}
          <div className="watch-file-actions">
            <button type="button" className="btn btn-secondary" onClick={cancel} disabled={step.kind === 'uploading'}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void upload()}
              disabled={!prepared || !!prepared.problem || busy || !online}
              data-testid="watch-file-upload"
            >
              {step.kind === 'uploading' ? `Uploading… ${percent}%` : resume ? 'Carry on uploading' : 'Upload'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
