import { describe, expect, it } from 'vitest';
import {
  EMPTY_POPUPS,
  EMPTY_SPEECH,
  EMPTY_STRUGGLE,
  POPUP_MIN_GAP_MS,
  QUEUE_TTL_MS,
  addStrugglePopup,
  detectAsks,
  flushConversationSpeech,
  foldConversationSpeech,
  hearUtterance,
  isNumberWord,
  markSpeakerAsMe,
  markSpeakerAsThem,
  nextPopup,
  noteAsk,
  noteThemSpoke,
  isExplicitAsk,
  struggleSignals,
  noteMyLine,
  routeSearching,
  searchingBlocked,
  wordFoundWhy,
  englishHint,
  EMPTY_SEARCHING,
  JEV_INTERVAL_MS,
  JEV_MIN_GAP_MS,
  JEV_ROUTED_COOLDOWN_MS,
  JEV_ROUTED_PER_HOUR,
  JEV_PARTLY_WINDOW_MS,
  pickConversationSession,
  conversationAudioSegments,
  wordAudioWindow,
  pickMeSpeaker,
  popupLeftovers,
  popupSkipReason,
  popupSummaryLine,
  sessionMinutes,
  speakerRole,
  wordFacts,
  wordStatusIndex,
  type WordFacts,
} from './index';

const tok = (text: string, speaker: string | null, final = true, start = 0, end = 0) => ({ text, is_final: final, speaker, start_ms: start, end_ms: end });
const msg = (...tokens: object[]) => JSON.stringify({ tokens });

describe('foldConversationSpeech', () => {
  it('cuts at a speaker change, punctuation and <end>, keeping token times', () => {
    let s = EMPTY_SPEECH;
    const r1 = foldConversationSpeech(s, msg(tok('你好', '1', true, 100, 400), tok('，', '1', true, 400, 410), tok('我叫小明', '1', true, 500, 900), tok('你', '2', true, 1200, 1300)));
    expect(r1.utterances).toEqual([{ speaker: '1', text: '你好，我叫小明', start_ms: 100, end_ms: 900 }]);
    s = r1.state;
    const r2 = foldConversationSpeech(s, msg(tok('好。', '2', true, 1300, 1500), tok('<end>', null), tok('谢谢', '1', false)));
    expect(r2.utterances).toEqual([{ speaker: '2', text: '你好。', start_ms: 1200, end_ms: 1500 }]);
    expect(r2.state.partial).toBe('谢谢');
    expect(r2.state.partial_speaker).toBe('1');
    const r3 = foldConversationSpeech(r2.state, msg(tok('谢谢', '1', true, 2000, 2200)));
    expect(r3.utterances).toEqual([]);
    expect(flushConversationSpeech(r3.state).utterances).toEqual([{ speaker: '1', text: '谢谢', start_ms: 2000, end_ms: 2200 }]);
  });

  it('uses the fixed speaker of a call stream and ignores bad JSON', () => {
    const r = foldConversationSpeech(EMPTY_SPEECH, msg(tok('对不起。', null)), 'them');
    expect(r.utterances[0].speaker).toBe('them');
    expect(foldConversationSpeech(EMPTY_SPEECH, 'nope').utterances).toEqual([]);
  });

  it('cuts a very long utterance at its last comma', () => {
    const long = '我'.repeat(50) + '，' + '你'.repeat(40);
    const r = foldConversationSpeech(EMPTY_SPEECH, msg(tok(long, '1')));
    expect(r.utterances).toHaveLength(1);
    expect(r.utterances[0].text).toBe('我'.repeat(50) + '，');
    expect(r.state.pending).toBe('你'.repeat(40));
  });
});

describe('speakers', () => {
  it('picks the speaker who said the most in the "say a sentence" step', () => {
    expect(pickMeSpeaker([{ speaker: '2', text: '嗯', start_ms: 0, end_ms: 0 }, { speaker: '1', text: '我今天想练习中文', start_ms: 0, end_ms: 0 }])).toBe('1');
    expect(pickMeSpeaker([])).toBeNull();
  });
  it('maps roles and swaps', () => {
    expect(speakerRole('1', { me: '1' })).toBe('me');
    expect(speakerRole('2', { me: '1' })).toBe('them');
    expect(speakerRole('2', { me: null })).toBe('unknown');
    expect(markSpeakerAsMe({ me: '1' }, '2')).toEqual({ me: '2' });
    expect(markSpeakerAsThem({ me: '1' }, '1', ['1', '2'])).toEqual({ me: '2' });
    expect(markSpeakerAsThem({ me: '1' }, '1', ['1', '2', '3'])).toEqual({ me: null });
    expect(markSpeakerAsThem({ me: '1' }, '2', ['1', '2'])).toEqual({ me: '1' });
  });
});

