/** Text modules (wrangler's default rule bundles `*.txt` as a string; vitest.config.ts does the same in tests). */
declare module '*.txt' {
  const text: string;
  export default text;
}

/** WebAssembly modules (wrangler's default CompiledWasm rule; vitest.config.ts compiles them the same way in tests). */
declare module '*.wasm' {
  const module: WebAssembly.Module;
  export default module;
}
