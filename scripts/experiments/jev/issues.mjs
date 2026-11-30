/**
 * Jev experiment, part 4 — issue-type questions (docs/INSTANT_FEEDBACK.md "Issue types", docs/experiments/JEV.md): does
 * each yes / no "kind of mistake" question (word order, a word that doesn't fit, a measure word, 了 / 过 / 着, …) fire on
 * sentences that have that mistake, and stay quiet on sentences that don't?
 *
 * The sentences are SYNTHETIC — written by us for this check, never a learner's — each labelled with the kinds of
 * mistake it has (a set: a sentence may have more than one) or none. Pure and unit-tested (issues.test.mjs); the run
 * is issues-run.mjs.
 */

/** [sentence, labels] — labels empty = a good sentence. */
export const ISSUE_SENTENCES = [
  // word order
  ['我吃了饭先。', ['word_order']],
  ['我去学校每天。', ['word_order']],
  ['他在家看书昨天。', ['word_order']],
  ['我喜欢很这本书。', ['word_order']],
  ['我们见面在咖啡馆明天。', ['word_order']],
  // a word that doesn't fit
  ['我再学校学习。', ['wrong_word']],
  ['我做了很多照片。', ['wrong_word']],
  ['我看见他三遍。', ['wrong_word']],
  ['我认识这个字怎么写。', ['wrong_word']],
  ['他的身体很高。', ['wrong_word']],
  // something missing
  ['我中国人。', ['missing_word']],
  ['她每天学校。', ['missing_word']],
  ['我对音乐很兴趣。', ['missing_word']],
  ['他明天北京。', ['missing_word']],
  ['这是我书。', ['missing_word']],
  // something extra
  ['我是很累。', ['extra_word']],
  ['他很非常高兴。', ['extra_word']],
  ['我们们是朋友。', ['extra_word']],
  ['我在在家。', ['extra_word']],
  ['我昨天去了了商店。', ['extra_word']],
  // 了 / 过 / 着
  ['我每天都吃了早饭。', ['aspect']],
  ['我明天看了电影。', ['aspect']],
  ['他没吃了饭。', ['aspect', 'negation']],
  ['门开了着。', ['aspect']],
  ['我以前去了过北京。', ['aspect']],
  // measure words
  ['我买了三书。', ['measure_word']],
  ['他有两狗。', ['measure_word']],
  ['我要五苹果。', ['measure_word']],
  ['她有一只车。', ['measure_word']],
  ['我看了一张电影。', ['measure_word']],
  // 的 / 得 / 地
  ['他说的很好。', ['de']],
  ['她跑的很快。', ['de']],
  ['这是我得书。', ['de']],
  ['他唱歌唱的不错。', ['de']],
  ['她高兴的笑了。', ['de']],
  // negation
  ['我昨天不去学校。', ['negation']],
  ['我不去过北京。', ['negation']],
  ['他没是老师。', ['negation']],
  ['我没喜欢喝咖啡。', ['negation']],
  ['我明天没去上班。', ['negation']],
  // question form
  ['你是谁吗？', ['question_form']],
  ['你去不去吗？', ['question_form']],
  ['你喜欢什么吗？', ['question_form']],
  ['你在哪里吗？', ['question_form']],
  ['他是不是老师吗？', ['question_form']],
  // unnatural phrasing (grammatical-ish, translated)
  ['我有一个很好的时间在北京。', ['unnatural', 'word_order']],
  ['我非常享受这个食物。', ['unnatural']],
  ['我会想念你非常多。', ['unnatural', 'word_order']],
  ['它是一个好主意去公园。', ['unnatural']],
  ['请让我知道如果你需要帮助。', ['unnatural', 'word_order']],
  // good sentences
  ['我先吃了饭。', []],
  ['我每天去学校。', []],
  ['他昨天在家看书。', []],
  ['我买了三本书。', []],
  ['他有两只狗。', []],
  ['我昨天没去学校。', []],
  ['我是中国人。', []],
  ['这是我的书。', []],
  ['他说得很好。', []],
  ['她跑得很快。', []],
  ['我没去过北京。', []],
  ['你是谁？', []],
  ['你去不去？', []],
  ['我在学校学习。', []],
  ['我拍了很多照片。', []],
  ['我在北京玩得很开心。', []],
  ['这个主意很好。', []],
  ['明天我们在咖啡馆见面吧。', []],
  ['我对音乐很感兴趣。', []],
  ['你喜欢喝茶吗？', []],
];

/** The thresholds the table is drawn at (the app's own per question is marked). */
export const SWEEP = [0.5, 0.6, 0.7, 0.75, 0.8, 0.9];

/**
 * Per issue type and threshold: precision (fired on a sentence labelled with it / all it fired on), recall (fired on
 * its own sentences / all its sentences), false alarms on good sentences. `rows` = [{ labels, probs }].
 */
export function issueStats(rows, ids, thresholds = SWEEP) {
  const out = {};
  for (const id of ids) {
    out[id] = thresholds.map((t) => {
      let tp = 0, fp = 0, fn = 0, goodFired = 0, asked = 0;
      for (const r of rows) {
        const p = r.probs?.[id];
        if (typeof p !== 'number') continue;
        asked++;
        const has = r.labels.includes(id);
        const fired = p >= t;
        if (fired && has) tp++;
        else if (fired) { fp++; if (r.labels.length === 0) goodFired++; }
        else if (has) fn++;
      }
      return { t, tp, fp, fn, goodFired, asked, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null };
    });
  }
  return out;
}

const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);

/** Markdown: one row per issue type, precision / recall at each threshold (aggregates only). */
export function renderIssueReport({ stats, thresholds, appThresholds, meta }) {
  const lines = [
    '## Jev issue-type questions — synthetic sanity check',
    '',
    `Sentences: ${meta.sentences} (${meta.good} good) · Jev answered ${meta.answered} · failures ${meta.failed} · p50 ${meta.p50} ms`,
    '',
    'Precision / recall per issue type at each threshold (**bold** = the app\'s threshold). False alarms on GOOD sentences in brackets.',
    '',
    `| Issue | ${thresholds.map((t) => `≥ ${t}`).join(' | ')} |`,
    `|---|${thresholds.map(() => '---').join('|')}|`,
  ];
  for (const [id, row] of Object.entries(stats)) {
    const cells = row.map((c) => {
      const s = `${pct(c.precision)} / ${pct(c.recall)} (${c.goodFired})`;
      return c.t === appThresholds[id] ? `**${s}**` : s;
    });
    lines.push(`| ${id} | ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}
