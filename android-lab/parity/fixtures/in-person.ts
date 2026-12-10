/**
 * 🤝 In-person games (shared/in-person/index.ts): the guest link and the host's lobby line.
 * Writes in-person.json; checked by core/…/calls/InPersonParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { guestLink, lobbyLine, IN_PERSON_GUEST, IN_PERSON_HOST, IN_PERSON_GUEST_PATH, type PlayLobby } from '../../../shared/in-person';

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

writeFileSync(
  join(OUT, 'in-person.json'),
  JSON.stringify({ host: IN_PERSON_HOST, guest: IN_PERSON_GUEST, path: IN_PERSON_GUEST_PATH, links, lobbies }, null, 1),
);
