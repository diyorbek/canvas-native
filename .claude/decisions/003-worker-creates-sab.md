# ADR-003: Worker creates the SAB (one-way handshake)

## Status
Accepted

## Context

The worker needs a `SharedArrayBuffer` that main writes frame-sync data into
(timestamp + counter that wakes `Atomics.wait`). Natural design: main creates
the SAB, posts it to the worker after spawning.

We tried this. On Bun it doesn't work.

## Why main→worker postMessage fails on Bun

The worker's top-level code is `await createCanvas(...)` (or `await
initCanvas()`). That promise won't resolve until main has done some
setup, posted a message back, etc.

**Bun workers don't process incoming `message` events while their top-level
script is suspended on an `await`.** The message sits in the queue forever.
Confirmed empirically — we instrumented both sides:

- Main: posts `{ type: 'frame_sab', sab }` to worker, logs success
- Worker: logs every message it receives via `onmessage` and `addEventListener`
- Result: worker logs *zero* incoming messages

On Deno this same pattern works because Deno processes messages during
top-level await. Bun follows the spec more strictly here (or at least
differently).

## Decision

Flip the direction: **the worker creates the SAB and includes it in its
`create` / `READY` message to main.** Main never sends anything to the
worker.

```ts
// Worker side (createCanvas / initCanvas)
const sab = new SharedArrayBuffer(16);
initFrameLoop(sab);                     // start the frame-wait loop
self.postMessage({ type: 'create', width, height, title, sab });
return getContext();                    // resolve immediately

// Main side
worker.addEventListener('message', (e) => {
  if (e.data?.type !== 'create') return;
  const { width, height, title, sab } = e.data;
  // ... create_window, set up frame callback using sab, runMainLoop
});
```

Worker→main postMessage works on both runtimes (main isn't in a top-level
await, it's in the SDL loop). One-way communication — no acknowledgment
needed.

## Alternatives considered

- **Main creates SAB, posts to worker**: original design. Doesn't work on
  Bun (see above).

- **Use `Atomics.wait` on a separate "ready" SAB sent inline somehow**:
  doesn't solve the bootstrap problem — you still need to get the SAB to
  the worker somehow.

- **Spawn worker with the SAB pre-injected via a global / startup arg**:
  Web Worker API doesn't support this; you can only pass a URL.

- **Use a wrapper worker script** that receives the SAB synchronously
  before importing the user module: adds an extra file, breaks the
  single-script story.

## Consequences

- Worker has to do its initialization work before posting `create`, since
  main won't proceed until it sees the message. This forces a natural
  ordering: SAB allocation, `initFrameLoop`, etc. all happen before main
  creates the native window. Fine in practice — they're synchronous.
- Worker can't ask main for anything after startup (no main→worker
  channel). If we ever need that, we'd add an explicit "second handshake"
  — wait for worker to be in an event-processing state (not top-level
  await) before main posts.

## Verified by

- `bun run demos/bouncing-balls.ts` works end-to-end
- `deno run -A demos/bouncing-balls.ts` continues to work (this approach
  works on both runtimes)
- The two-file API (`canvas-native.ts` + `initCanvas`) uses the same
  pattern via `MessageType.READY`
