/** 🎉 Party games: whole games against the rules — turns, votes, deadlines, points, and what each phone may see (docs/PARTY_GAMES.md). */
import { describe, expect, it } from 'vitest';
import {
  ACT_MS, BUILD_MS, CUE_MS, CUE_WAIT_MS, MAX_GUESTS, NOPE_AFTER_MS, REVEAL_MS, SEAT_KEPT_MS, TALK_MS, VOTE_GRACE_MS, WRONG_PICK_MS,
  addPlayer, cleanGuestAction, cleanHostAction, cleanPartyName, findSecret, guestAct, hostAct, newParty, nextTick, partyAwards, presence, remotePoints, remoteScores, roundsFor, saidIn, setBetter, speechFor, subsScores, tick, uniquePartyName, viewFor, voteVerdict, EMPTY_HOST_STATS, EMPTY_STATS,
  type Ctx, type GuestAction, type HostAction, type PartyState,
} from './index';

const T0 = 1_800_000_000_000;

class Game {
  s: PartyState;
  now = T0;
  on = new Set<string>();
  hostOnline = true;
  constructor(names: string[], seed = 42) {
    this.s = newParty('Jerome', seed, T0);
    names.forEach((n, i) => this.join(`g${i + 1}`, n));
  }
  get c(): Ctx {
    return {
      now: this.now, online: this.on, hostOnline: this.hostOnline, isWord: () => false,
      subtitle: (text, secret) => ({ en: text.replace(secret?.zh ?? '#', '🚨 CHEATING'), cheat: !!secret && text.includes(secret.zh) }),
    };
  }
  join(id: string, name: string): boolean {
    const n = addPlayer(this.s, id, name, this.c);
    if (!n) return false;
    this.on.add(id);
    this.s = n;
    return true;
  }
  host(a: HostAction): boolean {
    this.s = tick(this.s, this.c);
    const n = hostAct(this.s, a, this.c);
    if (n) this.s = n;
    return !!n;
  }
  guest(id: string, a: GuestAction): boolean {
    this.s = tick(this.s, this.c);
    const n = guestAct(this.s, id, a, this.c);
    if (n) this.s = n;
    return !!n;
  }
  wait(ms: number) {
    this.now += ms;
    this.s = tick(this.s, this.c);
  }
  offline(id: string) {
    this.on.delete(id);
    this.s = presence(this.s, this.c, id);
  }
  online(id: string) {
    this.on.add(id);
    this.s = presence(this.s, this.c, id);
  }
  view(who: string) {
    return viewFor(this.s, who, this.c);
  }
  /** From build to act: the setter sends a sock on the head, his phone has the voice. */
  toAct(): string {
    const setter = this.s.remote!.setter!;
    expect(this.guest(setter, { t: 'command', action: 'put', picks: ['sock', 'head'] })).toBe(true);
    this.host({ t: 'clip_ready', round: this.s.round });
    this.wait(CUE_MS);
    expect(this.s.phase).toBe('act');
    return setter;
  }
}

