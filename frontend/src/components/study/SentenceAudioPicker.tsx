/**
 * 🔁 New audio → pick a voice and a speed for ONE sentence (docs/AUDIO.md "Pick the voice and speed";
 * shared/tts/clipChoice.ts): opened from the sentence's long-press sheet, in the same sheet. Voice chips (every
 * curated voice; the clip's current one marked), a generation-speed slider (slower … natural; starts at the card
 * speed), ▶ Preview (a take made on the server, NOT the sentence's clip yet), ↻ Try again (another take, same
 * settings — MiniMax's takes vary), and ✓ Use this in the sheet's footer (that exact take becomes the clip, then
 * plays). Offline → "Needs a connection", nothing asked. A take not used is thrown away when the panel closes.
 * Lab: ui/study/SentenceAudioPicker.kt.
 */
import { useEffect, useRef, useState } from 'react';
import {
  CLIP_PICK_CHANGED,
  CLIP_PICK_GONE,
  CLIP_PICK_HINT,
  CLIP_PICK_LOADING,
  CLIP_PICK_MAKING,
  CLIP_PICK_NOW,
  CLIP_PICK_PLAY,
  CLIP_PICK_PREVIEW,
  CLIP_PICK_READY,
  CLIP_PICK_RETRY,
  CLIP_PICK_SAVING,
  CLIP_PICK_SPEED,
  CLIP_PICK_STALE,
  CLIP_PICK_TITLE,
  CLIP_PICK_USE,
  CLIP_PICK_VOICE,
  clipPickListeningNote,
  clipSpeedLabel,
  snapClipSpeed,
} from '@shared/tts/clipChoice';
import { SENTENCE_NEW_AUDIO_BUSY, SENTENCE_NEW_AUDIO_FAILED, SENTENCE_NEW_AUDIO_OFFLINE } from '@shared/study/sentenceHistory';
import {
  API_BASE,
  applySentenceAudioPreview,
  discardSentenceAudioPreview,
  getSentenceAudioChoices,
  previewSentenceAudio,
  type SentenceAudioChoices,
} from '../../api/client';
import { adoptSentenceClip, sentencePickStep, type SentencePickOutcome } from '../../services/sentence-sets';
import { listeningRateFor, listeningTargetToday } from '../../services/listeningSpeed';
import { resolveNoteAudioSource } from '../../hooks/useAudio';
import { createAudioPlayer } from '../../utils/audioPlayback';
import { track } from '../../services/analytics';

interface Take {
  key: string;
  voice: string;
  speed: number;
}

