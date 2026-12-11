import { describe, it, expect } from 'vitest';
import {
  cleanEsRolePlayReply,
  cleanEsRolePlayText,
  cleanEsRolePlayUnsure,
  esRolePlayTitle,
  ES_ROLEPLAY_CUSTOM_MAX,
  ES_ROLEPLAY_SCENARIOS,
  parseEsRolePlayStart,
  parseStoredEsRolePlay,
  parseStoredEsRolePlaySummary,
  validateEsRolePlaySummary,
} from './roleplay';

describe('情景对话: scenarios and the start request', () => {
  it('the Spain scenarios have unique ids, a Chinese title and everything Claude needs', () => {
    const ids = ES_ROLEPLAY_SCENARIOS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['centro_salud', 'cita_previa', 'empadronamiento', 'gestoria', 'casero_averia', 'mercadona', 'farmacia']);
    for (const s of ES_ROLEPLAY_SCENARIOS) {
      expect(s.title_zh).toMatch(/[一-鿿]/);
      expect(s.desc_zh).toMatch(/[一-鿿]/);
      for (const v of [s.situation, s.ai_role, s.learner_role, s.goal]) expect(v.length).toBeGreaterThan(5);
    }
  });

  it('a scenario + level (A2 by default); 自定义 needs her description; anything else is refused', () => {
    expect(parseEsRolePlayStart({ scenario_id: 'farmacia' })).toEqual({ ok: true, context: { kind: 'es_roleplay', scenario_id: 'farmacia', level: 'A2' } });
    expect(parseEsRolePlayStart({ scenario_id: 'farmacia', level: 'B1' })).toMatchObject({ ok: true, context: { level: 'B1' } });
    expect(parseEsRolePlayStart({ scenario_id: 'custom', custom: '  去银行  开户 ' })).toEqual({ ok: true, context: { kind: 'es_roleplay', scenario_id: 'custom', level: 'A2', custom: '去银行 开户' } });
    expect(parseEsRolePlayStart({ scenario_id: 'custom' })).toEqual({ ok: false, problem: 'custom_required' });
    expect(parseEsRolePlayStart({ scenario_id: 'custom', custom: '字'.repeat(ES_ROLEPLAY_CUSTOM_MAX + 1) })).toEqual({ ok: false, problem: 'custom_too_long' });
    expect(parseEsRolePlayStart({ scenario_id: 'nope' })).toEqual({ ok: false, problem: 'unknown_scenario' });
    expect(parseEsRolePlayStart({ scenario_id: 'farmacia', level: 'C1' })).toEqual({ ok: false, problem: 'bad_level' });
    expect(parseEsRolePlayStart(null)).toEqual({ ok: false, problem: 'unknown_scenario' });
  });

  it('the stored context reads back (a bad row → the first scenario at A2); titles are Chinese', () => {
    const ctx = { kind: 'es_roleplay', scenario_id: 'custom', level: 'B1', custom: '跟楼上的邻居说他们晚上太吵了，我每天都睡不着，希望他们十一点以后小声一点' } as const;
    expect(parseStoredEsRolePlay(JSON.stringify(ctx))).toEqual(ctx);
    expect(parseStoredEsRolePlay('{bad')).toEqual({ kind: 'es_roleplay', scenario_id: 'centro_salud', level: 'A2' });
    expect(esRolePlayTitle({ kind: 'es_roleplay', scenario_id: 'farmacia', level: 'A2' })).toBe('在药店买药');
    expect(esRolePlayTitle({ kind: 'es_roleplay', scenario_id: 'custom', level: 'A2', custom: `${'字'.repeat(28)}😀😀😀` })).toBe(`自定义：${'字'.repeat(28)}😀…`);
    expect(esRolePlayTitle(ctx)).toBe('自定义：跟楼上的邻居说他们晚上太吵了，我每天都睡不着，希望他们十一…');
  });
});

describe('情景对话: the lines', () => {
  it('her transcript: one line, trimmed', () => {
    expect(cleanEsRolePlayText('  Hola,\n quiero   una cita ')).toBe('Hola, quiero una cita');
    expect(cleanEsRolePlayText(42)).toBe('');
  });

  it('the spans the recognizer was unsure of: short, really in her text, no repeats', () => {
    const text = 'Quiero pedir un cita con el médico';
    expect(cleanEsRolePlayUnsure([' un  cita ', 'un cita', 'zapato', 42, 'x'.repeat(41)], text)).toEqual(['un cita']);
    expect(cleanEsRolePlayUnsure('un cita', text)).toEqual([]);
  });

  it('Claude’s line: stage directions and Markdown never reach the voice', () => {
    expect(cleanEsRolePlayReply('*sonríe* Buenos días. ¿En qué le puedo ayudar?')).toBe('Buenos días. ¿En qué le puedo ayudar?');
    expect(cleanEsRolePlayReply('Vale. [pausa] ¿Tiene la **tarjeta sanitaria**?')).toBe('Vale. ¿Tiene la tarjeta sanitaria?');
    expect(cleanEsRolePlayReply('Hola.\n\n\n¿Qué tal?')).toBe('Hola.\n¿Qué tal?');
    expect(cleanEsRolePlayReply('  ')).toBe('');
  });
});

describe('情景对话: the summary', () => {
  const good = {
    overall: '你说得很清楚！注意名词的阴阳性。',
    corrections: [
      { said: 'Quiero un cita', better: 'Quería pedir una cita', meaning: '我想预约', why: 'cita 是阴性名词，要用 una；quería 更礼貌。', tag: 'gender_agreement' },
      { said: '', better: '¿Me lo puede repetir, por favor?', meaning: '您能再说一遍吗？', why: '没听懂时用这句。', tag: 'other' },
    ],
  };

  it('a good summary passes as it is; every better is a valid Spanish card text', () => {
    expect(validateEsRolePlaySummary(good)).toEqual(good);
    // A summary from before error tags (or a tag that isn't ours): 'other'.
    expect(validateEsRolePlaySummary({ ...good, corrections: [{ ...good.corrections[0], tag: undefined }] }).corrections[0].tag).toBe('other');
    expect(parseStoredEsRolePlaySummary(JSON.stringify(good))).toEqual(good);
    expect(validateEsRolePlaySummary({ overall: '很好！', corrections: [] })).toEqual({ overall: '很好！', corrections: [] });
  });

  it('refuses what the card standard or the learner can’t use, with reasons for a repair', () => {
    const bad = {
      overall: 'Well done',
      corrections: [
        { said: 'yo es', better: 'yo soy / estoy', meaning: 'I am', why: 'because' },
        { said: 'Hola', better: 'hola', meaning: '你好', why: '一样' },
      ],
    };
    let message = '';
    try {
      validateEsRolePlaySummary(bad);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('overall must be');
    expect(message).toContain('corrections[0].better');
    expect(message).toContain('corrections[0].meaning');
    expect(message).toContain('corrections[0].why');
    expect(message).toContain('corrections[1]: better is the same');
    expect(parseStoredEsRolePlaySummary(JSON.stringify(bad))).toBeNull();
    expect(parseStoredEsRolePlaySummary(null)).toBeNull();
  });
});
