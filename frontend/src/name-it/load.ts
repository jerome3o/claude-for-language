/** 🌍 Name It — the whole game in two requests (its JSON, its picture), kept in memory: from then on no network is needed. */
import type { NameItGame, NameItWaiting } from '@shared/name-it';
import { apiBaseFor } from '../api/apiBase';

export interface LoadedGame {
  game: NameItGame;
  /** The picture, as an address in this page's memory. */
  picture: string;
}

/** Turned off, or never there. */
export class GameGone extends Error {}

const base = () => apiBaseFor(window.location.hostname, import.meta.env.VITE_API_URL);

async function get(path: string): Promise<Response> {
  // No cookies, no referrer beyond the site: the server learns nothing about who plays.
  const r = await fetch(`${base()}${path}`, { credentials: 'omit' });
  if (r.status === 404) throw new GameGone();
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}

/** The game, or (202) that it isn't there yet. */
export async function loadGame(id: string): Promise<LoadedGame | NameItWaiting> {
  const r = await get(`/api/name-it/${encodeURIComponent(id)}`);
  if (r.status === 202) return { state: ((await r.json()) as NameItWaiting).state === 'failed' ? 'failed' : 'making' };
  const game = (await r.json()) as NameItGame;
  if (!Array.isArray(game?.objects) || !game.objects.length) throw new GameGone();
  const blob = await (await get(game.picture)).blob();
  return { game, picture: URL.createObjectURL(blob) };
}
