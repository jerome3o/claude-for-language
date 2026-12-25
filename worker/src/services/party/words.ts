/** 🎬 Bad subtitles: the room's dictionary — the shipped segmenter + shared/party/data/gloss.txt, parsed once per isolate. */
import { SECRETS, badSubtitle, parseGlosses, type Glosser, type Secret, type Subtitle } from '@shared/party';
import { segmentDictionary } from '../segmenter';
// A relative path, not '@shared': wrangler's module rules resolve the file from the importer's folder.
import glossText from '../../../../shared/party/data/gloss.txt';

let glosser: Glosser | null = null;
let words: Set<string> | null = null;

function theGlosser(): Glosser {
  return (glosser ??= { dict: segmentDictionary(), glosses: parseGlosses(glossText) });
}

export function partySubtitle(text: string, secret: Secret | null): Subtitle {
  return badSubtitle(text, secret, theGlosser());
}

/** Is it an English word the dictionary or the secrets know? ("house" typed for "horse" is a guess of its own.) */
export function isEnglishWord(w: string): boolean {
  if (!words) {
    words = new Set();
    for (const g of theGlosser().glosses.values()) for (const x of g.toLowerCase().split(/[^a-z]+/)) if (x.length > 2) words.add(x);
    for (const s of SECRETS) for (const a of [s.en, ...s.ok]) words.add(a.toLowerCase().replace(/[^a-z]/g, ''));
  }
  return words.has(w);
}
