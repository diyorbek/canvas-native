# ADR-006: Draw command buffer grows on demand, no auto-flush

## Status
Accepted

## Context

JS-side draw commands are batched into a `Float32Array` (numeric args) and
a `Uint8Array` (string args). At the end of each frame the buffer is
submitted to native via FFI in one `submit_batch` call. Buffer sizes started
at fixed `2 ** 16` floats / bytes.

For demos with thousands of primitives per frame (e.g. wave-grid with
200×160 = 32k cells × ~18 floats per cell = ~580k floats), the buffer
overflows.

Initial behavior was silently broken: `Float32Array[head++] = value` past
the end is a no-op in JS, but `head` still increments. We then told native
"there are N values at this pointer" — native dereferenced past the buffer
and segfaulted.

## Decision

Two changes:

1. **Bounds-check and grow on every write.** If `head >= buffer.length`,
   allocate a new buffer 2× the size, copy contents, swap. Same for the
   string buffer.

   ```ts
   private static writeNumber(value: number): void {
     if (this.cmdHead >= this.cmdBuffer.length) {
       const grown = new Float32Array(this.cmdBuffer.length * 2);
       grown.set(this.cmdBuffer);
       this.cmdBuffer = grown;
     }
     this.cmdBuffer[this.cmdHead++] = value;
   }
   ```

2. **Never auto-flush mid-frame.** The buffer can grow as much as a single
   frame requires. After the frame ends and submit_batch is called, head
   resets to 0 (but the buffer keeps its grown capacity).

## Why not auto-flush

Tempting alternative: if the buffer is full, just call `submit_batch` to
drain it, then continue writing into the (now empty) buffer.

That breaks NanoVG semantics. Each `submit_batch` corresponds to one
`nvgBeginFrame` → `execute commands` → `nvgEndFrame` cycle on the
dispatcher. `nvgBeginFrame` resets NVG's internal state (current path,
transform, etc.). So if we flush mid-path:

```ts
ctx.beginPath();
ctx.moveTo(10, 10);
ctx.lineTo(50, 50);
// ... 65k commands later, buffer fills ...
// auto-flush!  ← nvgBeginFrame resets the path state
ctx.lineTo(100, 100);
ctx.fill();
// fill is now operating on an empty path; the original moveTo + lineTos
// are lost.
```

Growing the buffer keeps the entire frame's commands together for a single
`nvgBeginFrame`/`nvgEndFrame` cycle.

## Consequences

- Buffer settles at ~2× the peak frame size and stays there for the rest of
  the program's life (never shrinks). For a worst-case canvas-native demo
  this is ~2 MB. Negligible memory.
- The growth itself is rare (only when the buffer crosses a power-of-two
  threshold), so the amortized cost is essentially zero.
- A pathological program that *deliberately* writes infinite commands per
  frame without flushing could OOM. Not a real concern — at some point the
  user has to call `ctx.fill()` or `requestAnimationFrame`, which triggers
  the flush.

## Verified by

- `wave-grid` with 200×160 grid no longer segfaults
- Heavy demos run stable; only thing limiting them is the renderer (see
  ADR-005, ADR-007)
