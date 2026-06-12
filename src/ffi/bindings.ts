// Runtime-routed FFI: dynamic import so each runtime only parses its own
// backend file. A unified file with conditional logic doesn't work — both
// runtimes parse the whole module at load and a static `import 'bun:ffi'`
// fails on Deno even if dead. See .claude/decisions/002-runtime-routed-ffi.md.
const isDeno = typeof Deno !== 'undefined' && typeof Deno.dlopen === 'function';

const mod = isDeno
  ? await import('./bindings.deno.ts')
  : await import('./bindings.bun.ts');

export const ffi = mod.ffi;
export const createFrameCallback = mod.createFrameCallback;
export type { FrameCallbackHandle } from './bindings.deno.ts';
