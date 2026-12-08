/**
 * ✨ Make flashcards from a recording (shared/recording-cards): refs, the default deck name, the card's
 * "📺 From <title> · 12:34" line and its link, the sheet's groups and labels. Writes recording-cards.json;
 * checked by core/…/RecordingCardsParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseRecordingRef,
  recordingAddLabel,
  recordingDeckName,
  recordingItemGroups,
  recordingItemTicked,
  recordingSourceHref,
  recordingSourceLine,
  type RecordingCardKind,
} from '../../../shared/recording-cards';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const refs = ['video:abc123', 'upload:ua-1', 'upload:uv_abc', 'podcast:ep:9', 'call:x', 'video:', ':abc', 'videoabc', '', 'conversation:s1', 'upload:用户'];
const names: Array<[string | null, string | null]> = [
  ['Episode 3', 'Made-up Channel'],
  ['  Episode 3 ', '  '],
  ['', null],
  [null, null],
  ['第一集', null],
  ['A　long\n\ttitle', null],
  ['长'.repeat(100), null],
  ['x', 'Series  with   spaces '],
  ['😀'.repeat(85), null],
];
const lines: Array<[string | null, string | null, number | null]> = [
  ['video:abc', '小欢喜 第1集', 754_000],
  ['upload:u1', null, null],
  ['podcast:e1', 'Ep 3', 5000],
  ['podcast:e1', '  ', 3_725_000],
  ['video:abc', 'T', -5],
  ['video:abc', 'T', 0],
  [null, 'T', 1],
  ['call:abc', 'T', 1],
];
const kinds: RecordingCardKind[][] = [['name', 'word', 'word'], ['phrase'], [], ['word', 'phrase', 'name', 'phrase']];

writeFileSync(
  join(OUT, 'recording-cards.json'),
  JSON.stringify({
    refs: refs.map((r) => ({ ref: r, out: parseRecordingRef(r) })),
    names: names.map(([title, label]) => ({ title, label, out: recordingDeckName(title, label) })),
    lines: lines.map(([ref, title, at]) => ({
      ref,
      title,
      at,
      line: recordingSourceLine({ recording_ref: ref, recording_title: title, recording_at_ms: at }),
      lab: recordingSourceHref({ recording_ref: ref, recording_at_ms: at }, 'lab'),
      web: recordingSourceHref({ recording_ref: ref, recording_at_ms: at }, 'web'),
    })),
    groups: kinds.map((ks) => ({ kinds: ks, out: recordingItemGroups(ks.map((kind, i) => ({ kind, i }))).map((g) => ({ kind: g.kind, label: g.label, items: g.items.map((x) => x.i) })) })),
    ticked: [true, false].map((a) => ({ already_have: a, out: recordingItemTicked({ already_have: a }) })),
    labels: [0, 1, 2, 40].map((n) => ({ n, out: recordingAddLabel(n) })),
  }),
);
