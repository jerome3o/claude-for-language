/** The way in on Tone ear's start screen: "👂 Things you misheard · N" (docs/TONES.md). */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { loadMisheard } from '../../services/misheard';
import './misheard.css';

export function MisheardRow() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let on = true;
    void loadMisheard().then(({ pairs }) => on && setN(pairs.length));
    return () => {
      on = false;
    };
  }, []);
  return (
    <Link to="/practice/tones/misheard" className="mh-entry" data-testid="tone-ear-misheard">
      <span className="mh-entry-icon" aria-hidden="true">👂</span>
      <span className="mh-entry-body">
        <strong>Things you misheard{n ? ` · ${n}` : ''}</strong>
        <span className="mh-entry-sub">{n === 0 ? 'In study, long-press an example sentence → “I heard something else”' : 'What it was, and what you heard instead'}</span>
      </span>
      <span aria-hidden="true">›</span>
    </Link>
  );
}
