/**
 * ✨ Make flashcards from this recording (docs/REAL_VOICES.md "Flashcards from a recording") — a whole
 * 📺 Watch video, 🎧 My audio file or 🎙 podcast episode. The sheet asks the server for suggestions
 * (POST /api/recording-cards; Claude works on a queue, the sheet polls), then lists them grouped — new
 * words he has no card for, phrases, the people and places it names — each with the line it came from,
 * ticked unless he already has it. He picks the deck (a deck named after the series / recording by
 * default, made when missing, or one of his) and adds: the cards go through the content service and wait
 * for his daily new-card budget like any, and remember the recording (Real voices plays it first on them).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatClipTime } from '@shared/real-voices';
import {
  parseRecordingRef,
  RECORDING_KIND_NOUNS,
  recordingAddLabel,
  recordingItemGroups,
  recordingItemTicked,
  type RecordingCardItem,
  type RecordingCardsAdded,
  type RecordingCardsJob,
} from '@shared/recording-cards';
import { addRecordingCards, getRecordingCards, startRecordingCards } from '../../api/recordingCards';
import { db } from '../../db/database';
import { invalidateKnownHanzi } from '../../services/readerWords';
import { track } from '../../services/analytics';
import './recordingCards.css';

export type RecordingCardsWhere = 'watch' | 'source' | 'my_audio' | 'podcast';

type Phase = { kind: 'loading'; progress: string | null } | { kind: 'error'; text: string } | { kind: 'ready'; job: RecordingCardsJob };

const NEW_DECK = '__new__';
const POLL_MS = 2000;

function describe(err: unknown, fallback: string): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 'Making cards needs a connection.';
  return err instanceof Error && err.message ? err.message : fallback;
}

function syncSoon(): void {
  void import('../../services/sync').then((m) => m.syncService.syncInBackground()).catch(() => undefined);
}

export function RecordingFlashcardsSheet({ src, title, where, onClose }: { src: string; title?: string; where: RecordingCardsWhere; onClose: () => void }) {
  const queryClient = useQueryClient();
  const kind = parseRecordingRef(src)?.kind ?? 'video';
  const [phase, setPhase] = useState<Phase>({ kind: 'loading', progress: null });
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [deckChoice, setDeckChoice] = useState<string>(NEW_DECK);
  const [deckName, setDeckName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [added, setAdded] = useState<RecordingCardsAdded | null>(null);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const decks = useLiveQuery(async () => (await db.decks.toArray()).filter((d) => !d.source_key).sort((a, b) => a.name.localeCompare(b.name)), []);

  const settle = useCallback((job: RecordingCardsJob) => {
    setTicked(new Set(job.items.filter(recordingItemTicked).map((i) => i.id)));
    setDeckName(job.default_deck_name);
    setPhase({ kind: 'ready', job });
  }, []);

  const poll = useCallback(
    (id: string) => {
      timer.current = setTimeout(async () => {
        if (!alive.current) return;
        try {
          const job = await getRecordingCards(id);
          if (!alive.current) return;
          if (job.status === 'ready') settle(job);
          else if (job.status === 'failed') setPhase({ kind: 'error', text: job.error || 'Claude couldn’t make cards from this recording.' });
          else {
            setPhase({ kind: 'loading', progress: job.progress });
            poll(id);
          }
        } catch (err) {
          if (alive.current) setPhase({ kind: 'error', text: describe(err, 'Couldn’t check on the suggestions.') });
        }
      }, POLL_MS);
    },
    [settle],
  );

  const start = useCallback(
    async (fresh: boolean) => {
      if (timer.current) clearTimeout(timer.current);
      setPhase({ kind: 'loading', progress: null });
      setAdded(null);
      setSaveError(null);
      try {
        const job = await startRecordingCards(src, fresh);
        if (!alive.current) return;
        track('recording_cards.open', { kind, where, reused: !fresh && job.status === 'ready' });
        if (job.status === 'ready') settle(job);
        else if (job.status === 'failed') setPhase({ kind: 'error', text: job.error || 'Claude couldn’t make cards from this recording.' });
        else {
          setPhase({ kind: 'loading', progress: job.progress });
          poll(job.id);
        }
      } catch (err) {
        if (alive.current) setPhase({ kind: 'error', text: describe(err, 'Couldn’t start making cards.') });
      }
    },
    [src, kind, where, settle, poll],
  );

  useEffect(() => {
    alive.current = true;
    void start(false);
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [start]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The default deck: his own deck of that name when he has one, else "new".
  const job = phase.kind === 'ready' ? phase.job : null;
  useEffect(() => {
    if (!job || !decks) return;
    const same = decks.find((d) => d.name === job.default_deck_name);
    setDeckChoice((cur) => (cur === NEW_DECK && same ? same.id : cur));
  }, [job, decks]);

  const groups = useMemo(() => (job ? recordingItemGroups(job.items) : []), [job]);
  const count = job ? job.items.filter((i) => ticked.has(i.id)).length : 0;
  const toggle = (id: string) =>
    setTicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const add = async () => {
    if (!job || count === 0 || saving) return;
    const name = deckName.trim();
    if (deckChoice === NEW_DECK && !name) {
      setSaveError('Give the new deck a name.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const ids = job.items.filter((i) => ticked.has(i.id)).map((i) => i.id);
      const out = await addRecordingCards(job.id, deckChoice === NEW_DECK ? { item_ids: ids, deck_name: name } : { item_ids: ids, deck_id: deckChoice });
      track('recording_cards.add', { kind, cards: out.created, new_deck: deckChoice === NEW_DECK && !decks?.some((d) => d.id === out.deck_id) });
      invalidateKnownHanzi();
      void queryClient.invalidateQueries({ queryKey: ['decks'] });
      syncSoon();
      setAdded(out);
      if (out.failed.length) setSaveError(`${out.failed.length} couldn't be added: ${out.failed.map((f) => `${f.hanzi} — ${f.error}`).join('; ')}`);
    } catch (err) {
      setSaveError(describe(err, 'Couldn’t add the cards.'));
    } finally {
      setSaving(false);
    }
  };

  const noun = RECORDING_KIND_NOUNS[kind];
  return (
    <div className="modal-overlay rc-overlay" onClick={onClose}>
      <div className="modal rc-sheet" role="dialog" aria-label="Make flashcards from this recording" onClick={(e) => e.stopPropagation()} data-testid="recording-cards-sheet">
        <div className="rc-head">
          <div>
            <h3 className="rc-title">✨ Make flashcards</h3>
            <div className="rc-sub" lang="zh-CN">From {job?.title || title || `this ${noun}`}</div>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        {phase.kind === 'loading' && (
          <div className="rc-status" role="status" data-testid="recording-cards-loading">
            <span className="rc-spinner" aria-hidden="true" />
            <span>{phase.progress || `Claude is reading the ${noun}…`}</span>
            <small>This takes up to a minute for a long {noun} — you can close this and come back.</small>
          </div>
        )}
        {phase.kind === 'error' && (
          <div className="rc-status">
            <p className="rc-error" role="alert">{phase.text}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void start(true)} data-testid="recording-cards-retry">
              Try again
            </button>
          </div>
        )}

        {job && added && (
          <div className="rc-done" role="status" data-testid="recording-cards-added">
            <strong>
              ✓ {added.created} card{added.created === 1 ? '' : 's'} added to {added.deck_name}
            </strong>
            <span>They come up as new cards within your daily budget, and Real voices plays this {noun} first on them.</span>
            <Link to={`/decks/${added.deck_id}`} className="rc-link" onClick={onClose}>
              Open the deck ›
            </Link>
          </div>
        )}

        {job && !added && job.items.length === 0 && (
          <div className="rc-status" data-testid="recording-cards-empty">
            You already have cards for every new word of this {noun}.
          </div>
        )}

        {job && !added && groups.map((g) => (
          <section key={g.kind} className="rc-group" aria-label={g.label}>
            <h4 className="rc-group-title">
              {g.label} <span className="rc-count">{g.items.length}</span>
            </h4>
            <ul className="rc-items">
              {g.items.map((it) => (
                <RecordingCardRow key={it.id} item={it} on={ticked.has(it.id)} onToggle={() => toggle(it.id)} />
              ))}
            </ul>
          </section>
        ))}

        {job && job.items.length > 0 && !added && (
          <button type="button" className="rc-again" onClick={() => void start(true)} data-testid="recording-cards-again">
            ↻ Suggest again
          </button>
        )}

        {job && (
          <div className="sheet-footer rc-foot">
            {saveError && (
              <p className="rc-error" role="alert">
                {saveError}
              </p>
            )}
            {added ? (
              <button type="button" className="btn btn-primary rc-add" onClick={onClose} data-testid="recording-cards-done">
                Done
              </button>
            ) : job.items.length > 0 ? (
              <>
                <label className="rc-deck">
                  <span>Add to</span>
                  <select value={deckChoice} onChange={(e) => setDeckChoice(e.target.value)} data-testid="recording-cards-deck" aria-label="Deck">
                    <option value={NEW_DECK}>＋ New deck</option>
                    {(decks ?? []).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                {deckChoice === NEW_DECK && (
                  <input
                    className="rc-deck-name"
                    value={deckName}
                    onChange={(e) => setDeckName(e.target.value)}
                    aria-label="New deck name"
                    placeholder="Deck name"
                    maxLength={120}
                    data-testid="recording-cards-deck-name"
                  />
                )}
                <button type="button" className="btn btn-primary rc-add" disabled={count === 0 || saving} onClick={() => void add()} data-testid="recording-cards-add">
                  {saving ? 'Adding…' : recordingAddLabel(count)}
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-secondary rc-add" onClick={onClose}>
                Close
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function RecordingCardRow({ item, on, onToggle }: { item: RecordingCardItem; on: boolean; onToggle: () => void }) {
  return (
    <li className={`rc-item${on ? '' : ' off'}`} data-testid="recording-cards-item" data-kind={item.kind}>
      <label className="rc-item-label">
        <input type="checkbox" checked={on} onChange={onToggle} aria-label={`Add ${item.hanzi}`} />
        <span className="rc-item-body">
          <span className="rc-item-line1">
            <span className="rc-hanzi" lang="zh-CN">
              {item.hanzi}
            </span>
            <span className="rc-pinyin">{item.pinyin}</span>
          </span>
          <span className="rc-english">{item.english}</span>
          {item.line && (
            <span className="rc-from">
              <span lang="zh-CN">“{item.line.text}”</span> · {formatClipTime(item.line.start_ms)}
              {item.count && item.count > 1 ? ` · said ${item.count}×` : ''}
            </span>
          )}
          {item.already_have && <span className="rc-have">Already in your decks</span>}
        </span>
      </label>
    </li>
  );
}
