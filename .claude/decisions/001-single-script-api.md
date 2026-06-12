# ADR-001: Single-script API via self-relaunch

## Status
Accepted

## Context

We want a "browser-like" API where the user writes one script that uses the
Canvas 2D API. But SDL requires the main thread to own the event loop (it's
a hard macOS requirement), and `start_main_loop` blocks indefinitely. So
either:

- The user's script is the SDL loop's owner — but then they can't run their
  own animation code in parallel.
- We split into two threads — main owns SDL, a worker runs drawing code.

A two-script split (`app.ts` + `worker.ts`) is straightforward but more
boilerplate for users. We want a single-script experience.

## Decision

`createCanvas()` re-launches the user's own script as a Web Worker. The
single script runs on both threads:

- **Main thread**: hits `createCanvas()`, spawns a worker pointing at the
  same script (`new Worker(getMainModule(), { type: 'module' })`), then
  listens for a message from the worker to create the window and enter
  `start_main_loop`. The promise returned by `createCanvas` on this thread
  never resolves — main is busy in the SDL loop until `process.exit(0)`.
- **Worker thread**: hits `createCanvas()`, posts `{ type: 'create', width,
  height, title, sab }` to main, starts the frame loop, returns a context.

Code after `await createCanvas()` runs only on the worker thread, where
the user's draw loop lives.

## Alternatives considered

- **Two-script API only.** Rejected for UX — requires every user to write
  two files for a trivial "open a window" example. We *also* keep this API
  (`createWindow` in `canvas-native.ts`) for users who need rigid control,
  but it's not the default.

- **Launcher CLI** (`canvas-native run script.ts`). Would let us put main +
  worker setup in the launcher, with the user's script as pure drawing
  code. Rejected because it requires users to learn a separate invocation
  and changes how they run/debug their code. The "code runs twice" tax of
  self-relaunch is small in practice (only imports run twice; user logic
  goes after `await createCanvas()`).

- **Non-blocking SDL loop driven from JS** (`pollEvents()` + `swapBuffers()`
  exposed as separate FFI calls). Rejected because SDL still wants
  main-thread ownership for event polling on macOS, and a JS-driven loop
  would need to spin at vsync rate — adds CPU overhead and timing jitter
  vs. C++ owning the loop.

## Consequences

- Any top-level code *before* `await createCanvas()` runs on both threads
  (once on main, once on worker). Documented in README; convention is to
  put only imports + the createCanvas call before the await.
- User's script becomes the worker entry, which means worker errors surface
  with the same file name — easier debugging.
- One drawback we can't dodge: workers in both Deno and Bun take a moment
  to spin up. There's a small startup latency vs the two-file API.

## Verified by

- `demos/bouncing-balls.ts` and `demos/flow-field.ts` etc. run cleanly with
  this pattern on both Deno and Bun.
- The two-file API works for `demos/bouncing-rect-app.ts` +
  `demos/bouncing-rect-worker.ts`.
