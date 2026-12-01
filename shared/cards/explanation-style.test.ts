import { describe, expect, it } from 'vitest';
import { describeExplanationStyleIssues, explanationStyleIssues, needsExplanationRewrite } from './explanation-style';

const kinds = (t: string) => explanationStyleIssues(t).map((i) => i.kind);

describe('explanationStyleIssues', () => {
  it('flags the performative style: a heading, exclamations, a hype opener', () => {
    const text =
      "**Fun Fact: 逻辑 (luóji)** — \"**Loanword alert!** 逻辑 (luóji) is a phonetic borrowing from English 'logic', with characters chosen purely for sound—逻 (luó) and 辑 (jí) literally mean 'patrol' and 'compile,' which have zero connection to logical reasoning. It's like writing 'philosophy' as 'fill-sauce-fee' in Chinese!\"";
    expect(kinds(text)).toEqual(['heading', 'exclamation', 'hype']);
    expect(needsExplanationRewrite(text)).toBe(true);
  });

  it('a plain explanation is not flagged — including one that says it is a loanword', () => {
    const plain = '逻 (luó) patrol + 辑 (jí) compile — chosen for their sound.\nA loanword from English "logic".\n有逻辑 = logical; 没有逻辑 = makes no sense.';
    expect(explanationStyleIssues(plain)).toEqual([]);
    expect(needsExplanationRewrite(plain)).toBe(false);
  });

  it('a standard word / sentence explanation is fine', () => {
    expect(kinds('**银** (yín) silver + **行** (háng) a firm — a bank.\n- 行 is háng here, not xíng (to walk).')).toEqual([]);
    expect(kinds('我 (wǒ) I\n很 (hěn) very\n好 (hǎo) good\n很 + adjective: the usual way to say how you are.')).toEqual([]);
    expect(kinds('Also: 您好 (formal). Usage: a greeting at any time of day.')).toEqual([]);
    expect(kinds('警惕 (jǐngtì) to be on the alert for danger.')).toEqual([]);
  });

  it('a quoted Chinese sentence keeps its own ！', () => {
    expect(kinds('太好了！ (tài hǎo le) — 太…了 marks a strong reaction.')).toEqual([]);
    expect(kinds('「加油！」 is said to cheer someone on.')).toEqual([]);
  });

  it('full-width ！ after English or a space counts', () => {
    expect(kinds('A very common word！')).toEqual(['exclamation']);
  });

  it('Chinese and markdown headings, emoji', () => {
    expect(kinds('小知识：银行的行读 háng。')).toEqual(['heading']);
    expect(kinds('## Usage\n用在正式场合。')).toEqual(['heading']);
    expect(kinds('Did you know? 熊猫 means "bear cat".')).toEqual(['heading', 'hype']);
    expect(kinds('熊 (xióng) bear + 猫 (māo) cat 🐼')).toEqual(['emoji']);
  });

  it('empty or missing text is fine', () => {
    expect(explanationStyleIssues('')).toEqual([]);
    expect(explanationStyleIssues(null)).toEqual([]);
    expect(explanationStyleIssues(undefined)).toEqual([]);
  });

  it('describes the issues for a repair prompt', () => {
    const d = describeExplanationStyleIssues(explanationStyleIssues('Fun fact: 熊猫 is a bear cat!'));
    expect(d).toContain('heading');
    expect(d).toContain('exclamation');
  });
});
