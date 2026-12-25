/**
 * 🎉 Party games (shared/party): his phone's half — the animals, the link, the points, the countdown, his transcript cut
 * into lines — and the views of whole games the engine plays. Writes party.json; checked by core/…/party/PartyParityTest.kt.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  ACT_MS, AVATARS, CUE_MS, EMPTY_LISTEN, HINTS, LINE_HARD_MAX, LINE_SOFT_MAX, MAX_LINE_CHARS, NOPE_AFTER_MS, PARTY_GUEST_PATH, REACTIONS, TALK_MS,
  addPlayer, chineseOnly, findSecret, foldListen, guestAct, hostAct, lastLineId, newParty, partyLink, presence, randomCommand, remotePoints, secondsLeft, setBetter, tick, viewFor,
  type Ctx, type GuestAction, type HintKind, type HostAction, type PartyLine, type PartyState, type PartyView,
} from '../../../shared/party';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
let seed = 20261225;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];

const links = [['https://zh.example.com', 'A'.repeat(43)], ['http://localhost:3000//', 'q'.repeat(43)]].map(([origin, token]) => ({ origin, token, link: partyLink(origin, token) }));

const KINDS = HINTS.map((h) => h.kind) as HintKind[];
const points = Array.from({ length: 300 }, () => {
  const elapsed = Math.floor(rnd() * 60_000) - 2000;
  const hints = KINDS.filter(() => rnd() < 0.4);
  return { elapsed, hints, points: remotePoints(elapsed, hints) };
});
const seconds = Array.from({ length: 120 }, () => {
  const now = 1_800_000_000_000 + Math.floor(rnd() * 1000);
  const deadline = rnd() < 0.1 ? null : now + Math.floor(rnd() * 12_000) - 4000;
  return { now, deadline, left: secondsLeft(deadline, now) };
});

// His live transcript: runs of messages, folded one by one, then the turn ends.
const BITS = ['这个', '动物', '很大', '，', '。', '它有四条腿', '鼻子', '嗯，', 'elephant', ' is it a dog? ', '？', '我不知道怎么说', '𠮷', '3', '、', '住在非洲的很大的草地上面', '!', '；'];
const listens = Array.from({ length: 200 }, (_, run) => {
  let state = EMPTY_LISTEN;
  const steps: { raw: string; flush: boolean; restarted: boolean; after: number; send: PartyLine[] }[] = [];
  let after = 0;
  const n = 1 + Math.floor(rnd() * 8);
  for (let i = 0; i <= n; i++) {
    const flush = i === n;
    const tokens = Array.from({ length: Math.floor(rnd() * 5) }, () =>
      rnd() < 0.12 ? { text: pick(['<end>', '<fin>']), is_final: rnd() < 0.8 } : { text: pick(BITS), is_final: rnd() < 0.6, ...(rnd() < 0.3 ? { language: pick(['zh', 'en']) } : {}) },
    );
    // Every fourth run: words heard, then revised to nothing, then the pause.
    const misheard = run % 4 === 0 ? [{ tokens: [{ text: pick(['大象', '是狗', '𠮷它']), is_final: false }] }, { tokens: [] }, { tokens: [{ text: '<end>', is_final: true }] }][i] : undefined;
    const raw = flush ? '' : misheard ? JSON.stringify(misheard) : rnd() < 0.05 ? 'not json' : rnd() < 0.05 ? '{"finished":true}' : JSON.stringify({ tokens });
    // Now and then the room has lines this phone didn't fold: typed ones, or those from before a restart.
    if (rnd() < 0.25) after += 1 + Math.floor(rnd() * 2);
    if (rnd() < 0.1) state = EMPTY_LISTEN;
    const restarted = state === EMPTY_LISTEN;
    const r = foldListen(state, raw, flush, after);
    state = r.state;
    steps.push({ raw, flush, restarted, after, send: r.send });
    after = lastLineId([{ id: after }], r.send.at(-1) ?? null);
  }
  return { steps };
});
const chinese = BITS.concat(['Hello 你好，world。', '']).map((text) => ({ text, out: chineseOnly(text) }));

// Whole games, played by the engine: every view his phone would get.
const views: { view: PartyView; what: string }[] = [];
let now = 1_800_000_000_000;
const online = new Set<string>();
const ctx = (): Ctx => ({ now, online, hostOnline: true, isWord: () => false, subtitle: (text, secret) => ({ en: `gloss of ${text.length}`, cheat: !!secret && text.includes(secret.zh) }) });
let s: PartyState = newParty('Jerome', 7, now);
const see = (what: string) => views.push({ what, view: viewFor(s, 'host', ctx()) });
const host = (a: HostAction) => {
  s = hostAct(tick(s, ctx()), a, ctx()) ?? s;
  see(`host ${a.t}`);
};
const guest = (id: string, a: GuestAction) => {
  s = guestAct(tick(s, ctx()), id, a, ctx()) ?? s;
  see(`guest ${a.t}`);
};
const wait = (ms: number) => {
  now += ms;
  s = tick(s, ctx());
  see('time');
};
see('empty');
for (const [id, name] of [['g1', 'Ana'], ['g2', 'Ben'], ['g3', 'Cat']]) {
  s = addPlayer(s, id, name, ctx())!;
  online.add(id);
  s = presence(s, ctx(), id);
  see('joined');
}
for (const level of ['easy', 'harder'] as const) {
  host({ t: 'start', game: 'remote', level });
  while (s.phase !== 'end') {
    const setter = s.remote!.setter!;
    const c = randomCommand(level, s.players.map((p) => ({ avatar: p.avatar, name: p.name })), rnd);
    guest(setter, { t: 'command', action: c.action, picks: c.picks });
    host({ t: 'clip_ready', round: s.round });
    wait(CUE_MS);
    for (const k of KINDS) if (rnd() < 0.4) host({ t: 'hint', kind: k });
    // Somebody says ✓ at once: the others still get their ✗.
    if (rnd() < 0.3) guest('g1', { t: 'vote', v: 'yes' });
    wait(NOPE_AFTER_MS + Math.floor(rnd() * 9000));
    if (rnd() < 0.5) host({ t: 'done' });
    for (const p of ['g1', 'g2', 'g3']) if (s.phase === 'act') guest(p, { t: 'vote', v: pick(['yes', 'yes', 'close', 'no'] as const) });
    host({ t: 'next' });
  }
  host({ t: 'start', game: 'subs', level });
  while (s.phase !== 'end') {
    if (rnd() < 0.4) host({ t: 'swap' });
    const secret = findSecret(s.subs!.secret)!;
    host({ t: 'talk' });
    host({ t: 'line', id: 1, text: '这个很', final: false });
    host({ t: 'line', id: 1, text: '这个很大', final: true });
    if (rnd() < 0.5) host({ t: 'line', id: 2, text: `它是${secret.zh}`, final: true });
    guest('g1', { t: 'guess', text: 'something else' });
    wait(Math.floor(rnd() * 40_000));
    if (rnd() < 0.7) guest(pick(['g1', 'g2', 'g3']), { t: 'guess', text: secret.en });
    else host({ t: 'give_up' });
    s = setBetter(s, s.round, rnd() < 0.8 ? { english: 'It is big.', better_zh: '它很大。', better_py: 'Tā hěn dà.', tip: 'Say 它.' } : null);
    see('better');
    host({ t: 'next' });
  }
}

writeFileSync(
  join(OUT, 'party.json'),
  JSON.stringify({
    avatars: AVATARS, reactions: REACTIONS, path: PARTY_GUEST_PATH, hints: HINTS, act_ms: ACT_MS, cue_ms: CUE_MS, talk_ms: TALK_MS,
    limits: [LINE_SOFT_MAX, LINE_HARD_MAX, MAX_LINE_CHARS], links, points, seconds, listens, chinese, views,
  }),
);
