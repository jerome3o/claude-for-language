/** 🌍 Name It — the maker's words, the same in the web and the Lab app (docs/NAME_IT.md "Making one"). */
import { NAME_IT_CACHE_SECONDS, NAME_IT_MIN_OBJECTS } from './types';

/** Said before anything is public. */
export const NAME_IT_CONFIRM = {
  title: 'Make this public?',
  points: [
    'Anyone with the link can see this photo. They don’t need an account.',
    'Check who and what is in it first: faces, names, addresses, screens.',
    'Your name isn’t shown, and the photo’s hidden details (like where it was taken) are removed.',
    'You can turn the link off whenever you want.',
  ],
  yes: 'Yes, make it public',
} as const;

export const NAME_IT_OFF_NOTE = `The link stops working and the public copy is deleted. A phone that has just loaded it may still open it for up to ${Math.round(NAME_IT_CACHE_SECONDS / 60)} minutes, and a page that is already open stays until it’s closed.`;

/** Why the "next" button can't be pressed yet (null = it can). */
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
