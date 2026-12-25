/**
 * 🎉 Party games (docs/PARTY_GAMES.md) — who is playing: each phone's first name and its ANIMAL.
 *
 * The family never says a name in Chinese, and his phone has to: "bring a spoon to Emma" is spoken as
 * "把勺子拿给熊猫" — Emma is the panda. So a guest's typed name is only ever shown on the phones; it never
 * goes into a voice clip (which is kept), and he learns eight animals on the way.
 */

export type AvatarId = 'panda' | 'fox' | 'tiger' | 'rabbit' | 'frog' | 'monkey' | 'lion' | 'owl';

export interface Avatar {
  id: AvatarId;
  emoji: string;
  en: string;
  zh: string;
  py: string;
  color: string;
}

export const AVATARS: readonly Avatar[] = [
  { id: 'panda', emoji: '🐼', en: 'Panda', zh: '熊猫', py: 'xióngmāo', color: '#334155' },
  { id: 'fox', emoji: '🦊', en: 'Fox', zh: '狐狸', py: 'húli', color: '#ea580c' },
  { id: 'rabbit', emoji: '🐰', en: 'Rabbit', zh: '兔子', py: 'tùzi', color: '#db2777' },
  { id: 'frog', emoji: '🐸', en: 'Frog', zh: '青蛙', py: 'qīngwā', color: '#16a34a' },
  { id: 'monkey', emoji: '🐵', en: 'Monkey', zh: '猴子', py: 'hóuzi', color: '#92400e' },
  { id: 'tiger', emoji: '🐯', en: 'Tiger', zh: '老虎', py: 'lǎohǔ', color: '#ca8a04' },
  { id: 'lion', emoji: '🦁', en: 'Lion', zh: '狮子', py: 'shīzi', color: '#b45309' },
  { id: 'owl', emoji: '🦉', en: 'Owl', zh: '猫头鹰', py: 'māotóuyīng', color: '#7c3aed' },
];

export const AVATAR_IDS: readonly AvatarId[] = AVATARS.map((a) => a.id);

export function avatarOf(id: string): Avatar {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}

export function isAvatarId(id: unknown): id is AvatarId {
  return typeof id === 'string' && AVATAR_IDS.includes(id as AvatarId);
}

/** The next free animal after `current` (tapping your animal changes it), or the same one when all are taken. */
export function nextAvatar(current: AvatarId | null, taken: readonly AvatarId[]): AvatarId {
  const start = current ? AVATAR_IDS.indexOf(current) + 1 : 0;
  for (let i = 0; i < AVATAR_IDS.length; i++) {
    const id = AVATAR_IDS[(start + i) % AVATAR_IDS.length];
    if (!taken.includes(id)) return id;
  }
  return current ?? AVATAR_IDS[0];
}

export const MAX_PARTY_NAME = 16;

/** A typed first name, as untrusted text: one line, no control / direction characters, at most MAX_PARTY_NAME. */
export function cleanPartyName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const flat = raw
    .slice(0, 200)
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(flat).slice(0, MAX_PARTY_NAME).join('').trim();
}

/** Two people called Sam: the second is "Sam 2". */
export function uniquePartyName(name: string, taken: readonly string[]): string {
  const lower = taken.map((t) => t.toLowerCase());
  if (!lower.includes(name.toLowerCase())) return name;
  for (let i = 2; i < 20; i++) {
    const next = `${Array.from(name).slice(0, MAX_PARTY_NAME - 3).join('').trim()} ${i}`;
    if (!lower.includes(next.toLowerCase())) return next;
  }
  return name;
}
