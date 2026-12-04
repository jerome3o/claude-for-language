// Writes core/…/calls/ArrangeScenes.kt from shared/call-activities/arrange-scenes.ts (Arrange the room).
// Run after changing the scenes: npx esbuild android-lab/parity/gen-arrange-scenes.ts --bundle --platform=node --format=esm --outfile=/tmp/g.mjs && node /tmp/g.mjs android-lab/core/src/main/kotlin/dev/jeromeswannack/chineselearning/lab/core/calls/ArrangeScenes.kt
// (CallActivitiesParityTest fails until the Kotlin matches the TS.)
import { writeFileSync } from 'node:fs';
import { ARRANGE_SCENES, ARRANGE_SHAPES, ARRANGE_INK } from '../../shared/call-activities/arrange-scenes';

const q = (s: string) => JSON.stringify(s).replace(/\$/g, '\\$');
const num = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));
const out: string[] = [];
out.push(`package dev.jeromeswannack.chineselearning.lab.core.calls

/*
 * GENERATED from shared/call-activities/arrange-scenes.ts — the scenes of Arrange the room (摆一摆)
 * and the drawing library their things are drawn with. Do not edit by hand: change the TypeScript and
 * regenerate (CallActivitiesParityTest checks this file is exactly the TS data).
 */

object ArrangeScenes {
    /** \`ARRANGE_INK\`: the outline colour of every shape. */
    const val INK = ${q(ARRANGE_INK)}

    private fun d(k: String, x: Double? = null, y: Double? = null, w: Double? = null, h: Double? = null, rx: Double? = null, pts: List<Double>? = null, fill: String? = null, stroke: String? = null, sw: Double? = null) =
        ArrangeDraw(k, x, y, w, h, rx, pts, fill, stroke, sw)

    /** \`ARRANGE_SHAPES\`. */
    val SHAPES: Map<String, List<ArrangeDraw>> = linkedMapOf(`);
for (const [name, steps] of Object.entries(ARRANGE_SHAPES)) {
  const parts = steps.map((st) => {
    const a: string[] = [q(st.k)];
    for (const key of ['x', 'y', 'w', 'h', 'rx'] as const) if (st[key] !== undefined) a.push(`${key} = ${num(st[key]!)}`);
    if (st.pts) a.push(`pts = listOf(${st.pts.map(num).join(', ')})`);
    if (st.fill !== undefined) a.push(`fill = ${q(st.fill)}`);
    if (st.stroke !== undefined) a.push(`stroke = ${q(st.stroke)}`);
    if (st.sw !== undefined) a.push(`sw = ${num(st.sw)}`);
    return `d(${a.join(', ')})`;
  });
  out.push(`        ${q(name)} to listOf(\n            ${parts.join(',\n            ')},\n        ),`);
}
out.push(`    )
`);
const w = (x: { hanzi: string; pinyin: string; english: string }) => `ActivityWord(${q(x.hanzi)}, ${q(x.pinyin)}, ${q(x.english)})`;
out.push(`    /** \`ARRANGE_SCENES\` (they join the catalogue). */
    val SPECS: List<ActivitySpec> = listOf(`);
for (const s of ARRANGE_SCENES) {
  out.push(`        ActivitySpec(
            id = ${q(s.id)}, kind = ${q(s.kind)}, title = ${q(s.title)}, titleZh = ${q(s.title_zh!)},
            level = ${q(s.level)}, topic = ${q(s.topic)}, summary = ${q(s.summary)},
            roleNames = RolePair(${q(s.role_names.a)}, ${q(s.role_names.b)}), tutorRole = ${q(s.tutor_role)},
            scene = ${q(s.scene)}, view = ${q(s.view)}, room = ArrangeRoomSize(${s.room.h}, ${q(s.room.floor)}), tolerance = ${s.tolerance},
            fixtures = listOf(
${s.fixtures.map((f) => `                ArrangeFixture(${q(f.id)}, ${q(f.hanzi)}, ${q(f.pinyin)}, ${q(f.english)}, ${q(f.shape)}, ${f.x}, ${f.y}, ${f.w}, ${f.h}${f.r !== undefined ? `, r = ${f.r}` : ''}${f.under ? ', under = true' : ''}),`).join('\n')}
            ),
            pieces = listOf(
${s.pieces.map((p) => `                ArrangePiece(${q(p.id)}, ${q(p.hanzi)}, ${q(p.pinyin)}, ${q(p.english)}, ${q(p.shape)}, ${p.w}, ${p.h}${p.turns ? ', turns = true' : ''}${p.tilts ? ', tilts = true' : ''}${p.symmetric ? ', symmetric = true' : ''}${p.same ? `, same = ${q(p.same)}` : ''}),`).join('\n')}
            ),
            rounds = listOf(
${s.rounds.map((r) => `                ArrangeRound(
                    ${q(r.title)},
                    listOf(
${r.targets.map((t) => `                        ArrangeTarget(${q(t.piece)}, ${t.x}, ${t.y}${t.r !== undefined ? `, r = ${t.r}` : ''}${t.under ? ', under = true' : ''}, say = ${w(t.say)}),`).join('\n')}
                    ),
                    listOf(${r.words.map(q).join(', ')}),
                ),`).join('\n')}
            ),
            words = listOf(
${s.words.map((x) => `                ${w(x)},`).join('\n')}
            ),
        ),`);
}
out.push(`    )
}
`);
writeFileSync(process.argv[2], out.join('\n'));
