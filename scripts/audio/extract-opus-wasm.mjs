/**
 * Rebuilds worker/src/services/audio-lessons/opus/opus-decoder.wasm (docs/AUDIO_LESSONS.md "Lesson
 * clips"): the npm package `opus-decoder` ships libopus's decoder as WebAssembly packed inside its
 * JavaScript and compiles it at run time, which a Cloudflare Worker may not do — so the module is
 * taken out once and imported precompiled (wrangler's CompiledWasm rule).
 *
 *   mkdir /tmp/opus && cd /tmp/opus && npm init -y && npm i opus-decoder@0.7.12
 *   node /path/to/repo/scripts/audio/extract-opus-wasm.mjs /tmp/opus /path/to/repo/worker/src/services/audio-lessons/opus/opus-decoder.wasm
 *
 * The glue (opus/decoder.ts) names the module's imports / exports by their minified letters, so a
 * new package version needs its EmscriptenWasm.js checked against them.
 */
import { writeFileSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { pathToFileURL } from 'url';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) {
  console.error('usage: node extract-opus-wasm.mjs <dir with node_modules/opus-decoder> <out.wasm>');
  process.exit(1);
}
const compile = WebAssembly.compile;
const seen = [];
WebAssembly.compile = (bytes) => {
  seen.push(new Uint8Array(bytes));
  return compile(bytes);
};
const require = createRequire(path.join(path.resolve(dir), 'package.json'));
const { OpusDecoder } = await import(pathToFileURL(require.resolve('opus-decoder')).href);
const decoder = new OpusDecoder({ sampleRate: 24000, channels: 1 });
await decoder.ready;
// The first module compiled is the package's own inflater; the decoder is the last.
writeFileSync(out, seen[seen.length - 1]);
console.log(`wrote ${out} (${seen[seen.length - 1].length} bytes)`);
