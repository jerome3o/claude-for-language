// Writes core/…/calls/ErrandScenarios.kt from shared/call-activities/errand-scenarios.ts (🚕 打滴滴 · 🏨 酒店).
// Run after changing the scenarios: npx esbuild android-lab/parity/gen-errand-scenarios.ts --bundle --platform=node --format=esm --outfile=/tmp/g.mjs && node /tmp/g.mjs android-lab/core/src/main/kotlin/dev/jeromeswannack/chineselearning/lab/core/calls/ErrandScenarios.kt
// (CallActivitiesParityTest fails until the Kotlin matches the TS.)
import { writeFileSync } from 'node:fs';
import { ERRAND_SCENARIOS } from '../../shared/call-activities/errand-scenarios';

const out: string[] = [];
out.push(`package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/errand-scenarios.ts — the errands (🚕 打滴滴 · 🏨 酒店入住 / 退房):
 * the Didi and the hotel, their data and their tasks. Do not edit by hand: change the
 * TypeScript and regenerate (android-lab/parity/gen-errand-scenarios.ts; CallActivitiesParityTest checks
 * this is exactly the TS data). Kept as the JSON the TS writes, read once.
 */

object ErrandScenarios {
    /** \`ERRAND_SCENARIOS\` (they join the catalogue). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }
`);
const json = JSON.stringify(ERRAND_SCENARIOS, null, 1);
if (json.includes('"""')) throw new Error('triple quote in the errands');
out.push(`    private val JSON = """
${json.replace(/\$/g, "${'$'}")}
"""
}
`);
writeFileSync(process.argv[2], out.join('\n'));
