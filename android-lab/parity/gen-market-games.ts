// Writes core/…/calls/MarketGames.kt from shared/call-activities/haggle-markets.ts + bill-situations.ts
// (💰 Haggling at a market, 🧾 Fighting to pay the bill).
// Run after changing them: npx esbuild android-lab/parity/gen-market-games.ts --bundle --platform=node --format=esm --outfile=/tmp/g.mjs && node /tmp/g.mjs android-lab/core/src/main/kotlin/dev/jeromeswannack/chineselearning/lab/core/calls/MarketGames.kt
// (CallActivitiesParityTest fails until the Kotlin matches the TS.)
import { writeFileSync } from 'node:fs';
import { HAGGLE_MARKETS } from '../../shared/call-activities/haggle-markets';
import { BILL_SPEC } from '../../shared/call-activities/bill-situations';

const out: string[] = [];
out.push(`package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/haggle-markets.ts + bill-situations.ts — the content of 💰 Haggling at a
 * market (讨价还价) and 🧾 Fighting to pay the bill (抢着买单). Do not edit by hand: change the TypeScript and
 * regenerate (android-lab/parity/gen-market-games.ts; CallActivitiesParityTest checks this is exactly the TS
 * data). Kept as the JSON the TS writes, read once.
 */

object MarketGames {
    /** \`HAGGLE_MARKETS\` then \`BILL_SPEC\` (they join the catalogue in that order). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }
`);
const json = JSON.stringify([...HAGGLE_MARKETS, BILL_SPEC], null, 1);
if (json.includes('"""')) throw new Error('triple quote in the content');
out.push(`    private val JSON = """
${json.replace(/\$/g, "${'$'}")}
"""
}
`);
writeFileSync(process.argv[2], out.join('\n'));
