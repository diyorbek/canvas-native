# canvas-native

HTML5 Canvas 2D API for Deno + Bun, FFI-backed via SDL3 + NanoVG.
Renders into a native window. Cross-platform (macOS, Linux, Windows).

## Before making architectural changes — READ THIS

This project has non-obvious constraints that aren't visible from code alone.
Several "obvious" optimizations have been tried and ruled out. Check
`.claude/decisions/INDEX.md` for the relevant ADR before re-attempting any
rendering, sync, worker-handshake, or backend change.

## Key invariants (don't break these without reading the ADR)

- **macOS GL backend uses mutex + glFinish around `canvas_layer` access.**
  Don't replace with GL fences, double-buffer, or shared textures across
  contexts — all of those were tried and fail on Apple's deprecated GL.
  See [ADR-005](./.claude/decisions/005-gl-mutex-on-macos.md).

- **Worker creates the SharedArrayBuffer and posts it to main.**
  Don't reverse this — Bun workers can't reliably receive messages during
  top-level `await`. See [ADR-003](./.claude/decisions/003-worker-creates-sab.md).

- **FFI bindings are split into `bindings.deno.ts` + `bindings.bun.ts` with
  a runtime router.** Don't try to unify with conditional imports — Deno will
  fail to parse `bun:ffi` at module load even if dead-code-eliminated.
  See [ADR-002](./.claude/decisions/002-runtime-routed-ffi.md).

- **The frame loop is a synchronous `while(true) + Atomics.wait`.**
  `Atomics.waitAsync` is unreliable on Bun's JSC and Deno has its own
  bug (#14786). See [ADR-004](./.claude/decisions/004-sync-atomics-wait.md).

- **Single-script API works by re-launching the user's script as a worker.**
  Don't try to make it a one-thread-only model — SDL requires the main thread
  to own the event loop on macOS. See [ADR-001](./.claude/decisions/001-single-script-api.md).

- **Draw command buffers grow on demand, never auto-flush mid-frame.**
  Flushing mid-frame would split a path across `nvgBeginFrame` boundaries
  and render incorrectly. See [ADR-006](./.claude/decisions/006-growable-command-buffer.md).

## Layout

```
mod.ts                  # single-file public API (createCanvas)
canvas-native.ts        # two-file public API (createWindow + worker)
src/
  ffi/                  # native library loading + Deno/Bun FFI bindings
  commands/             # JS → native command protocol (buffer, draw, sync)
  api/                  # Canvas 2D API surface (RenderingContext2D, Image)
  runtime/              # worker init, frame loop, main-loop helpers
  constants.ts          # MessageType, default font paths, named colors
  utils.ts              # color parsing, CSS font parsing, encoding helpers
native/                 # C++ — SDL window, dispatcher thread, NVG bindings
demos/                  # standalone demo scripts
tests/                  # FFI smoke test
.github/workflows/      # CI (PR + main) and Release (tag)
```

## Two-tier API

- **Single-file** (`createCanvas` from `mod.ts`): one user script handles
  everything; internally re-launches itself as a worker. Top-level user code
  runs twice — convention is to put only imports + `await createCanvas()`
  before the await, all other code after.

- **Two-file** (`createWindow` from `canvas-native.ts`): user provides
  separate `app.ts` (main thread) and `worker.ts` (drawing). Used when you
  need to guarantee single-execution of setup code.

## Runtime support

- **Deno**: native `jsr:` import works directly.
- **Bun**: requires `bunx jsr add @diyorbek/canvas-native` first, then
  imports use the non-prefixed name. Same source code works on both.

## v1 perf ceiling

The NVG backend has a hard ceiling — every `ctx.fill()` becomes one GL draw
call. On heavy scenes (thousands of primitives) this dominates. The v2 plan
is a pluggable backend with Blend2D as the first non-NVG option.
See [ADR-007](./.claude/decisions/007-pluggable-backend-v2.md).