const FACTS: Record<string, WordFacts> = {
  报销: { status: 'none', rank: 9000, in_dictionary: true, hsk: null },
  发票: { status: 'in_decks', rank: 7000, in_dictionary: true, hsk: 5 },
  银行: { status: 'known', rank: 2000, in_dictionary: true, hsk: 3 },
  今天: { status: 'none', rank: 80, in_dictionary: true, hsk: 1 },
  小明: { status: 'none', rank: null, in_dictionary: false, hsk: null },
  出差: { status: 'none', rank: 5000, in_dictionary: true, hsk: null },
  咖啡: { status: 'none', rank: 2548, in_dictionary: true, hsk: 1 },
};
const facts = (w: string): WordFacts => FACTS[w] ?? { status: 'none', rank: 50, in_dictionary: true, hsk: null };

describe('popupSkipReason', () => {
  it('applies the rules in order', () => {
    expect(popupSkipReason('abc', facts('abc'), 'them', EMPTY_POPUPS)).toBe('not_chinese');
    expect(popupSkipReason('的', facts('的'), 'them', EMPTY_POPUPS)).toBe('function_word');
    expect(popupSkipReason('两次', facts('两次'), 'them', EMPTY_POPUPS)).toBe('number');
    expect(popupSkipReason('小明', facts('小明'), 'them', EMPTY_POPUPS)).toBe('not_in_dictionary');
    expect(popupSkipReason('今天', facts('今天'), 'them', EMPTY_POPUPS)).toBe('common');
    expect(popupSkipReason('咖啡', facts('咖啡'), 'them', EMPTY_POPUPS)).toBe('common');
    expect(popupSkipReason('你好', facts('你好'), 'them', EMPTY_POPUPS)).toBe('function_word');
    expect(popupSkipReason('银行', facts('银行'), 'them', EMPTY_POPUPS)).toBe('known');
    expect(popupSkipReason('报销', facts('报销'), 'me', EMPTY_POPUPS)).toBe('mine');
    expect(popupSkipReason('报销', facts('报销'), 'them', { ...EMPTY_POPUPS, popped: ['报销'] })).toBe('popped');
    expect(popupSkipReason('报销', facts('报销'), 'them', EMPTY_POPUPS)).toBeNull();
    expect(popupSkipReason('报销', facts('报销'), 'unknown', EMPTY_POPUPS)).toBeNull();
  });
  it('knows numbers', () => {
    expect(isNumberWord('十二')).toBe(true);
    expect(isNumberWord('第一')).toBe(true);
    expect(isNumberWord('几个')).toBe(true);
    expect(isNumberWord('三本')).toBe(true);
    expect(isNumberWord('三明治')).toBe(false);
  });
});

