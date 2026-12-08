import { defineConfig } from 'vitest/config';
import path from 'path';
import { readFileSync } from 'fs';

export default defineConfig({
  plugins: [
    // `import text from '….txt'` is a string, as wrangler's default Text module rule makes it (services/segmenter.ts).
    {
      name: 'text-modules',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('.txt')) return { code: `export default ${JSON.stringify(readFileSync(id, 'utf8'))};`, map: null };
        // `import mod from '….wasm'` is a compiled WebAssembly.Module, as wrangler's CompiledWasm rule makes it
        // (services/audio-lessons/opus/decoder.ts).
        if (id.endsWith('.wasm')) {
          const b64 = readFileSync(id).toString('base64');
          return { code: `export default new WebAssembly.Module(Buffer.from(${JSON.stringify(b64)}, 'base64'));`, map: null };
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared'),
      // Durable Objects in unit tests: the base class only (tests drive a room with fake sockets).
      'cloudflare:workers': path.resolve(__dirname, 'src/__tests__/stubs/cloudflare-workers.ts'),
    },
  },
  test: {
    globals: true,
    include: ['src/**/*.test.ts'],
  },
});
