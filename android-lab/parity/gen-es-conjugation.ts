// Writes core/…/es/EsConjugationData.kt from shared/es/conjugation.ts (ES_VERBS) and shared/es/drills.ts
// (ES_DRILL_SETS) — 动词变位's data. Run after changing either:
//   npx esbuild android-lab/parity/gen-es-conjugation.ts --bundle --platform=node --format=esm --outfile=/tmp/g.mjs && node /tmp/g.mjs android-lab/core/src/main/kotlin/dev/jeromeswannack/chineselearning/lab/core/es/EsConjugationData.kt
// (EsConjugationParityTest fails until the Kotlin matches the TS.)
import { writeFileSync } from 'node:fs';
import { ES_VERBS } from '../../shared/es/conjugation';
import { ES_DRILL_SETS } from '../../shared/es/drills';

const OUT = process.argv[2];
if (!OUT) throw new Error('usage: gen-es-conjugation <out.kt>');

const json = JSON.stringify({ verbs: ES_VERBS, sets: ES_DRILL_SETS }, null, 1);
if (json.includes('"""')) throw new Error('triple quote in the data');

writeFileSync(OUT, `package dev.jeromeswannack.chineselearning.lab.core.es

/*
 * GENERATED from shared/es/conjugation.ts (ES_VERBS) and shared/es/drills.ts (ES_DRILL_SETS) — 动词变位's verbs and
 * drill sets. Do not edit by hand: change the TypeScript and regenerate (android-lab/parity/gen-es-conjugation.ts;
 * EsConjugationParityTest checks this is exactly the TS data). Kept as the JSON the TS writes, read once.
 */
internal object EsConjugationData {
    val JSON = """
${json.replace(/\$/g, "${'$'}")}
"""
}
`);