describe('the pop-up queue', () => {
  it('pops one word, then waits the gap; drops stale words; repeats jump ahead', () => {
    let s = hearUtterance(EMPTY_POPUPS, { text: '这个要报销，发票呢？', role: 'them', at: 1000 }, ['这个', '要', '报销', '，', '发票', '呢', '？'], facts);
    expect(s.queue.map((c) => c.hanzi)).toEqual(['报销', '发票']);
    let r = nextPopup(s, 1000);
    expect(r.popup?.hanzi).toBe('报销');
    expect(r.popup?.sentence).toBe('这个要报销，发票呢？');
    s = r.state;
    r = nextPopup(s, 1000 + POPUP_MIN_GAP_MS - 1);
    expect(r.popup).toBeNull();
    // 出差 heard twice → ahead of 发票.
    s = hearUtterance(r.state, { text: '我要出差', role: 'them', at: 3000 }, ['我', '要', '出差'], facts);
    s = hearUtterance(s, { text: '出差三天', role: 'them', at: 4000 }, ['出差', '三天'], facts);
    expect(s.queue.map((c) => [c.hanzi, c.repeats])).toEqual([['出差', 2], ['发票', 1]]);
    r = nextPopup(s, 1000 + POPUP_MIN_GAP_MS);
    expect(r.popup?.hanzi).toBe('出差');
    // 发票 is stale by now.
    r = nextPopup(r.state, 1000 + QUEUE_TTL_MS + 1 + POPUP_MIN_GAP_MS * 2);
    expect(r.popup).toBeNull();
    expect(r.state.popped).toEqual(['报销', '出差']);
    // …but it goes on the list afterwards.
    expect(popupLeftovers(r.state).map((c) => c.hanzi)).toEqual(['发票']);
  });

  it('never pops what he said himself, and a struggle pop-up shows at once', () => {
    let s = hearUtterance(EMPTY_POPUPS, { text: '报销', role: 'them', at: 0 }, ['报销'], facts);
    s = hearUtterance(s, { text: '报销是什么意思', role: 'me', at: 100 }, ['报销', '是', '什么', '意思'], facts);
    expect(s.queue).toEqual([]);
    expect(s.mine).toContain('报销');
    s = { ...s, last_shown_at: 50 };
    s = addStrugglePopup(s, { hanzi: '发票', sentence: '发票', reason: 'asked', status: 'none', role: 'me', heard_at: 200, pinyin: 'fāpiào', english: 'receipt' });
    const r = nextPopup(s, 300);
    expect(r.popup?.hanzi).toBe('发票');
    expect(r.popup?.priority).toBe(true);
  });
});

describe('wordStatusIndex / wordFacts', () => {
  it('known = a mature card; in_decks otherwise', () => {
    const idx = wordStatusIndex(
      [{ id: 'n1', hanzi: '银行。' }, { id: 'n2', hanzi: '发票' }],
      [{ note_id: 'n1', queue: 2, stability: 40 }, { note_id: 'n2', queue: 2, stability: 3 }],
    );
    expect(idx.get('银行')).toBe('known');
    expect(idx.get('发票')).toBe('in_decks');
    expect(wordFacts('银行', idx, new Map([['银行', 300]]), () => false)).toEqual({ status: 'known', rank: 300, in_dictionary: true, hsk: null });
    expect(wordFacts('报销', idx, new Map(), (w) => w === '报销')).toEqual({ status: 'none', rank: null, in_dictionary: true, hsk: null });
    expect(wordFacts('咖啡', idx, new Map(), () => false, () => 1)).toEqual({ status: 'none', rank: null, in_dictionary: true, hsk: 1 });
  });
  it('summarises', () => {
    expect(popupSummaryLine([])).toBe('No new words this time');
    expect(popupSummaryLine([{ reason: 'unknown' }, { reason: 'asked' }])).toBe('2 new words · 1 you asked about');
  });
});

describe('detectAsks', () => {
  it('finds the asks and what they are about', () => {
    expect(detectAsks('报销是什么意思？')).toEqual([{ kind: 'what_means', target: '报销' }]);
    expect(detectAsks('什么意思？')).toEqual([{ kind: 'what_means', target: null }]);
    expect(detectAsks('这是什么意思')).toEqual([{ kind: 'what_means', target: null }]);
    expect(detectAsks('发票是什么？')).toEqual([{ kind: 'what_means', target: '发票' }]);
    expect(detectAsks('这是什么？')).toEqual([]);
    expect(detectAsks('receipt 中文怎么说')).toEqual([{ kind: 'how_say', target: 'receipt' }]);
    expect(detectAsks('How do you say receipt in Chinese?')).toEqual([{ kind: 'how_say', target: 'receipt' }]);
    expect(detectAsks('what does 报销 mean')).toEqual([{ kind: 'what_means', target: '报销' }]);
    expect(detectAsks('不好意思，再说一遍')).toEqual([{ kind: 'repeat', target: null }]);
    expect(detectAsks('我听不懂')).toEqual([{ kind: 'not_understood', target: null }]);
    expect(detectAsks('我需要一个 receipt')).toEqual([{ kind: 'english_word', target: 'receipt' }]);
    expect(detectAsks('OK 好的')).toEqual([]);
    expect(detectAsks('I think so')).toEqual([]);
  });

  it('more ways to ask for a word: 怎么讲, 中文叫什么, "what\'s X in Chinese", Jerome\'s quotes', () => {
    expect(detectAsks('我不知道怎么说"rocket"。')).toEqual([{ kind: 'how_say', target: 'rocket' }]);
    expect(detectAsks('rocket 怎么讲？')).toEqual([{ kind: 'how_say', target: 'rocket' }]);
    expect(detectAsks('rocket 中文叫什么？')).toEqual([{ kind: 'how_say', target: 'rocket' }]);
    expect(detectAsks('rocket中文是什么')).toEqual([{ kind: 'how_say', target: 'rocket' }]);
    expect(detectAsks("What's rocket in Chinese?")).toEqual([{ kind: 'how_say', target: 'rocket' }]);
    expect(detectAsks('what is boarding pass in mandarin')).toEqual([{ kind: 'how_say', target: 'boarding pass' }]);
    expect(detectAsks("what's up")).toEqual([]);
  });
});

