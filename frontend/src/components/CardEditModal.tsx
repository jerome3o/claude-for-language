import { removeNotesLocally } from '../db/database';
import { useState, useEffect, useCallback, useRef } from 'react';
import { CardWithNote, NoteAudioRecording, MINIMAX_VOICES } from '../types';
import { DEFAULT_TTS_SPEED } from '../types';
import {
  getNoteAudioRecordings,
  addNoteAudioRecording,
  generateNoteAudioRecording,
  setAudioRecordingPrimary,
  deleteAudioRecording,
  updateNote,
  deleteNote,
  generateSentenceClue,
  API_BASE,
} from '../api/client';
import { useAudioRecorder, useNoteAudio } from '../hooks/useAudio';
import { SentenceSet } from './SentenceSet';
import { NotePictureSection, type NotePictureFields } from './noteImage/NotePictureSection';
import './CardEditModal.css';
import { guardTake } from '../services/takeLock';
import { useReportTake } from './voice/TakeLock';

interface CardEditModalProps {
  card: CardWithNote;
  onClose: () => void;
  onSave: (updatedNote: { hanzi: string; pinyin: string; english: string; fun_facts: string | null; audio_url: string | null; sentence_clue: string | null; sentence_clue_pinyin: string | null; sentence_clue_translation: string | null; sentence_clue_audio_url: string | null; alternatives: string | null }) => void;
  onDeleteCard?: () => void;
  /** The picture changed (it is saved at once, not with Save): update the card on screen. */
  onPictureChange?: (fields: NotePictureFields) => void;
}