export function SentenceAudioPicker({ sentenceId, audioUrl, where, offline, onUsed, onBack }: {
  sentenceId: string;
  /** The clip the sentence has now. */
  audioUrl: string | null;
  where: 'list' | 'round';
  offline: boolean;
  /** The take is now the sentence's clip (the caller closes the sheet and plays it). */
  onUsed: (url: string) => void;
  /** Back to the sentence's menu. */
  onBack: () => void;
}) {
  const [choices, setChoices] = useState<SentenceAudioChoices | null>(null);
  const [voice, setVoice] = useState<string | null>(null);
  const [speed, setSpeed] = useState<number | null>(null);
  const [take, setTake] = useState<Take | null>(null);
  const [busy, setBusy] = useState<'loading' | 'making' | 'saving' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const takes = useRef(0);
  const used = useRef(false);
  const lastTake = useRef<string | null>(null);
  const player = useRef<ReturnType<typeof createAudioPlayer> | null>(null);
  const mounted = useRef(true);

  const voices = choices?.voices ?? [];
  const voiceIndex = (id: string | null) => Math.max(0, voices.findIndex((v) => v.id === id));
  const say = (o: SentencePickOutcome<unknown>): string | null =>
    o.kind === 'busy' ? SENTENCE_NEW_AUDIO_BUSY
      : o.kind === 'limited' ? o.message || SENTENCE_NEW_AUDIO_FAILED
        : o.kind === 'offline' ? SENTENCE_NEW_AUDIO_OFFLINE
          : o.kind === 'gone' ? CLIP_PICK_GONE
            : o.kind === 'changed' ? CLIP_PICK_CHANGED
              : o.kind === 'failed' ? SENTENCE_NEW_AUDIO_FAILED
                : null;

  useEffect(() => {
    mounted.current = true;
    track('study.sentence_audio_pick', { action: 'open', outcome: offline ? 'offline' : 'ready', where });
    if (!offline) {
      setBusy('loading');
      void sentencePickStep((signal) => getSentenceAudioChoices(sentenceId, signal)).then((o) => {
        if (!mounted.current) return;
        setBusy(null);
        if (o.kind !== 'ready') {
          setMessage(say(o));
          return;
        }
        setChoices(o.value);
        setVoice(o.value.current_voice ?? o.value.voices[0]?.id ?? null);
        setSpeed(o.value.speed);
      });
    }
    return () => {
      mounted.current = false;
      player.current?.dispose();
      player.current = null;
      // A take he didn't use: thrown away (best effort; the storage cleanup gets any that slip through).
      if (!used.current && lastTake.current) {
        void discardSentenceAudioPreview(sentenceId, lastTake.current).catch(() => {});
        track('study.sentence_audio_pick', { action: 'close', outcome: 'ready', where, takes: takes.current });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sentenceId]);

  const playKey = (key: string) => {
    if (!player.current) player.current = createAudioPlayer();
    const p = player.current;
    const id = p.claim();
    setPlaying(true);
    void resolveNoteAudioSource(key, API_BASE).then((src) => {
      if (!p.isCurrent(id) || !mounted.current) return;
      // He hears it as it will play: at his listening speed for this clip.
      p.setRate(listeningRateFor(key));
      p.play(src, {
        label: 'sentence-pick',
        cacheKey: key,
        onEnded: () => mounted.current && setPlaying(false),
        onError: () => mounted.current && setPlaying(false),
        onInterrupted: () => mounted.current && setPlaying(false),
      });
    }).catch(() => mounted.current && setPlaying(false));
  };

  const fresh = !!take && take.voice === voice && take.speed === speed;

  const makeTake = async (action: 'preview' | 'retry') => {
    if (!voice || speed === null || busy) return;
    setBusy('making');
    setMessage(null);
    const started = Date.now();
    const o = await sentencePickStep((signal) => previewSentenceAudio(sentenceId, { voice, speed, discard: lastTake.current }, signal));
    if (!mounted.current) return;
    setBusy(null);
    track('study.sentence_audio_pick', { action, outcome: o.kind, where, voice_index: voiceIndex(voice), speed_pct: Math.round(speed * 100), takes: takes.current + (o.kind === 'ready' ? 1 : 0), ms: Date.now() - started });
    if (o.kind !== 'ready') {
      setMessage(say(o));
      return;
    }
    takes.current++;
    lastTake.current = o.value.preview_key;
    setTake({ key: o.value.preview_key, voice: o.value.voice, speed: o.value.speed });
    playKey(o.value.preview_key);
  };

  const adoptTake = async () => {
    if (!take || busy) return;
    setBusy('saving');
    setMessage(null);
    const started = Date.now();
    const o = await sentencePickStep((signal) => applySentenceAudioPreview(sentenceId, take.key, signal));
    track('study.sentence_audio_pick', { action: 'use', outcome: o.kind, where, voice_index: voiceIndex(take.voice), speed_pct: Math.round(take.speed * 100), takes: takes.current, ms: Date.now() - started });
    if (o.kind !== 'ready') {
      if (!mounted.current) return;
      setBusy(null);
      setMessage(say(o));
      if (o.kind === 'gone' || o.kind === 'changed') setTake(null);
      return;
    }
    used.current = true;
    player.current?.stop();
    await adoptSentenceClip({ id: sentenceId, audio_url: audioUrl }, o.value.audio_url);
    onUsed(o.value.audio_url);
  };

  const target = listeningTargetToday();
  const listeningNote = clipPickListeningNote(target === null ? null : Math.round(target * 100));
  const shownSpeed = speed ?? choices?.speed ?? 0.8;
  const status = offline
    ? SENTENCE_NEW_AUDIO_OFFLINE
    : busy === 'loading' ? CLIP_PICK_LOADING
      : busy === 'making' ? CLIP_PICK_MAKING
        : busy === 'saving' ? CLIP_PICK_SAVING
          : message ?? (take ? (fresh ? CLIP_PICK_READY : CLIP_PICK_STALE) : CLIP_PICK_HINT);

  // A fragment: the footer is the sheet's own last child (the sticky `.sheet-footer` rule, CLAUDE.md).
  return (
    <>
    <div className="sentence-pick" data-testid="sentence-audio-picker">
      <div className="cc-title sentence-pick-title">{CLIP_PICK_TITLE}</div>
      {choices && (
        <>
          <div className="sentence-pick-label" id="sentence-pick-voice">{CLIP_PICK_VOICE}</div>
          <div className="sentence-pick-voices" role="radiogroup" aria-labelledby="sentence-pick-voice">
            {voices.map((v, i) => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={voice === v.id}
                className={`sentence-pick-voice${voice === v.id ? ' is-on' : ''}`}
                onClick={() => setVoice(v.id)}
                disabled={!!busy}
                title={v.note ?? undefined}
                data-testid={`sentence-pick-voice-${i}`}
              >
                {v.name}
                {v.id === choices.current_voice && <span className="sentence-pick-now"> · {CLIP_PICK_NOW}</span>}
              </button>
            ))}
          </div>
          <label className="sentence-pick-label" htmlFor="sentence-pick-speed">
            {CLIP_PICK_SPEED}: <span data-testid="sentence-pick-speed-label">{clipSpeedLabel(shownSpeed)}</span>
          </label>
          <div className="sentence-pick-slider">
            <span className="text-light">slower</span>
            <input
              id="sentence-pick-speed"
              type="range"
              min={choices.min_speed}
              max={choices.max_speed}
              step={choices.step}
              value={shownSpeed}
              onChange={(e) => setSpeed(snapClipSpeed(Number(e.target.value)))}
              disabled={!!busy}
              data-testid="sentence-pick-speed"
            />
            <span className="text-light">natural</span>
          </div>
          {listeningNote && <p className="sentence-pick-note text-light">{listeningNote}</p>}
          <div className="sentence-pick-actions">
            {fresh ? (
              <>
                <button type="button" className="btn btn-secondary" onClick={() => playKey(take!.key)} disabled={!!busy || playing} data-testid="sentence-pick-play">
                  {CLIP_PICK_PLAY}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => void makeTake('retry')} disabled={!!busy} data-testid="sentence-pick-retry">
                  {CLIP_PICK_RETRY}
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary btn-block" onClick={() => void makeTake('preview')} disabled={!!busy || !voice} data-testid="sentence-pick-preview">
                {busy === 'making' ? <><span className="sentence-new-audio-spinner" aria-hidden="true" /> {CLIP_PICK_MAKING}</> : CLIP_PICK_PREVIEW}
              </button>
            )}
          </div>
        </>
      )}
      <p className={`sentence-new-audio-note${message ? ' is-error' : ''}`} role="status" data-testid="sentence-pick-status">{status}</p>
    </div>
      <div className="sheet-footer sentence-pick-footer">
        <button type="button" className="btn btn-secondary" onClick={onBack} disabled={busy === 'saving'} data-testid="sentence-pick-back">Back</button>
        <button type="button" className="btn btn-primary" onClick={() => void adoptTake()} disabled={!fresh || !!busy} data-testid="sentence-pick-use">
          {busy === 'saving' ? CLIP_PICK_SAVING : CLIP_PICK_USE}
        </button>
      </div>
    </>
  );
}