describe('isExplicitAsk — a direct question fires at once', () => {
  const heard = [{ role: 'them' as const, text: '这个可以报销。', at: 10_000 }];
  it('how_say with English; what_means about a word just heard', () => {
    expect(isExplicitAsk({ kind: 'how_say', target: 'rocket' }, [], 0)).toBe(true);
    expect(isExplicitAsk({ kind: 'how_say', target: '护照' }, [], 0)).toBe(false);
    expect(isExplicitAsk({ kind: 'how_say', target: null }, [], 0)).toBe(false);
    expect(isExplicitAsk({ kind: 'what_means', target: '报销' }, heard, 20_000)).toBe(true);
    expect(isExplicitAsk({ kind: 'what_means', target: '报销' }, heard, 60_000)).toBe(false); // heard too long ago
    expect(isExplicitAsk({ kind: 'what_means', target: '报销' }, [{ ...heard[0], role: 'me' }], 20_000)).toBe(false);
    expect(isExplicitAsk({ kind: 'english_word', target: 'receipt' }, [], 0)).toBe(false);
  });

  it("Jerome's test, alone: 没有别的人。 现在。 我不知道怎么说\"rocket\"。 → fires at once", () => {
    let st = EMPTY_STRUGGLE;
    const lines: Array<{ role: 'me'; text: string; at: number }> = [];
    let fire = null;
    for (const [i, text] of ['没有别的人。', '现在。', '我不知道怎么说"rocket"。'].entries()) {
      const at = i * 4_000;
      for (const ask of detectAsks(text)) {
        const r = noteAsk(st, ask, at, isExplicitAsk(ask, lines, at));
        st = r.state;
        fire = r.fire ?? fire;
      }
      lines.push({ role: 'me', text, at });
    }
    expect(fire).toEqual({ kind: 'how_say', target: 'rocket', asks: 1, explicit: true });
    // The same word again within REFIRE_MS: not again.
    expect(noteAsk(st, { kind: 'how_say', target: 'rocket' }, 20_000, true).fire).toBeNull();
    // Another word right after: no 10 s cooldown for a direct question.
    expect(noteAsk(st, { kind: 'how_say', target: 'moon' }, 9_000, true).fire).toMatchObject({ target: 'moon', explicit: true });
  });
});

