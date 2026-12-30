/** 🌍 Name It — the maker's words, the same in the web and the Lab app (docs/NAME_IT.md "Making one"). */
import { NAME_IT_CACHE_SECONDS, NAME_IT_MIN_OBJECTS } from './types';

/** The one thing said before the tap that makes a game: that tap is the maker's yes to it. */
export function publicLine(source: 'upload' | 'generated'): string {
  return `Anyone with the link can see this ${source === 'upload' ? 'photo' : 'picture'}.`;
}

/** Under the link while the game is being made. */
export const NAME_IT_MAKING = 'Getting it ready, about a minute. You can send the link now: it turns into the game by itself.';

/** With what went wrong, over "Try again". */
export const NAME_IT_SAME_LINK = 'The link stays the same.';

export const NAME_IT_OFF_NOTE = `The link stops working and the public copy is deleted. A phone that has just loaded it may still open it for up to ${Math.round(NAME_IT_CACHE_SECONDS / 60)} minutes, and a page that is already open stays until it’s closed.`;

/** Taking things out of a live game: why it can't be saved like this (null = it can). */
export function reviewProblem(kept: number): string | null {
  return kept >= NAME_IT_MIN_OBJECTS ? null : `Keep at least ${NAME_IT_MIN_OBJECTS} things`;
}

export function thingsText(n: number): string {
  return `${n} ${n === 1 ? 'thing' : 'things'}`;
}

/** Under the title once it is live. */
export function liveText(objects: number, leftOut: number): string {
  const base = `${thingsText(objects)} to name, in 6 languages.`;
  return leftOut > 0 ? `${base} ${thingsText(leftOut)} had no good name in every language and ${leftOut === 1 ? 'was' : 'were'} left out.` : base;
}
