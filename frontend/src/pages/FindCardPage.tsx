import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { NoteSearchResults } from '../components/NoteSearchResults';
import './FindCardPage.css';

/**
 * `/find` — "Find a card" (docs/STUDY_SESSION.md "Find a card"), opened from the 🔍 bar at the
 * bottom of Home. Jerome: "I remembered that I have this card, 走一步看一步 … a search bar on the
 * front page … it shows you the list of cards, and instead of the edit card ability you've got
 * the pop-up menu … I want this bumped up, study it today, and which version of the card."
 *
 * The field sits at the TOP of its own screen (the keyboard never covers the results, as it would
 * under a field at the bottom of Home's scroll), searches every card on the device offline (the
 * Decks search: shared/decks/search.ts, best match first), and a result opens the card's actions
 * sheet (components/cards/CardActionsSheet.tsx). URL-backed: `/find?q=走一步`.
 */
export function FindCardPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get('q') ?? '';
  const [query, setQuery] = useState(urlQuery);
  const [debounced, setDebounced] = useState(urlQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 200);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => {
    if (debounced === urlQuery) return;
    setParams(debounced ? { q: debounced } : {}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <div className="page">
      <div className="container find-card" data-testid="find-card-page">
        <div className="find-card-head">
          <button type="button" className="find-card-back" onClick={() => navigate(-1)} aria-label="Back">
            ←
          </button>
          <div className="search-input-container find-card-field">
            <input
              ref={inputRef}
              type="search"
              className="search-input"
              placeholder="Find a card — 汉字, pinyin, English"
              lang="zh-CN"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Find a card"
              data-testid="find-card-input"
              enterKeyHint="search"
            />
          </div>
        </div>
        {debounced.trim() ? (
          <NoteSearchResults query={debounced} where="home" />
        ) : (
          <div className="find-card-empty" data-testid="find-card-empty">
            <div className="find-card-empty-icon" aria-hidden="true">🔍</div>
            <p>Search every card on this phone — hanzi, pinyin (tones and spaces optional), English or a sentence.</p>
            <p className="find-card-empty-sub">Tap a card to ⚡ study it today, choose which card, edit it or look it up.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default FindCardPage;