describe('searching — when to ask Jev, what its answer does', () => {
  it('struggle signals', () => {
    expect(struggleSignals('我想，呃，去那个')).toEqual(['filler', 'unfinished']);
    expect(struggleSignals('我我我想去公园。')).toEqual(['restart']);
    expect(struggleSignals('the… the… 那本书。')).toEqual(['restart']);
    expect(struggleSignals('我想去 the the 商店。')).toEqual(['restart']);
    expect(struggleSignals('我想坐 rocket 去月球')).toEqual(['english']);
    expect(struggleSignals('我想要一个')).toEqual(['unfinished']);
    expect(struggleSignals('我想看看。')).toEqual([]);
    expect(struggleSignals('谢谢你。')).toEqual([]);
    expect(struggleSignals('没有别的人。')).toEqual([]);
  });

  it('every JEV_INTERVAL_MS of new speech, at once after a signal, never closer than the gap', () => {
    let st = EMPTY_SEARCHING;
    let r = noteMyLine(st, '我今天去了公园。', 0);
    expect(r.check).toBeNull();
    r = noteMyLine(r.state, '天气很好。', 5_000);
    expect(r.check).toBeNull();
    r = noteMyLine(r.state, '我们吃了饭。', JEV_INTERVAL_MS);
    expect(r.check).toBe('interval');
    st = r.state;
    expect(st.pending_since).toBeNull();
    r = noteMyLine(st, '我想，呃，去', JEV_INTERVAL_MS + 2_000);
    expect(r.check).toBeNull(); // within JEV_MIN_GAP_MS
    r = noteMyLine(r.state, '我想坐 rocket', JEV_INTERVAL_MS + JEV_MIN_GAP_MS);
    expect(r.check).toBe('signal');
    // An explicit ask is answered on its own: no Jev, the pending lines are dropped.
    r = noteMyLine(r.state, 'how do you say moon', JEV_INTERVAL_MS + 20_000, true);
    expect(r.check).toBeNull();
    expect(r.state.pending_lines).toBe(0);
  });

  it('only a strong yes proceeds; partly waits for a second signal; cooldown and cap', () => {
    let r = routeSearching(EMPTY_SEARCHING, { choice: 'yes', p_yes: 0.9 }, 1_000);
    expect(r.proceed).toBe(true);
    // Cooling down: no Jev check for JEV_ROUTED_COOLDOWN_MS after a routed search.
    expect(noteMyLine(r.state, '我想坐 rocket', 1_000 + JEV_ROUTED_COOLDOWN_MS - 1).check).toBeNull();
    expect(noteMyLine(r.state, '我想坐 rocket', 1_000 + JEV_ROUTED_COOLDOWN_MS).check).toBe('signal');

    r = routeSearching(EMPTY_SEARCHING, { choice: 'partly', p_yes: 0.3 }, 0);
    expect(r.proceed).toBe(false);
    expect(r.state.partly_at).toBe(0);
    // Armed: the next line of his is checked without waiting for the interval.
    expect(noteMyLine(r.state, '我们吃了饭。', JEV_MIN_GAP_MS).check).toBe('armed');
    expect(routeSearching(r.state, { choice: 'yes', p_yes: 0.5 }, 10_000).proceed).toBe(true);
    expect(routeSearching(r.state, { choice: 'partly', p_yes: 0.4 }, JEV_PARTLY_WINDOW_MS + 1).proceed).toBe(false);
    expect(routeSearching(r.state, { choice: 'no', p_yes: 0.1 }, 5_000).state.partly_at).toBeNull();
    expect(routeSearching(r.state, null, 5_000)).toEqual({ state: r.state, proceed: false });

    let st = EMPTY_SEARCHING;
    for (let i = 0; i < JEV_ROUTED_PER_HOUR; i++) st = routeSearching(st, { choice: 'yes', p_yes: 1 }, i * 60_000).state;
    expect(searchingBlocked(st, JEV_ROUTED_PER_HOUR * 60_000)).toBe('cap');
    expect(searchingBlocked(st, 3_700_000)).toBeNull();
  });

  it('the pop-up says what it answers', () => {
    expect(wordFoundWhy('how_say', 'rocket', { hanzi: '火箭', pinyin: 'huǒjiàn', english: 'rocket' })).toBe('rocket → 火箭 huǒjiàn');
    expect(wordFoundWhy('what_means', '报销', { hanzi: '报销', pinyin: 'bàoxiāo', english: 'to claim expenses' })).toBe('报销 bàoxiāo — to claim expenses');
    expect(wordFoundWhy('searching', null, { hanzi: '火箭', pinyin: 'huǒjiàn', english: 'rocket' })).toBe('Looking for this word?');
    expect(englishHint('我想坐 rocket 去')).toBe('rocket');
    expect(englishHint('OK 好的')).toBeNull();
  });
});

describe('noteAsk — let him ask a couple of times', () => {
  it('fires on the second ask about the same word, once', () => {
    let st = EMPTY_STRUGGLE;
    let r = noteAsk(st, { kind: 'what_means', target: '报销' }, 0);
    expect(r.fire).toBeNull();
    r = noteAsk(r.state, { kind: 'what_means', target: '报销' }, 20_000);
    expect(r.fire).toEqual({ kind: 'what_means', target: '报销', asks: 2, explicit: false });
    r = noteAsk(r.state, { kind: 'what_means', target: '报销' }, 40_000);
    expect(r.fire).toBeNull();
    st = r.state;
    expect(st.fired.map((f) => f.key)).toEqual(['mean:报销']);
  });

  it('a bare ask fires only after the other person explained, about the earlier word', () => {
    let r = noteAsk(EMPTY_STRUGGLE, { kind: 'what_means', target: '发票' }, 0);
    r = noteAsk(r.state, { kind: 'what_means', target: null }, 2_000);
    expect(r.fire).toBeNull();
    const st = noteThemSpoke(r.state, 5_000);
    r = noteAsk(st, { kind: 'not_understood', target: null }, 9_000);
    expect(r.fire).toEqual({ kind: 'what_means', target: '发票', asks: 3, explicit: false });
  });

  it('an English word twice → fires; asks outside the window don’t count', () => {
    let r = noteAsk(EMPTY_STRUGGLE, { kind: 'english_word', target: 'receipt' }, 0);
    r = noteAsk(r.state, { kind: 'how_say', target: 'receipt' }, 30_000);
    expect(r.fire?.target).toBe('receipt');
    r = noteAsk(EMPTY_STRUGGLE, { kind: 'what_means', target: '报销' }, 0);
    r = noteAsk(r.state, { kind: 'what_means', target: '报销' }, 200_000);
    expect(r.fire).toBeNull();
  });
});

