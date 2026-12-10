// Writes core/…/calls/ScenarioPacks.kt from shared/call-activities/scenarios/ (ALL_SCENARIOS — 🎬 scenario games).
// Run after changing a pack: npx esbuild android-lab/parity/gen-scenario-packs.ts --bundle --platform=node --format=esm --outfile=/tmp/g.mjs && node /tmp/g.mjs android-lab/core/src/main/kotlin/dev/jeromeswannack/chineselearning/lab/core/calls/ScenarioPacks.kt
// (CallActivitiesParityTest fails until the Kotlin matches the TS.)
import { writeFileSync } from 'node:fs';
import { ALL_SCENARIOS } from '../../shared/call-activities/scenarios';

const out: string[] = [];
out.push(`package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/scenarios/ (ALL_SCENARIOS) — the scenario games (🎬 生活场景 · 旅游场景).
 * Do not edit by hand: change the TypeScript and regenerate (android-lab/parity/gen-scenario-packs.ts;
 * CallActivitiesParityTest checks this is exactly the TS data). Kept as the JSON the TS writes, read once.
 */

object ScenarioPacks {
    /** \`ALL_SCENARIOS\` (they join the catalogue). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }
`);
const json = JSON.stringify(ALL_SCENARIOS, null, 1);
if (json.includes('"""')) throw new Error('triple quote in the scenarios');
// A Kotlin string constant tops out at 65535 bytes: the JSON goes in chunks joined at run time.
const chunks: string[] = [];
for (let i = 0; i < json.length; ) {
  let end = Math.min(json.length, i + 12000);
  // Never split a surrogate pair (an emoji) between two chunks.
  if (end < json.length && /[\uDC00-\uDFFF]/.test(json[end])) end--;
  chunks.push(json.slice(i, end));
  i = end;
}
out.push(`    private val JSON: String get() = listOf(
${chunks.map((c) => `        """${c.replace(/\$/g, () => "${'$'}")}"""`).join(',\n')},
    ).joinToString("")
}
`);
writeFileSync(process.argv[2], out.join('\n'));