export default function CardEditModal({ card, onClose, onSave, onDeleteCard, onPictureChange }: CardEditModalProps) {
  const [hanzi, setHanzi] = useState(card.note.hanzi);
  const [pinyin, setPinyin] = useState(card.note.pinyin);
  const [english, setEnglish] = useState(card.note.english);
  const [funFacts, setFunFacts] = useState(card.note.fun_facts || '');
  const [sentenceClue, setSentenceClue] = useState(card.note.sentence_clue || '');
  const [sentenceCluePinyin, setSentenceCluePinyin] = useState(card.note.sentence_clue_pinyin || '');
  const [sentenceClueTranslation, setSentenceClueTranslation] = useState(card.note.sentence_clue_translation || '');
  const [sentenceClueAudioUrl, setSentenceClueAudioUrl] = useState(card.note.sentence_clue_audio_url || null);
  // Alternatives: stored as JSON array, edited as one alternative per line
  const [alternativesText, setAlternativesText] = useState(() => {
    if (!card.note.alternatives) return '';
    try { return (JSON.parse(card.note.alternatives) as string[]).join('\n'); } catch { return ''; }
  });

  const [recordings, setRecordings] = useState<NoteAudioRecording[]>([]);
  const [loadingRecordings, setLoadingRecordings] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generatingSentence, setGeneratingSentence] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteCard, setConfirmDeleteCard] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the ⋯ menu on an outside tap
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  // Audio playback tracking
  const [playingRecordingId, setPlayingRecordingId] = useState<string | null>(null);

  // MiniMax generation options
  const [showMiniMaxOptions, setShowMiniMaxOptions] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState<string>('__random__');
  const [audioSpeed, setAudioSpeed] = useState(DEFAULT_TTS_SPEED);

  const { isPlaying, play: playAudio, stop: stopAudio } = useNoteAudio();
  const {
    isRecording,
    audioBlob: recorderBlob,
    startRecording,
    stopRecording,
    clearRecording,
  } = useAudioRecorder();
  // The take lock: while a custom recording is made, Save / Cancel / ✕ / back stop it first.
  useReportTake(isRecording ? 'recording' : 'idle', stopRecording);

  const loadRecordings = useCallback(async () => {
    try {
      setLoadingRecordings(true);
      const recs = await getNoteAudioRecordings(card.note.id);
      setRecordings(recs);
    } catch (err) {
      console.error('Failed to load audio recordings:', err);
    } finally {
      setLoadingRecordings(false);
    }
  }, [card.note.id]);

  useEffect(() => {
    loadRecordings();
  }, [loadRecordings]);

  // Upload recorded audio when recording stops
  useEffect(() => {
    if (recorderBlob) {
      const upload = async () => {
        try {
          await addNoteAudioRecording(card.note.id, recorderBlob, 'My Recording');
          clearRecording();
          await loadRecordings();
        } catch (err) {
          console.error('Failed to upload recording:', err);
        }
      };
      upload();
    }
  }, [recorderBlob, card.note.id, clearRecording, loadRecordings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const sentenceClueValue = sentenceClue.trim() || null;
      const sentenceCluePinyinValue = sentenceCluePinyin.trim() || null;
      const sentenceClueTranslationValue = sentenceClueTranslation.trim() || null;
      const alternativesList = alternativesText
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean);
      const alternativesJson = alternativesList.length > 0 ? JSON.stringify(alternativesList) : null;
      await updateNote(card.note.id, {
        hanzi,
        pinyin,
        english,
        fun_facts: funFacts || undefined,
        sentence_clue: sentenceClueValue,
        sentence_clue_pinyin: sentenceClueValue ? sentenceCluePinyinValue : null,
        sentence_clue_translation: sentenceClueValue ? sentenceClueTranslationValue : null,
        sentence_clue_audio_url: sentenceClueValue ? sentenceClueAudioUrl : null,
        alternatives: alternativesJson,
      });
      const primary = recordings.find(r => r.is_primary);
      onSave({
        hanzi,
        pinyin,
        english,
        fun_facts: funFacts || null,
        audio_url: primary?.audio_url || card.note.audio_url,
        sentence_clue: sentenceClueValue,
        sentence_clue_pinyin: sentenceClueValue ? sentenceCluePinyinValue : null,
        sentence_clue_translation: sentenceClueValue ? sentenceClueTranslationValue : null,
        sentence_clue_audio_url: sentenceClueValue ? sentenceClueAudioUrl : null,
        alternatives: alternativesJson,
      });
      onClose();
    } catch (err) {
      console.error('Failed to save note:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCard = async () => {
    if (!onDeleteCard) return;
    setDeleting(true);
    try {
      await deleteNote(card.note.id);
      await removeNotesLocally([card.note.id]);
      onDeleteCard();
      onClose();
    } catch (err) {
      console.error('Failed to delete note:', err);
    } finally {
      setDeleting(false);
    }
  };

  const handleGenerateAudio = async (provider: 'minimax' | 'gtts') => {
    setGenerating(true);
    try {
      const voice = selectedVoice === '__random__'
        ? MINIMAX_VOICES[Math.floor(Math.random() * MINIMAX_VOICES.length)]
        : MINIMAX_VOICES.find(v => v.id === selectedVoice) || { id: selectedVoice, name: selectedVoice };
      const voiceName = voice.name.replace(/\s*\(.*\)$/, ''); // Strip parenthetical like "(Male, Formal)"
      const speedLabel = audioSpeed !== 1.0 ? ` ${audioSpeed.toFixed(1)}x` : '';
      const options = provider === 'minimax'
        ? { speed: audioSpeed, voiceId: voice.id, speakerName: `${voiceName}${speedLabel}` }
        : { speakerName: `Google TTS${speedLabel}` };
      await generateNoteAudioRecording(card.note.id, provider, options);
      await loadRecordings();
    } catch (err) {
      console.error('Failed to generate audio:', err);
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateSentenceClue = async () => {
    setGeneratingSentence(true);
    try {
      const updatedNote = await generateSentenceClue(card.note.id);
      setSentenceClue(updatedNote.sentence_clue || '');
      setSentenceCluePinyin(updatedNote.sentence_clue_pinyin || '');
      setSentenceClueTranslation(updatedNote.sentence_clue_translation || '');
      setSentenceClueAudioUrl(updatedNote.sentence_clue_audio_url || null);
    } catch (err) {
      console.error('Failed to generate sentence clue:', err);
    } finally {
      setGeneratingSentence(false);
    }
  };

  const handleSetPrimary = async (recordingId: string) => {
    try {
      await setAudioRecordingPrimary(card.note.id, recordingId);
      await loadRecordings();
    } catch (err) {
      console.error('Failed to set primary:', err);
    }
  };

  const handleDeleteRecording = async (recordingId: string) => {
    try {
      await deleteAudioRecording(card.note.id, recordingId);
      setConfirmDeleteId(null);
      await loadRecordings();
    } catch (err) {
      console.error('Failed to delete recording:', err);
    }
  };

  // Clear playingRecordingId when audio finishes
  useEffect(() => {
    if (!isPlaying) setPlayingRecordingId(null);
  }, [isPlaying]);

  const handlePlayRecording = (recordingId: string, audioUrl: string) => {
    if (isPlaying && playingRecordingId === recordingId) {
      stopAudio();
      setPlayingRecordingId(null);
    } else {
      stopAudio();
      setPlayingRecordingId(recordingId);
      playAudio(audioUrl, card.note.hanzi, API_BASE);
    }
  };

  return (
    <div className="modal-overlay card-edit-modal-overlay" onClick={guardTake(onClose)}>
      <div className="modal card-edit-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Edit Card</h2>
          <div className="card-edit-header-actions">
            {onDeleteCard && (
              <div className="card-edit-menu-wrap" ref={menuRef}>
                <button
                  type="button"
                  className="card-edit-menu-btn"
                  onClick={() => setMenuOpen(o => !o)}
                  aria-label="More actions"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                >
                  ⋯
                </button>
                {menuOpen && (
                  <div className="card-edit-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="btn btn-secondary danger"
                      onClick={() => {
                        setMenuOpen(false);
                        setConfirmDeleteCard(true);
                      }}
                    >
                      🗑 Delete note
                    </button>
                  </div>
                )}
              </div>
            )}
            <button className="modal-close" onClick={guardTake(onClose)} aria-label="Close">&times;</button>
          </div>
        </div>

        {confirmDeleteCard && (
          <div className="card-edit-delete-strip" role="alertdialog" aria-label="Delete this note?">
            <span>Delete this note and all three of its cards?</span>
            <span className="card-edit-delete-strip-actions">
              <button
                className="btn btn-error btn-sm"
                onClick={handleDeleteCard}
                disabled={deleting}
              >
                {deleting ? '…' : 'Yes, delete'}
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmDeleteCard(false)}
              >
                Keep
              </button>
            </span>
          </div>
        )}

        <div className="card-edit-content">
          {/* Text fields */}
          <div className="card-edit-fields">
            <div className="card-edit-field">
              <label>Hanzi</label>
              <input
                type="text"
                value={hanzi}
                onChange={e => setHanzi(e.target.value)}
                className="form-input"
              />
            </div>
            <div className="card-edit-field">
              <label>Pinyin</label>
              <input
                type="text"
                value={pinyin}
                onChange={e => setPinyin(e.target.value)}
                className="form-input"
              />
            </div>
            <div className="card-edit-field">
              <label>English</label>
              <input
                type="text"
                value={english}
                onChange={e => setEnglish(e.target.value)}
                className="form-input"
              />
            </div>
            <div className="card-edit-field">
              <label>Explanation</label>
              <textarea
                value={funFacts}
                onChange={e => setFunFacts(e.target.value)}
                className="form-input"
                rows={2}
              />
            </div>
            <div className="card-edit-field">
              <label>Acceptable Alternatives</label>
              <textarea
                value={alternativesText}
                onChange={e => setAlternativesText(e.target.value)}
                className="form-input"
                rows={2}
                placeholder="One alternative per line, e.g. 我很高兴"
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--color-text-light)' }}>
                Other valid hanzi answers (one per line). Marked correct during review.
              </span>
            </div>
          </div>

          {/* Picture (saved at once; shared/cards/note-image.ts) */}
          <NotePictureSection noteId={card.note.id} note={card.note} where="edit" onChange={onPictureChange} />

          {/* Sentence Clue */}
          <div className="card-edit-audio-section">
            <h3>Sentence Clue</h3>
            <div className="card-edit-fields">
              <div className="card-edit-field">
                <textarea
                  value={sentenceClue}
                  onChange={e => setSentenceClue(e.target.value)}
                  className="form-input"
                  rows={2}
                  placeholder="Example sentence using this word..."
                />
              </div>
              <div className="card-edit-field">
                <label>Pinyin</label>
                <input
                  type="text"
                  value={sentenceCluePinyin}
                  onChange={e => setSentenceCluePinyin(e.target.value)}
                  className="form-input"
                  placeholder="Sentence pinyin..."
                />
              </div>
              <div className="card-edit-field">
                <label>Translation</label>
                <input
                  type="text"
                  value={sentenceClueTranslation}
                  onChange={e => setSentenceClueTranslation(e.target.value)}
                  className="form-input"
                  placeholder="English translation..."
                />
              </div>
            </div>
            <div className="card-edit-audio-actions">
              <button
                className="btn btn-secondary btn-sm"
                onClick={handleGenerateSentenceClue}
                disabled={generatingSentence}
              >
                {generatingSentence ? 'Generating...' : sentenceClue ? 'Regenerate' : 'Generate'}
              </button>
              {sentenceClueAudioUrl && (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => playAudio(sentenceClueAudioUrl, sentenceClue, API_BASE)}
                >
                  {isPlaying && !playingRecordingId ? '...' : '\u25B6 Play'}
                </button>
              )}
              {sentenceClue && (
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setSentenceClue('');
                    setSentenceCluePinyin('');
                    setSentenceClueTranslation('');
                    setSentenceClueAudioUrl(null);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Sentence set: graded examples, simple to complex */}
          <div className="card-edit-audio-section">
            <h3>Sentence Set</h3>
            <SentenceSet
              noteId={card.note.id}
              word={card.note.hanzi}
              note={{
                id: card.note.id,
                // The card sentence being edited (unsaved) leads the list as the note's own row.
                sentence_clue: sentenceClue,
                sentence_clue_pinyin: sentenceCluePinyin || null,
                sentence_clue_translation: sentenceClueTranslation || null,
                sentence_clue_audio_url: sentenceClueAudioUrl,
              }}
              defaultOpen
            />
          </div>

          {/* Audio recordings */}
          <div className="card-edit-audio-section">
            <h3>Audio Recordings</h3>

            {loadingRecordings ? (
              <p className="text-sm text-light">Loading recordings...</p>
            ) : recordings.length === 0 ? (
              <p className="text-sm text-light">No audio recordings yet.</p>
            ) : (
              <div className="card-edit-recordings-list">
                {recordings.map(rec => (
                  <div key={rec.id} className="card-edit-recording-item">
                    <button
                      className="btn btn-secondary btn-sm card-edit-play-btn"
                      onClick={() => handlePlayRecording(rec.id, rec.audio_url)}
                    >
                      {isPlaying && playingRecordingId === rec.id ? '...' : '\u25B6'}
                    </button>
                    <div className="card-edit-recording-info">
                      <span className="card-edit-speaker-name">
                        {rec.speaker_name || rec.provider}
                      </span>
                      {rec.is_primary && (
                        <span className="card-edit-primary-badge">Primary</span>
                      )}
                    </div>
                    <div className="card-edit-recording-actions">
                      {!rec.is_primary && (
                        <button
                          className="btn btn-secondary btn-xs"
                          onClick={() => handleSetPrimary(rec.id)}
                          title="Set as primary"
                        >
                          Set Primary
                        </button>
                      )}
                      {confirmDeleteId === rec.id ? (
                        <span className="card-edit-confirm-delete">
                          <button
                            className="btn btn-error btn-xs"
                            onClick={() => handleDeleteRecording(rec.id)}
                          >
                            Confirm
                          </button>
                          <button
                            className="btn btn-secondary btn-xs"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          className="btn btn-secondary btn-xs"
                          onClick={() => setConfirmDeleteId(rec.id)}
                          title="Delete recording"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="card-edit-audio-actions">
              <button
                className={`btn btn-secondary btn-sm${isRecording ? ' recording' : ''}`}
                onClick={isRecording ? stopRecording : () => startRecording()}
              >
                {isRecording ? 'Stop' : 'Record'}
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setShowMiniMaxOptions(!showMiniMaxOptions)}
              >
                MiniMax {showMiniMaxOptions ? '\u25B2' : '\u25BC'}
              </button>
            </div>

            {/* MiniMax options panel */}
            {showMiniMaxOptions && (
              <div className="card-edit-minimax-options">
                <div className="card-edit-minimax-row">
                  <label>Voice</label>
                  <select
                    value={selectedVoice}
                    onChange={e => setSelectedVoice(e.target.value)}
                    className="form-input card-edit-voice-select"
                  >
                    <option value="__random__">Random</option>
                    {MINIMAX_VOICES.map(v => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                </div>
                <div className="card-edit-minimax-row">
                  <label>Speed: {audioSpeed.toFixed(1)}</label>
                  <input
                    type="range"
                    min="0.3"
                    max="1.5"
                    step="0.1"
                    value={audioSpeed}
                    onChange={e => setAudioSpeed(parseFloat(e.target.value))}
                    className="card-edit-speed-slider"
                  />
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleGenerateAudio('minimax')}
                  disabled={generating}
                >
                  {generating ? 'Generating...' : 'Generate MiniMax'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer: Cancel / Save (Delete note lives in the header ⋯ menu) */}
        <div className="card-edit-footer">
          <div className="card-edit-footer-right">
            <button className="btn btn-secondary btn-sm" onClick={guardTake(onClose)}>
              Cancel
            </button>
            <button className="btn btn-primary btn-sm" onClick={guardTake(handleSave)} disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
