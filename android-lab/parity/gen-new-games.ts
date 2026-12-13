// Writes core/…/calls/NewGames.kt from shared/call-activities/showme-packs.ts + twenty-packs.ts + shop-packs.ts + draw-packs.ts
// + meet-scenarios.ts (👉 Show me, ❓ Twenty questions, 🛒 Shopkeeper, ✏️ Draw what I say, 📍 Let's meet).
// Run after changing them: npx esbuild android-lab/parity/gen-new-games.ts --bundle --platform=node --format=esm --outfile=/tmp/g.mjs && node /tmp/g.mjs android-lab/core/src/main/kotlin/dev/jeromeswannack/chineselearning/lab/core/calls/NewGames.kt
// (CallActivitiesParityTest fails until the Kotlin matches the TS.)
import { writeFileSync } from 'node:fs';
import { SHOWME_PACKS } from '../../shared/call-activities/showme-packs';
import { TWENTY_PACKS } from '../../shared/call-activities/twenty-packs';
import { SHOP_PACKS } from '../../shared/call-activities/shop-packs';
import { DRAW_PACKS } from '../../shared/call-activities/draw-packs';
import { MEET_SPECS } from '../../shared/call-activities/meet-scenarios';

const out: string[] = [];
out.push(`package dev.jeromeswannack.chineselearning.lab.core.calls

import kotlinx.serialization.builtins.ListSerializer

/*
 * GENERATED from shared/call-activities/showme-packs.ts + twenty-packs.ts + shop-packs.ts + draw-packs.ts + meet-scenarios.ts — the
 * content of 👉 Show me (指一指), ❓ Twenty questions (猜猜我是谁), 🛒 Shopkeeper (卖东西), ✏️ Draw what I say (我说你画) and 📍 Let's meet (约个时间见面). Do not edit by hand: change the TypeScript and regenerate
 * (android-lab/parity/gen-new-games.ts; CallActivitiesParityTest checks this is exactly the TS data). Kept as the
 * JSON the TS writes, read once.
 */

object NewGames {
    /** \`SHOWME_PACKS\`, \`TWENTY_PACKS\`, \`SHOP_PACKS\`, \`DRAW_PACKS\`, \`MEET_SPECS\` (they join the catalogue in that order). */
    val SPECS: List<ActivitySpec> by lazy {
        CallActivities.json.decodeFromString(ListSerializer(ActivitySpec.serializer()), JSON)
    }
`);
const json = JSON.stringify([...SHOWME_PACKS, ...TWENTY_PACKS, ...SHOP_PACKS, ...DRAW_PACKS, ...MEET_SPECS], null, 1);
if (json.includes('"""')) throw new Error('triple quote in the content');
out.push(`    private val JSON = """
${json.replace(/\$/g, "${'$'}")}
"""
}
`);
writeFileSync(process.argv[2], out.join('\n'));
