import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { getDecks, generateGradedReader } from '../api/client';
import { getDueNoteIds } from '../db/database';
import { Loading } from '../components/Loading';
import { InlineError } from '../components/Toast';
import { DifficultyLevel } from '../types';
import { track, trackError } from '../services/analytics';
import './GenerateReaderPage.css';

const DIFFICULTY_OPTIONS: { value: DifficultyLevel; label: string; description: string }[] = [
  { value: 'beginner', label: 'Beginner', description: 'Very simple sentences, basic grammar' },
  { value: 'elementary', label: 'Elementary', description: 'Simple sentences with connectors' },
  { value: 'intermediate', label: 'Intermediate', description: 'More complex sentences' },
  { value: 'advanced', label: 'Advanced', description: 'Natural flowing prose' },
];

type ReaderSource = 'decks' | 'due_cards';

export function GenerateReaderPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [source, setSource] = useState<ReaderSource>('decks');
  const [selectedDeckIds, setSelectedDeckIds] = useState<string[]>([]);
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('beginner');

  const decksQuery = useQuery({
    queryKey: ['decks'],
    queryFn: getDecks,
  });

  // Words due today, from the same offline queue logic the study session uses
  const dueNoteIds = useLiveQuery(() => getDueNoteIds(), []);
  const dueWordCount = dueNoteIds?.length ?? null;

  const generateMutation = useMutation({
    mutationFn: async () => {
      if (source === 'due_cards') {
        const noteIds = await getDueNoteIds();
        return generateGradedReader({
          source: 'due_cards',
          noteIds,
          topic: topic || undefined,
          difficulty,
        });
      }
      return generateGradedReader({
        // None picked = every deck.
        deckIds: selectedDeckIds.length ? selectedDeckIds : undefined,
        topic: topic || undefined,
        difficulty,
      });
    },
    onSuccess: () => {
      track('reader.generate');
      // Invalidate readers query to show the new generating reader
      queryClient.invalidateQueries({ queryKey: ['readers'] });
      // Navigate immediately to readers list
      navigate('/readers');
    },
    onError: (err) => trackError('reader_generate', err),
  });

  const toggleDeck = (deckId: string) => {
    setSelectedDeckIds((prev) =>
      prev.includes(deckId)
        ? prev.filter((id) => id !== deckId)
        : [...prev, deckId]
    );
  };

  const selectAllDecks = () => {
    if (decksQuery.data) {
      setSelectedDeckIds(decksQuery.data.map((d) => d.id));
    }
  };

  const clearSelection = () => {
    setSelectedDeckIds([]);
  };

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    generateMutation.mutate();
  };

  if (decksQuery.isLoading) {
    return <Loading />;
  }

  // `undefined` = couldn't be loaded, which is not the same as having none.
  const decks = decksQuery.data;
  const noDecks = decks?.length === 0;

  return (
    <div className="page">
      <div className="container" style={{ maxWidth: '600px' }}>
        <h1 className="mb-2">Generate Graded Reader</h1>
        <p className="text-light mb-4">
          Claude writes a short story at the level you pick. It keeps to the words you've already
          learned. Until you know enough of them, it also uses common everyday words of that level.
        </p>

        <form onSubmit={handleGenerate}>
          {noDecks && (
            <div className="card mb-4" data-testid="gen-no-decks">
              <p style={{ margin: 0 }}>
                You have no decks yet, so the story uses common everyday words of the level you pick.
              </p>
            </div>
          )}

          {/* Source Selection */}
          {!noDecks && (
          <div className="card mb-4">
            <h3 style={{ margin: '0 0 0.75rem 0' }}>Story Source</h3>
            <div className="flex flex-col gap-2">
              {([
                {
                  value: 'decks' as ReaderSource,
                  label: 'From decks',
                  description: "Uses the words you've learned in the decks you pick",
                },
                {
                  value: 'due_cards' as ReaderSource,
                  label: "From today's due cards",
                  description: dueWordCount === null
                    ? 'Weaves the words due for review today into a natural story'
                    : `Weaves your ${dueWordCount} due word${dueWordCount === 1 ? '' : 's'} into a natural story (best effort — realism over coverage)`,
                },
              ]).map((option) => (
                <label
                  key={option.value}
                  className={`gen-option${source === option.value ? ' selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="source"
                    value={option.value}
                    checked={source === option.value}
                    onChange={() => setSource(option.value)}
                    className="gen-option-input"
                  />
                  <span className="gen-option-mark" aria-hidden="true" />
                  <span className="gen-option-text">
                    <span className="gen-option-label">{option.label}</span>
                    <span className="gen-option-desc">{option.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          )}

          {/* Deck Selection */}
          {source === 'decks' && !noDecks && (
          <div className="card mb-4">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0 }}>Select Decks</h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={selectAllDecks}
                >
                  Select All
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={clearSelection}
                >
                  Clear
                </button>
              </div>
            </div>

            {!decks ? (
              <p className="text-light" style={{ margin: 0 }}>Couldn't load your decks. The story will use the words you've learned in all of them.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {decks.map((deck) => (
                  <label
                    key={deck.id}
                    className={`gen-option gen-option-check${selectedDeckIds.includes(deck.id) ? ' selected' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedDeckIds.includes(deck.id)}
                      onChange={() => toggleDeck(deck.id)}
                      className="gen-option-input"
                    />
                    <span className="gen-option-mark" aria-hidden="true" />
                    <span className="gen-option-text">
                      <span className="gen-option-label">{deck.name}</span>
                      {deck.description && (
                        <span className="gen-option-desc">{deck.description}</span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            )}

            {decks && (
              <p className="text-light mt-2" style={{ fontSize: '0.875rem' }}>
                {selectedDeckIds.length > 0
                  ? `${selectedDeckIds.length} deck${selectedDeckIds.length > 1 ? 's' : ''} selected`
                  : 'No deck selected: the story uses the words from all of them'}
              </p>
            )}
          </div>
          )}

          {/* Topic (Optional) */}
          <div className="card mb-4">
            <h3 style={{ margin: '0 0 0.75rem 0' }}>Topic (Optional)</h3>
            <input
              type="text"
              className="form-input"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g., A day at the park, Shopping adventure..."
              style={{ marginBottom: '0.5rem' }}
            />
            <p className="text-light" style={{ fontSize: '0.75rem', margin: 0 }}>
              Leave blank and Claude chooses one
            </p>
          </div>

          {/* Difficulty Selection */}
          <div className="card mb-4">
            <h3 style={{ margin: '0 0 0.75rem 0' }}>Difficulty Level</h3>
            <div className="flex flex-col gap-2">
              {DIFFICULTY_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={`gen-option${difficulty === option.value ? ' selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="difficulty"
                    value={option.value}
                    checked={difficulty === option.value}
                    onChange={() => setDifficulty(option.value)}
                    className="gen-option-input"
                  />
                  <span className="gen-option-mark" aria-hidden="true" />
                  <span className="gen-option-text">
                    <span className="gen-option-label">{option.label}</span>
                    <span className="gen-option-desc">{option.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Error Message */}
          {generateMutation.error && (
            <InlineError
              message={(generateMutation.error as Error).message || "Couldn't start the story. Please try again."}
            />
          )}

          {/* Generate Button: pinned while the deck list scrolls */}
          <div className="page-footer">
            <button
              type="submit"
              className="btn btn-primary btn-lg btn-block"
              disabled={
                generateMutation.isPending ||
                (source === 'due_cards' && !dueWordCount)
              }
            >
              {generateMutation.isPending ? (
                <>
                  <span className="spinner" style={{ width: '20px', height: '20px' }} />
                  Generating Story...
                </>
              ) : source === 'due_cards' ? (
                `Generate from Today's Due Cards${dueWordCount ? ` (${dueWordCount})` : ''}`
              ) : (
                'Generate Story'
              )}
            </button>
          </div>

          {source === 'due_cards' && dueWordCount === 0 && (
            <p className="text-light text-center mt-2" style={{ fontSize: '0.875rem' }}>
              No cards due right now — nothing to build a story from
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