describe('🎮 remote control', () => {
  it('a round: build → countdown → he does it → votes → reveal; points both ways', () => {
    const g = new Game(['Ana', 'Ben']);
    expect(g.host({ t: 'start', game: 'remote', level: 'easy' })).toBe(true);
    expect(g.s).toMatchObject({ phase: 'build', round: 1, rounds: 6 });
    const setter = g.toAct();
    const other = setter === 'g1' ? 'g2' : 'g1';
    // Nobody can fail him before he has moved; ✓ counts at once.
    expect(g.guest(setter, { t: 'vote', v: 'no' })).toBe(false);
    g.wait(5_000);
    expect(g.guest(other, { t: 'vote', v: 'yes' })).toBe(true);
    expect(g.s.phase).toBe('act');
    g.wait(NOPE_AFTER_MS + VOTE_GRACE_MS - 5_000);
    // Only the yes: the other never voted. The clock stopped at the first vote.
    expect(g.s.phase).toBe('reveal');
    expect(g.s.host.score).toBe(remotePoints(5_000, []));
    g.wait(REVEAL_MS);
    // The other guest is the boss now.
    expect(g.s).toMatchObject({ phase: 'build', round: 2 });
    expect(g.s.remote!.setter).toBe(other);
    g.toAct();
    g.wait(NOPE_AFTER_MS);
    g.guest('g1', { t: 'vote', v: 'no' });
    g.guest('g2', { t: 'vote', v: 'no' });
    expect(g.s.phase).toBe('reveal');
    expect(g.s.log[1]).toMatchObject({ verdict: 'no', host_points: 0, setter: other, setter_points: 100 });
    expect(g.s.players.find((p) => p.id === other)!.score).toBe(100);
  });

  it('a sleeping phone is not waited for: 8 s after the first vote (once Nope is open) it is decided', () => {
    const g = new Game(['Ana', 'Ben', 'Cat']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    g.toAct();
    g.wait(NOPE_AFTER_MS);
    g.guest('g1', { t: 'vote', v: 'yes' });
    g.wait(VOTE_GRACE_MS - 1);
    expect(g.s.phase).toBe('act');
    g.wait(1);
    expect(g.s.phase).toBe('reveal');
    expect(g.s.log[0].votes).toEqual([{ by: 'g1', v: 'yes' }]);
    // A phone that locks doesn't count at all.
    g.wait(REVEAL_MS);
    g.toAct();
    g.offline('g3');
    g.guest('g1', { t: 'vote', v: 'yes' });
    g.guest('g2', { t: 'vote', v: 'yes' });
    expect(g.s.phase).toBe('reveal');
  });

  it('an early ✓ doesn’t close the round before the others could say Nope', () => {
    const g = new Game(['Ana', 'Ben', 'Cat']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    g.toAct();
    g.wait(300);
    g.guest('g1', { t: 'vote', v: 'yes' });
    // ✗ opens at 8 s; the others have the full grace after that.
    expect(g.s.deadline).toBe(g.s.remote!.started_at! + NOPE_AFTER_MS + VOTE_GRACE_MS);
    g.wait(NOPE_AFTER_MS + VOTE_GRACE_MS - 1_000);
    expect(g.s.phase).toBe('act');
    expect(g.guest('g2', { t: 'vote', v: 'no' })).toBe(true);
    expect(g.guest('g3', { t: 'vote', v: 'no' })).toBe(true);
    expect(g.s.log[0]).toMatchObject({ verdict: 'no', host_points: 0 });
    // Done! opens ✗ at once: 8 s from the vote again.
    g.wait(REVEAL_MS);
    g.toAct();
    g.host({ t: 'done' });
    g.guest('g1', { t: 'vote', v: 'yes' });
    expect(g.s.deadline).toBe(g.now + VOTE_GRACE_MS);
  });

  it('nobody votes: the time runs out, a last chance, then no points and it waits for a tap', () => {
    const g = new Game(['Ana']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    g.toAct();
    g.wait(ACT_MS);
    expect(g.s).toMatchObject({ phase: 'act', remote: { time_up: true } });
    g.wait(60_000);
    expect(g.s).toMatchObject({ phase: 'reveal', deadline: null });
    expect(g.s.log[0]).toMatchObject({ verdict: null, host_points: 0, setter_points: 0 });
    g.wait(3_600_000);
    expect(g.s.phase).toBe('reveal');
    expect(g.guest('g1', { t: 'next' })).toBe(true);
    expect(g.s.phase).toBe('build');
  });

  it('a boss who dawdles or leaves: a random command goes out, or someone else takes over', () => {
    const g = new Game(['Ana', 'Ben']);
    g.host({ t: 'start', game: 'remote', level: 'harder' });
    g.wait(BUILD_MS);
    expect(g.s.phase).toBe('cue');
    expect(g.s.remote!.cmd!.zh).toMatch(/。$/);
    // No voice clip: it starts anyway after a while.
    g.wait(CUE_MS);
    expect(g.s.phase).toBe('cue');
    g.wait(CUE_WAIT_MS);
    expect(g.s.phase).toBe('act');
    g.host({ t: 'give_up' });
    g.wait(REVEAL_MS);
    const setter = g.s.remote!.setter!;
    g.guest(setter, { t: 'leave' });
    expect(g.s.remote!.setter).not.toBe(setter);
    expect(g.s.players).toHaveLength(1);
  });

  it('hints cost, each once; the last chance for points is never under 20', () => {
    expect(remotePoints(0, [])).toBe(150);
    expect(remotePoints(ACT_MS, [])).toBe(100);
    expect(remotePoints(ACT_MS, ['slow'])).toBe(90);
    expect(remotePoints(ACT_MS, ['slow', 'hanzi', 'pinyin', 'english'])).toBe(20);
    expect(remoteScores('close', 0, [])).toEqual({ host: 75, setter: 40 });
    const g = new Game(['Ana']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    expect(g.host({ t: 'hint', kind: 'english' })).toBe(false);
    g.toAct();
    expect(g.host({ t: 'hint', kind: 'english' })).toBe(true);
    expect(g.host({ t: 'hint', kind: 'english' })).toBe(false);
  });

  it('what each phone sees: the command only from the countdown on, his Chinese only as hints, votes never', () => {
    const g = new Game(['Ana', 'Ben', 'Cat']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    const setter = g.s.remote!.setter!;
    expect(g.guest(setter === 'g1' ? 'g2' : 'g1', { t: 'command', action: 'put', picks: ['sock', 'head'] })).toBe(false);
    g.guest(setter, { t: 'command', action: 'put', picks: ['sock', 'head'] });
    const raw = (who: string) => JSON.stringify(g.view(who));
    expect(g.view('g2').remote!.en).toBe('Put a sock on your head.');
    for (const leak of ['Put a sock', '🧦', '袜子', 'wàzi']) expect(raw('host')).not.toContain(leak);
    g.host({ t: 'clip_ready', round: 1 });
    g.wait(CUE_MS);
    g.host({ t: 'hint', kind: 'hanzi' });
    expect(g.view('host').remote).toMatchObject({ zh: '把袜子放在头上。', py: null, en: null });
    for (const who of ['g1', 'g2', 'g3']) expect(raw(who)).not.toMatch(/\p{Script=Han}/u);
    g.guest('g1', { t: 'vote', v: 'close' });
    g.wait(NOPE_AFTER_MS - 1000);
    g.guest('g1', { t: 'vote', v: 'yes' });
    expect(g.view('g2').remote).toMatchObject({ voted: ['g1'], my_vote: null });
    expect(g.view('g1').remote!.my_vote).toBe('yes');
    expect(raw('g2')).not.toContain('"yes"');
    expect(raw('host')).not.toContain('"yes"');
    g.host({ t: 'give_up' });
    expect(g.view('host').reveal).toMatchObject({ zh: '把袜子放在头上。', py: 'Bǎ wàzi fàng zài tóu shàng.' });
    expect(raw('g2')).not.toMatch(/\p{Script=Han}/u);
  });

  it('his phone may ask for the voice from the countdown on, never before', () => {
    const g = new Game(['Ana']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    expect(speechFor(g.s, 1)).toBeNull();
    g.guest('g1', { t: 'command', action: 'put', picks: ['sock', 'head'] });
    expect(speechFor(g.s, 1)).toBe('把袜子放在头上。');
    expect(speechFor(g.s, 2)).toBeNull();
  });
});

describe('🎬 bad subtitles', () => {
  const start = (names = ['Ana', 'Ben']) => {
    const g = new Game(names);
    g.host({ t: 'start', game: 'subs', level: 'easy' });
    return g;
  };
  const secretOf = (g: Game) => findSecret(g.s.subs!.secret)!;

  it('a round: he talks, the first right guess wins, he scores too', () => {
    const g = start();
    expect(g.s).toMatchObject({ phase: 'ready', round: 1, rounds: 5, deadline: null });
    expect(g.guest('g1', { t: 'guess', text: secretOf(g).en })).toBe(false); // not yet
    g.host({ t: 'talk' });
    g.wait(15_000);
    g.host({ t: 'line', id: 1, text: '这个动物', final: false });
    g.host({ t: 'line', id: 1, text: '这个动物很大', final: true });
    expect(g.host({ t: 'line', id: 1, text: '改了', final: false })).toBe(false); // final stays
    g.guest('g1', { t: 'guess', text: 'xyzzy' });
    expect(g.view('g2').subs!.guesses).toMatchObject([{ by: 'g1', text: 'xyzzy', right: false }]);
    const secret = secretOf(g);
    g.guest('g2', { t: 'guess', text: secret.en.toUpperCase() });
    expect(g.s.phase).toBe('reveal');
    expect(g.s.log[0]).toMatchObject({ winner: 'g2', winner_points: subsScores(15_000, 0, false).guesser, host_points: subsScores(15_000, 0, false).host, en: secret.en, said: [{ zh: '这个动物很大', en: '这个动物很大' }], better_state: 'wanted' });
    expect(g.guest('g1', { t: 'guess', text: secret.en })).toBe(false);
  });

  it('🚨 costs him once a line, only when it is final', () => {
    const g = start();
    g.host({ t: 'talk' });
    const zh = secretOf(g).zh;
    g.host({ t: 'line', id: 1, text: zh, final: false });
    expect(g.s.subs!.cheats).toBe(0);
    expect(g.view('g1').subs!.lines[0]).toEqual({ id: 1, en: '🚨 CHEATING', cheat: true, final: false });
    g.host({ t: 'line', id: 1, text: `是${zh}${zh}`, final: true });
    expect(g.s.subs!.cheats).toBe(1);
    expect(subsScores(0, 1, false).host).toBe(105);
    expect(subsScores(TALK_MS, 9, false).host).toBe(10);
  });

  it('👶 pictures: a wrong one waits, the right one wins (for a little less)', () => {
    const g = start();
    g.guest('g1', { t: 'kids', on: true });
    expect(g.view('g1').subs!.choices).toBeNull(); // not before he talks
    g.host({ t: 'talk' });
    const choices = g.view('g1').subs!.choices!;
    expect(g.view('g2').subs!.choices).toBeNull();
    const right = choices.findIndex((c) => c.en === secretOf(g).en);
    const wrong = right === 0 ? 1 : 0;
    expect(g.guest('g2', { t: 'pick', i: right })).toBe(false);
    expect(g.guest('g1', { t: 'pick', i: wrong })).toBe(true);
    expect(g.guest('g1', { t: 'pick', i: right })).toBe(false); // locked
    g.wait(WRONG_PICK_MS);
    expect(g.guest('g1', { t: 'pick', i: wrong })).toBe(false); // tried
    expect(g.guest('g1', { t: 'pick', i: right })).toBe(true);
    expect(g.s.log[0].winner_points).toBe(subsScores(WRONG_PICK_MS, 0, true).guesser);
  });

  it('the secret never reaches a guest before the reveal, his words never at all', () => {
    const g = start();
    const secret = secretOf(g);
    const raw = (who: string) => JSON.stringify(g.view(who));
    expect(g.view('host').subs!.secret).toMatchObject({ zh: secret.zh, en: secret.en });
    const quiet = () => {
      for (const who of ['g1', 'g2']) {
        expect(raw(who)).not.toContain(secret.zh);
        expect(raw(who)).not.toContain(`"${secret.id}"`);
        expect(g.view(who).subs!.secret).toBeNull();
        expect(raw(who).toLowerCase()).not.toContain(secret.en.toLowerCase());
      }
    };
    quiet();
    g.host({ t: 'talk' });
    g.guest('g1', { t: 'guess', text: 'nope' });
    quiet();
    g.wait(TALK_MS);
    expect(g.s.phase).toBe('reveal');
    expect(g.s.log[0]).toMatchObject({ winner: null, host_points: 0 });
    expect(g.view('g1').reveal).toMatchObject({ en: secret.en, zh: null, py: null, said: [] });
  });

  it('🔄 another secret twice; what he said is kept for the better way, for him only', () => {
    const g = start();
    const first = g.s.subs!.secret;
    expect(g.host({ t: 'swap' })).toBe(true);
    expect(g.s.subs!.secret).not.toBe(first);
    expect(g.host({ t: 'swap' })).toBe(true);
    expect(g.host({ t: 'swap' })).toBe(false);
    g.host({ t: 'talk' });
    g.host({ t: 'line', id: 1, text: '它很大', final: true });
    g.host({ t: 'give_up' });
    expect(saidIn(g.s, 1)!.lines).toEqual(['它很大']);
    g.s = setBetter(g.s, 1, { english: 'It is big.', better_zh: '它很大。', better_py: 'Tā hěn dà.', tip: 'Fine.' });
    expect(g.view('host').reveal!.better!.better_zh).toBe('它很大。');
    expect(JSON.stringify(g.view('g1'))).not.toContain('better_zh');
  });

  it('his page starts again, or he types: later numbers are taken, a used one is not', () => {
    const g = start();
    g.host({ t: 'talk' });
    g.host({ t: 'line', id: 1, text: '它很大', final: true });
    g.host({ t: 'line', id: 2, text: '它有', final: false });
    expect(g.host({ t: 'line', id: 1, text: '丢了', final: true })).toBe(false);
    expect(g.host({ t: 'line', id: 3, text: '四条腿', final: true })).toBe(true);
    expect(g.view('host').subs!.lines.map((l) => [l.id, l.final])).toEqual([[1, true], [2, true], [3, true]]);
  });

  it('five rounds, then scores and awards; again without rejoining', () => {
    const g = start(['Ana', 'Ben', 'Cat']);
    for (let i = 0; i < 5; i++) {
      g.host({ t: 'talk' });
      g.wait(4_000 * (i + 1));
      g.guest('g3', { t: 'guess', text: 'aaaa' });
      g.guest(i % 2 ? 'g1' : 'g2', { t: 'guess', text: secretOf(g).en });
      expect(g.guest('g1', { t: 'next' })).toBe(false); // too soon
      g.host({ t: 'next' });
    }
    expect(g.s.phase).toBe('end');
    const v = g.view('g1');
    expect(v.awards.length).toBe(3);
    expect(new Set(v.awards.map((a) => a.who)).size).toBe(3);
    expect(v.awards.at(-1)!.who).toBe('host');
    expect(v.log).toEqual([]);
    expect(g.view('host').log).toHaveLength(5);
    expect(new Set(g.s.used).size).toBe(5);
    expect(g.host({ t: 'start', game: 'remote', level: 'harder' })).toBe(true);
    expect(g.s).toMatchObject({ phase: 'build', round: 1, host: { score: 0 } });
    expect(g.s.players.every((p) => p.score === 0)).toBe(true);
  });
});

describe('who is playing', () => {
  it('needs somebody; at most seven; a long-gone phone gives up its seat; late is fine', () => {
    const g = new Game([]);
    expect(g.host({ t: 'start', game: 'remote', level: 'easy' })).toBe(false);
    for (let i = 1; i <= MAX_GUESTS; i++) expect(g.join(`g${i}`, `P${i}`)).toBe(true);
    expect(new Set(g.s.players.map((p) => p.avatar)).size).toBe(MAX_GUESTS);
    expect(g.join('g8', 'Late')).toBe(false);
    g.offline('g3');
    expect(g.join('g8', 'Late')).toBe(false);
    g.now += SEAT_KEPT_MS;
    expect(g.join('g8', 'Late')).toBe(true);
    expect(g.s.players.map((p) => p.id)).not.toContain('g3');
  });

  it('a phone removed in the middle of a round: its vote goes, the round goes on', () => {
    const g = new Game(['Ana', 'Ben']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    g.toAct();
    g.wait(NOPE_AFTER_MS);
    g.guest('g1', { t: 'vote', v: 'no' });
    expect(g.host({ t: 'kick', id: 'g1' })).toBe(true);
    expect(g.s).toMatchObject({ phase: 'act', remote: { votes: {} } });
    g.guest('g2', { t: 'vote', v: 'yes' });
    expect(g.s.log[0]).toMatchObject({ verdict: 'yes', votes: [{ by: 'g2', v: 'yes' }] });
  });

  it('the only voter removed: his clock runs again and the round has its whole time; not after Done or another vote', () => {
    const g = new Game(['Ana', 'Ben', 'Cat', 'Dan']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    g.toAct();
    const from = g.s.remote!.started_at!;
    g.wait(1_000);
    g.guest('g1', { t: 'vote', v: 'yes' });
    g.wait(2_000);
    g.host({ t: 'kick', id: 'g1' });
    expect(g.s).toMatchObject({ phase: 'act', deadline: from + ACT_MS, remote: { stopped_at: null, votes: {} } });
    g.wait(NOPE_AFTER_MS + VOTE_GRACE_MS);
    expect(g.s.phase).toBe('act');
    // Two voted, one of them goes: the other's vote keeps the clock stopped.
    const at = g.now;
    g.guest('g2', { t: 'vote', v: 'yes' });
    g.wait(1_000);
    g.guest('g3', { t: 'vote', v: 'yes' });
    g.guest('g3', { t: 'leave' });
    expect(g.s).toMatchObject({ deadline: at + VOTE_GRACE_MS, remote: { stopped_at: at } });
    g.wait(VOTE_GRACE_MS);
    g.wait(REVEAL_MS);
    // He said Done first: that stopped it, not the vote.
    g.toAct();
    g.host({ t: 'done' });
    const done = g.now;
    g.guest('g2', { t: 'vote', v: 'yes' });
    const deadline = g.s.deadline;
    g.host({ t: 'kick', id: 'g2' });
    expect(g.s).toMatchObject({ phase: 'act', deadline, remote: { done: true, stopped_at: done } });
  });

  it('everyone gone at the start of a round: it waits, and the first one back is the boss', () => {
    const g = new Game(['Ana']);
    g.host({ t: 'start', game: 'remote', level: 'easy' });
    g.host({ t: 'random' });
    g.wait(20_000);
    g.host({ t: 'give_up' });
    g.offline('g1');
    g.host({ t: 'next' });
    expect(g.s).toMatchObject({ phase: 'build', deadline: null, remote: { setter: null } });
    expect(nextTick(g.s)).toBeNull();
    g.online('g1');
    expect(g.s.remote!.setter).toBe('g1');
    // His phone gone at the reveal: it doesn't run on without him, and doesn't spin.
    g.host({ t: 'random' });
    g.wait(20_000);
    g.host({ t: 'give_up' });
    g.hostOnline = false;
    g.wait(REVEAL_MS * 2);
    expect(g.s.phase).toBe('reveal');
    expect(nextTick(g.s)).toBeNull();
  });

  it('names are plain short text, never twice the same', () => {
    expect(cleanPartyName('  Ana\u202e\n<b>Maria</b>  ')).toBe('Ana bMaria/b');
    expect(cleanPartyName('x'.repeat(100))).toHaveLength(16);
    expect(cleanPartyName({})).toBe('');
    expect(uniquePartyName('Sam', ['sam'])).toBe('Sam 2');
    const g = new Game(['Sam', 'Sam', 'Jerome', '']);
    expect(g.s.players.map((p) => p.name)).toEqual(['Sam', 'Sam 2', 'Jerome 2', 'Player 4']);
  });

  it('games are short with one phone and with seven', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => roundsFor('remote', n))).toEqual([5, 6, 6, 8, 5, 6, 7]);
    expect(voteVerdict(['yes', 'no'])).toBe('yes');
    expect(voteVerdict(['no', 'no', 'yes'])).toBe('no');
    expect(voteVerdict(['close', 'no'])).toBe('close');
    expect(voteVerdict(['yes', 'close', 'no'])).toBe('close');
    expect(voteVerdict([])).toBeNull();
  });

  it('awards for one phone, and for nothing much', () => {
    for (const game of ['remote', 'subs'] as const) {
      const a = partyAwards(game, 'Jerome', EMPTY_HOST_STATS, [{ id: 'g1', stats: EMPTY_STATS }]);
      expect(a.length).toBe(2);
      expect(a.every((x) => x.title && x.why && x.emoji)).toBe(true);
    }
  });
});

describe('what the room accepts', () => {
  it('only known actions with exactly their fields', () => {
    expect(cleanHostAction({ t: 'start', game: 'remote', level: 'easy', extra: 1 })).toEqual({ t: 'start', game: 'remote', level: 'easy' });
    for (const bad of [null, 3, [], { t: 'start', game: 'x', level: 'easy' }, { t: 'line', id: -1, text: 'a', final: true }, { t: 'line', id: 1, text: 'a'.repeat(201), final: true }, { t: 'hint', kind: 'all' }, { t: 'vote', v: 'yes' }]) expect(cleanHostAction(bad)).toBeNull();
    expect(cleanGuestAction({ t: 'command', action: 'put', picks: ['a', 'b'] })).toEqual({ t: 'command', action: 'put', picks: ['a', 'b'] });
    for (const bad of [{ t: 'start', game: 'remote', level: 'easy' }, { t: 'line', id: 1, text: 'x', final: true }, { t: 'command', action: 'put', picks: [1] }, { t: 'command', action: 'put', picks: ['a', 'b', 'c', 'd'] }, { t: 'pick', i: 1.5 }, { t: 'vote', v: 'maybe' }, { t: 'kick', id: 'g1' }]) expect(cleanGuestAction(bad)).toBeNull();
  });
});
