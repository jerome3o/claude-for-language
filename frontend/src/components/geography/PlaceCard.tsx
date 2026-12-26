/**
 * 🗺️ A place's card on the explorable map (docs/GEOGRAPHY.md "Explore"): 汉字, pinyin, English, ▶ (the app's word audio),
 * where it is, how he did on it this round, a picture and its facts — a few at half height, all of them once it is
 * dragged up / "More". Tapping the 汉字 opens the language explorer on its characters.
 */
import { useEffect, useState } from 'react';
import { GEO_FACT_TOPIC_LABEL, GEO_PHOTO_PATH, geoBriefFacts, geoPhotoCredit, geoPlaceOutcome, type GeoPlaceCard, type GeoRound } from '@shared/geography';
import { useLessonSpeak } from '../editor/useLessonSpeak';

export interface PlaceCardProps {
  card: GeoPlaceCard;
  /** The round just played (null = exploring from the hub). */
  round: GeoRound | null;
  /** All the facts, or the few that fit. */
  full: boolean;
  onCharacters: () => void;
  onStep: (step: 1 | -1) => void;
  onMore: () => void;
  onClose: () => void;
}

/** The picture: a fixed frame while it loads, nothing at all when it can't (offline and never seen). */
function Photo({ card }: { card: GeoPlaceCard }) {
  const photo = card.photo;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  if (!photo || state === 'failed') return null;
  return (
    <figure className="gx-photo" data-testid="geography-photo" data-state={state}>
      <img src={`${GEO_PHOTO_PATH}${photo.file}`} alt={photo.shows} draggable={false} decoding="async" onLoad={() => setState('ready')} onError={() => setState('failed')} />
      <figcaption>
        <span className="gx-photo-shows">{photo.shows}</span>
        <a href={photo.source} target="_blank" rel="noreferrer" data-testid="geography-photo-credit">{geoPhotoCredit(photo)}</a>
      </figcaption>
    </figure>
  );
}

export function PlaceCard({ card, round, full, onCharacters, onStep, onMore, onClose }: PlaceCardProps) {
  const speak = useLessonSpeak();
  const outcome = round ? geoPlaceOutcome(round, card.id) : null;
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
    };
  }, []);
  return (
    <article className={`gx-card ${full ? 'is-full' : ''} ${!full && card.facts.length > 1 ? 'has-more' : ''}`} data-testid="geography-place" data-place={card.id} aria-label={`${card.hanzi} ${card.pinyin}`}>
      <header className="gx-card-head">
        <button type="button" className="gx-name" onClick={onCharacters} data-testid="geography-place-characters" aria-label={`${card.hanzi} — look at its characters`}>
          <span className="gx-name-zh" lang="zh-CN">{card.hanzi}</span>
          <span className="gx-name-py">{card.pinyin}</span>
        </button>
        <button type="button" className="gx-round" onClick={() => speak(card.hanzi)} aria-label={`Play ${card.hanzi}`} data-testid="geography-place-play">▶</button>
        <button type="button" className="gx-round" onClick={() => onStep(-1)} aria-label="The place before" data-testid="geography-place-prev">‹</button>
        <button type="button" className="gx-round" onClick={() => onStep(1)} aria-label="The next place" data-testid="geography-place-next">›</button>
        <button type="button" className="gx-round" onClick={onClose} aria-label="Close the card" data-testid="geography-place-close">✕</button>
      </header>
      <p className="gx-where">
        <strong>{card.english}</strong>
        {card.where && <span data-testid="geography-place-where"> · {card.where}</span>}
      </p>
      <div className="gx-tags">
        {outcome && <span className={`gx-outcome is-${outcome.mark}`} data-testid="geography-place-outcome" data-mark={outcome.mark}>{outcome.text}</span>}
        <button type="button" className="gx-chip" onClick={onCharacters}>字 Characters</button>
      </div>
      <Photo key={card.id} card={card} />
      {card.facts.length > 0 && (
        <ul className="gx-facts" data-testid="geography-place-facts">
          {(full ? card.facts : geoBriefFacts(card.facts)).map((f) => (
            <li key={f.id} data-testid={`geography-place-fact-${f.id}`}>
              <button type="button" className="gx-fact-play" onClick={() => speak(f.zh)} aria-label={`Play: ${f.en}`}>▶</button>
              <div>
                {full && <span className="gx-fact-topic">{GEO_FACT_TOPIC_LABEL[f.topic]}</span>}
                <span className="gx-fact-zh" lang="zh-CN">{f.zh}</span>
                <span className="gx-fact-py">{f.pinyin}</span>
                <span className="gx-fact-en">{f.en}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!full && card.facts.length > 1 && (
        <button type="button" className="gx-more" onClick={onMore} data-testid="geography-place-more">More about {card.hanzi} ⌃</button>
      )}
      {full && card.photo && !online && <p className="gx-offline">Pictures you haven’t seen yet need a connection.</p>}
    </article>
  );
}
