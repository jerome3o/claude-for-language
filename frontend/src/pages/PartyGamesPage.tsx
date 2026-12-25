/**
 * 🎉 Family party games (docs/PARTY_GAMES.md; `/party-games`, More → Games & practice): what they are in two lines, and
 * Start — or back to the party that is still open.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { partyLink } from '@shared/party/protocol';
import { createParty, getOpenParty } from '../api/party';
import { GAMES } from '../components/party/PartyHost';
import '../components/party/party.css';

export const partyLinkKey = (id: string) => `party-link:${id}`;

export function PartyGamesPage() {
  const navigate = useNavigate();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getOpenParty().then((r) => setOpen(r?.id ?? null), () => undefined);
  }, []);
  const start = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await createParty();
      const link = partyLink(r.app_url || window.location.origin, r.token);
      try {
        localStorage.setItem(partyLinkKey(r.room.id), link);
      } catch {
        /* private mode: the room offers a new link */
      }
      navigate(`/party-games/${r.room.id}`, { state: { link } });
    } catch (err) {
      setError(navigator.onLine === false ? 'You’re offline — a party needs the internet on every phone.' : err instanceof Error ? err.message : 'Couldn’t start it');
      setBusy(false);
    }
  };
  return (
    <div className="pt-start" data-testid="party-start-page">
      <h1>🎉 Family party games</h1>
      <p>For you and people who speak no Chinese. They scan a code and play in English on their own phones — you do all the Chinese.</p>
      {(['remote', 'subs'] as const).map((g) => (
        <div key={g} className={`pt-startcard ${g}`}>
          <span aria-hidden="true">{GAMES[g].emoji}</span>
          <span><b>{GAMES[g].name}</b>{GAMES[g].line}</span>
        </div>
      ))}
      {open && <button type="button" className="pt-btn go huge" onClick={() => navigate(`/party-games/${open}`)} data-testid="party-resume">▶ Back to your party</button>}
      <button type="button" className={`pt-btn ${open ? 'ghost' : 'go huge'}`} disabled={busy} onClick={() => void start()} data-testid="party-create">{busy ? 'Starting…' : open ? 'Start a new party (ends the open one)' : 'Start a party'}</button>
      {error && <p className="pt-problem" role="alert">{error}</p>}
    </div>
  );
}
