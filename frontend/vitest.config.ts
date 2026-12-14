import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../shared'),
    },
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // Never the production API, whatever the shell exports (PR Checks sets VITE_API_URL for the build):
    // API_BASE is '' in tests, and src/test/setup.ts refuses any real request (shared/testing/networkGuard.ts).
    env: { VITE_API_URL: '' },
    include: ['src/**/*.test.{ts,tsx}', '../shared/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/services/**', 'src/db/**', '../shared/**'],
    },
  },
});
