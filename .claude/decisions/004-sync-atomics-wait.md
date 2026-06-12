# ADR-004: Frame loop uses synchronous `Atomics.wait`

## Status
Accepted

## Context

The worker thread needs to wake up once per frame to run `requestAnimationFrame`
callbacks and flush draw commands. Main signals via an atomic counter on a
shared `SharedArrayBuffer`.

Natural choice: `Atomics.waitAsync(counterView, 0, lastCounter, timeout)`.
Returns a Promise that resolves when the counter changes, keeps the worker's
JS event loop free to process messages and microtasks.

## Why `waitAsync` doesn't work for us

- **Deno**: known bug (deno/deno#14786) where `waitAsync` Promises don't
  resolve when `Atomics.notify` fires unless the event loop has other
  pending work. We used a `worker.postMessage('ping')` per frame as a
  workaround for a while — it kept the event loop "warm" enough for the
  Promise to resolve. Worked but hacky.

- **Bun**: `Atomics.waitAsync` exists but its Promise *never resolves*. We
  confirmed by instrumenting: the worker's frame loop logs "rafloop" once
  on entry, then never logs "tick". The Promise hangs indefinitely.
  Likely a JSC limitation or Bun-specific bug.

So `waitAsync` is broken-or-flaky on the two runtimes we support. Time to
stop fighting it.

## Decision

Use synchronous `Atomics.wait` in a tight loop on the worker thread:

```ts
function rafLoop(): void {
  while (true) {
    const lastCounter = Atomics.load(counterView, 0);
    Atomics.wait(counterView, 0, lastCounter, 5);

    const timestamp = tsView[0];
    DrawCommandBuffer.flush();

    const queue = nextRafQueue;
    nextRafQueue = [];
    for (const cb of queue) cb(timestamp);

    DrawCommandBuffer.flush();
  }
}
```

`Atomics.wait` blocks the worker thread (allowed in workers, banned only
in main-thread contexts in browsers — Deno/Bun allow it everywhere). The
worker has nothing else to do between frames, so blocking is exactly right.
The 5ms timeout protects against a missed `notify` causing a stall.

`initFrameLoop` defers the loop start with `setTimeout(rafLoop, 0)` so the
caller's `createCanvas` can resolve and the user's `requestAnimationFrame`
calls can register queue entries before the blocking loop takes over.

## Alternatives considered

- **`Atomics.waitAsync` + `ping` workaround**: worked on Deno only,
  doesn't help Bun, and the ping itself causes a message-queue race we
  can't afford under heavy load.

- **`setTimeout(0)` polling loop**: spins, drains the JS scheduler,
  bad CPU citizen, and timing jitter (setTimeout clamps to 4ms+ in some
  environments).

- **`postMessage` from main as the wake signal**: introduces the same
  main→worker problem we hit in ADR-003 (Bun workers may not process
  messages reliably during top-level await; even at runtime, msg handling
  is slower than atomic notify).

## Consequences

- The worker can't process incoming messages between frames — the thread
  is blocked in `Atomics.wait`. That's why we removed the `ping` workaround
  (it can't be processed anyway).
- The dispatcher's `glFinish` (see ADR-005) holds main back briefly, which
  in turn delays the next atomic notify — so heavy frames naturally cap the
  worker's rate at the dispatcher's pace. Fine.
- A missed `notify` (in theory) is bounded by the 5ms timeout — worst case
  one missed frame, then the worker spins on its own.

## Verified by

- `demos/bouncing-balls.ts` runs at the expected FPS on both runtimes
- `demos/wave-grid.ts` (heavy demo) stays stable
- Comparable behavior on Deno and Bun (modulo the per-runtime perf
  differences documented elsewhere)