describe('sessions', () => {
  it('validates a posted session', () => {
    expect(pickConversationSession(null)).toBe('A JSON body is required');
    expect(pickConversationSession({ id: 'x' })).toBe('id must be a client id');
    const s = pickConversationSession({
      id: 'sess_123456',
      kind: 'table',
      started_at: '2026-12-02T10:00:00.000Z',
      ended_at: '2026-12-02T10:12:30.000Z',
      words: [
        { id: 'word_123456', hanzi: '报销', pinyin: 'bàoxiāo', english: 'to claim expenses', sentence: '这个可以报销。', speaker_role: 'them', reason: 'unknown', at: '2026-12-02T10:03:00Z' },
        { id: 'bad', hanzi: '发票' },
      ],
    });
    expect(typeof s).toBe('object');
    if (typeof s === 'string') return;
    expect(s.minutes).toBe(13);
    expect(s.words).toHaveLength(1);
    expect(s.transcript).toBeNull();
    expect(pickConversationSession({ id: 'sess_123456', kind: 'call', started_at: '2026-12-02T10:00:00Z' })).toBe('call_id is required for a call');
    expect(sessionMinutes('2026-12-02T10:00:00Z', null)).toBe(0);
  });
});

describe('kept audio', () => {
  const lines = [
    { role: 'me' as const, text: '我们去吃饭吧。', at: '2026-12-03T10:00:30Z', start_ms: 1000, end_ms: 2600 },
    { role: 'them' as const, text: '好，这个可以报销。', at: '2026-12-03T10:01:00Z', start_ms: 31_000, end_ms: 33_200 },
    { role: 'unknown' as const, text: '报销要发票。', at: '2026-12-03T10:01:20Z', start_ms: 40_000, end_ms: 41_500 },
    { role: 'them' as const, text: '没有时间。', at: '2026-12-03T10:03:00Z' },
  ];
  it('keeps line times through validation (only sane ones)', () => {
    const s = pickConversationSession({
      id: 'sess_123456',
      kind: 'table',
      started_at: '2026-12-02T10:00:00Z',
      transcript: [
        { role: 'me', text: '你好', at: '2026-12-02T10:00:01Z', start_ms: 100.4, end_ms: 900 },
        { role: 'them', text: '你好', at: '2026-12-02T10:00:02Z', start_ms: 900, end_ms: 900 },
      ],
    });
    if (typeof s === 'string') throw new Error(s);
    expect(s.transcript).toEqual([
      { role: 'me', text: '你好', at: '2026-12-02T10:00:01.000Z', start_ms: 100, end_ms: 900 },
      { role: 'them', text: '你好', at: '2026-12-02T10:00:02.000Z' },
    ]);
  });
  it('turns timed lines into Real voices segments', () => {
    expect(conversationAudioSegments(lines).map((s) => [s.i, s.speaker, s.start_ms])).toEqual([
      [0, 'me', 1000],
      [1, 'them', 31_000],
      [2, 'them', 40_000],
    ]);
  });
  it('finds where a word was said: its own sentence by them first, else a line with it', () => {
    expect(wordAudioWindow({ hanzi: '报销', sentence: '好，这个可以报销。' }, lines)).toEqual({ start_ms: 31_000, end_ms: 33_200 });
    expect(wordAudioWindow({ hanzi: '发票', sentence: '' }, lines)).toEqual({ start_ms: 40_000, end_ms: 41_500 });
    expect(wordAudioWindow({ hanzi: '时间', sentence: '没有时间。' }, lines)).toBeNull();
  });
});
