/** Text modules (wrangler's default rule bundles `*.txt` as a string; vitest.config.ts does the same in tests). */
declare module '*.txt' {
  const text: string;
  export default text;
}
