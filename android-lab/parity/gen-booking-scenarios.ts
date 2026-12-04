// Writes core/…/calls/BookingScenarios.kt from shared/call-activities/booking-scenarios.ts (📞 Book by phone).
// Run after changing the scenarios: npx esbuild android-lab/parity/gen-booking-scenarios.ts --bundle --platform=node --format=esm --outfile=/tmp/g.mjs && node /tmp/g.mjs android-lab/core/src/main/kotlin/dev/jeromeswannack/chineselearning/lab/core/calls/BookingScenarios.kt
// (CallActivitiesParityTest fails until the Kotlin matches the TS.)
import { writeFileSync } from 'node:fs';
import { BOOKING_SCENARIOS } from '../../shared/call-activities/booking-scenarios';

const out: string[] = [];
out.push(`package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/booking-scenarios.ts — the scenarios of 📞 Book by phone (打电话预订):
 * the restaurant and the hotel, their booking forms and their calls. Do not edit by hand: change the
 * TypeScript and regenerate (android-lab/parity/gen-booking-scenarios.ts; CallActivitiesParityTest checks
 * this is exactly the TS data). Kept as the JSON the TS writes, read once.
 */

object BookingScenarios {
    /** \`BOOKING_SCENARIOS\` (they join the catalogue). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }
`);
const json = JSON.stringify(BOOKING_SCENARIOS, null, 1);
if (json.includes('"""')) throw new Error('triple quote in the scenarios');
out.push(`    private val JSON = """
${json.replace(/\$/g, "${'$'}")}
"""
}
`);
writeFileSync(process.argv[2], out.join('\n'));
