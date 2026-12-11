/**
 * 🤝 In-person games (shared/in-person/index.ts): the guest link and the host's lobby line.
 * Writes in-person.json; checked by core/…/calls/InPersonParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { guestLink, lobbyLine, inPersonRoundToSend, IN_PERSON_ENGLISH_CAVEAT, IN_PERSON_GUEST, IN_PERSON_HOST, IN_PERSON_GUEST_PATH, IN_PERSON_SOMEONE, type PlayLobby } from '../../../shared/in-person';
import { findActivity, type ActivityRoundResult, type ActivitySpec, type GameEnglishFlag } from '../../../shared/call-activities';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });

const links = [
  ['https://zh.example.com', 'A'.repeat(43)],
  ['https://zh.example.com/', 'abc-_DEF'.repeat(5) + 'xyz'],
  ['http://localhost:3000//', 'q'.repeat(43)],
].map(([origin, token]) => ({ origin, token, link: guestLink(origin, token) }));

const lobbies: { lobby: PlayLobby; record: boolean; line: string }[] = [];
for (const status of ['waiting', 'playing', 'ended'] as const)
  for (const guest_here of [false, true])
    for (const guest_ready of [false, true])
      for (const guest_name of ['', 'Li'])
        for (const record of [false, true]) {
          const lobby: PlayLobby = { status, guest_here, guest_ready, guest_name, knocks: 0, host_here: true };
          lobbies.push({ lobby, record, line: lobbyLine(lobby, { record }) });
        }

// 🎲 What a finished round sends from the host's phone (one mic: everything heard + his typed answer + the round's English).
let seed = 20261213;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
const SPECS = ['bill-dinner', 'dictation-everyday-1'].map((id) => findActivity(id) as ActivitySpec);
const sends = Array.from({ length: 120 }, () => {
  const spec = pick(SPECS);
  const results: ActivityRoundResult[] = Array.from({ length: Math.floor(rnd() * 4) }, (_, i) =>
    rnd() < 0.2 ? { round: i, correct: null, skipped: true } : { round: i, correct: rnd() < 0.5, ...(rnd() < 0.7 ? { answer: pick(['你好', ' 银行 ', '']) } : {}), ...(rnd() < 0.8 ? { by: pick([IN_PERSON_HOST, IN_PERSON_GUEST]) } : {}) },
  );
  const english: GameEnglishFlag[] = Array.from({ length: Math.floor(rnd() * 4) }, (_, i) => ({
    id: `en${i}`, round: Math.floor(rnd() * 4), by: IN_PERSON_SOMEONE, text: pick(['how much', 'what does that mean']), words: 2, at: i,
    ...(rnd() < 0.3 ? { dismissed_by: IN_PERSON_GUEST } : {}),
  }));
  const round = Math.floor(rnd() * 4);
  const speech = Array.from({ length: Math.floor(rnd() * 3) }, () => pick(['这次我请客。', '  不行不行 ', '', '\n', '谢谢']));
  return { spec_id: spec.id, results, english, round, speech, out: inPersonRoundToSend({ spec, results, english }, round, speech) };
});

writeFileSync(
  join(OUT, 'in-person.json'),
  JSON.stringify({ host: IN_PERSON_HOST, guest: IN_PERSON_GUEST, path: IN_PERSON_GUEST_PATH, someone: IN_PERSON_SOMEONE, caveat: IN_PERSON_ENGLISH_CAVEAT, links, lobbies, sends }, null, 1),
);
