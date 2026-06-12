# ADR-005: Mutex + glFinish for canvas_layer access

## Status
Accepted (v1 GL backend; obsolete once Metal or Blend2D backend ships)

## Context

The renderer has two threads sharing a single GL framebuffer (`canvas_layer`):

- **Dispatcher thread** (its own GL context): receives draw command batches
  from the JS worker, renders into `canvas_layer` via NanoVG.
- **Main thread** (its own GL context): runs the SDL event loop, on each
  vsync samples `canvas_layer` as a texture and composites it to the
  window's default framebuffer.

These contexts share resources via `SDL_GL_SHARE_WITH_CURRENT_CONTEXT`.
The two threads can overlap: main may sample the texture while the
dispatcher is mid-draw. Visible result: tearing, half-drawn frames,
flashing.

This is *correct* OpenGL behavior — we need to insert synchronization. On
Linux and Windows, GL fences would be the textbook fix. **On macOS,
fences don't work.** Apple deprecated OpenGL in 10.14 and the driver has
been frozen ever since with known bugs around cross-context sync.

## Decision

Guard `canvas_layer` access with a CPU-level mutex. Both threads call
`glFinish()` before releasing the mutex to ensure GPU work has actually
completed (not just queued).

```cpp
// dispatcher.cpp flush_batch
std::lock_guard<std::mutex> lock(window_state.canvas_mutex);
nvgluBindFramebuffer(window_state.canvas_layer);
// ... draw ...
nvgEndFrame(window_state.dispatcher_nvg);
glFinish();  // wait for GPU; release mutex only after writes settle

// window.cpp composite_canvas_frame
std::lock_guard<std::mutex> lock(window_state.canvas_mutex);
// ... sample canvas_layer, draw to default FBO ...
nvgEndFrame(window_state.main_nvg);
glFinish();  // wait for reads; release mutex only after sampling settles
```

`glFinish` is heavy (blocks CPU until GPU drains its queue) but it's the
one synchronization primitive Apple's GL implementation reliably honors.

## Alternatives considered

All tried, all failed on macOS. (May work fine on Linux/Windows — a future
ADR could add platform-conditional sync.)

- **`glFlush` + atomic ordering**: insufficient. `glFlush` queues but
  doesn't wait. Main proceeds to sample before dispatcher's writes hit
  the texture. Observed tearing on `wave-grid` and any heavy demo.

- **`glFenceSync` + `glWaitSync` (GPU-side barrier)**: Apple's driver
  effectively no-ops this across contexts. Tearing persisted unchanged.

- **`glFenceSync` + `glClientWaitSync` (CPU-side block on main)**: also
  ineffective. The CPU waits for the fence to signal, then samples — but
  cross-context texture coherency isn't actually established. Still torn.

- **`glFinish` on dispatcher only (no mutex)**: helps end-of-frame
  visibility but doesn't prevent the *overlap*. Main can start its
  composite while dispatcher is still drawing, before `glFinish` even
  runs. Tearing remains.

- **Double-buffer with two `NVGLUframebuffer*`s in main's context**:
  dispatcher binds them cross-context for blit/draw. FBO names are
  per-context per the OpenGL spec — Apple's driver accepts the bind call
  but silently produces wrong results (`glBlitFramebuffer` doesn't run;
  draws go to the default framebuffer or get dropped). Window stayed
  black.

- **Double-buffer with FBOs in the *dispatcher's* context, textures
  shared, main wraps textures via `nvglCreateImageFromHandleGL3`**: in
  theory the clean solution (no cross-context FBO binding, only shared
  textures). Reality: produced ~1 visible frame, then went black, then
  totally froze (likely Apple GL driver giving up on cross-context
  texture access after a few iterations). Even adding a `glFinish` before
  publishing the swap didn't help.

The story is consistent: Apple GL's cross-context sync surface is
unreliable in *every* form we tried. CPU-level mutex is the one approach
that doesn't depend on it.

## Consequences

- **macOS perf ceiling around 150 FPS** even on light demos, because
  every frame both threads pay a `glFinish` cost. On bouncing-balls this
  caps at ~150–200 FPS; on `wave-grid` it caps at ~12 FPS (the dispatcher's
  `glFinish` after 32k draw calls dominates).
- Main thread blocks on the mutex when dispatcher is drawing. Heavy
  frames cause main to drop vsync. Tradeoff is correctness > smoothness.
- Code is simple — one `std::mutex`, two `lock_guard`s, one `glFinish` per
  side. No fragile cross-context sync to debug.
- Reportedly Windows runs this exact code much faster (the user observed
  it). The mutex+glFinish overhead is real on Windows but the GL driver
  is so much better that perf is still good. We don't need a per-platform
  branch *yet*.

## Verified by

- All demos render correctly with no tearing on macOS (Apple Silicon)
- `wave-grid` at 200×160 grid (32k circles) holds 12–13 FPS without
  visual artifacts
- Single-buffer + `glFlush` (the previous setup) showed visible tearing
  on the same demo; the mutex fix eliminated it

## Path forward

This whole ADR becomes obsolete when we add either:
- A **Metal backend** on macOS (proper modern sync via `MTLSharedEvent`)
- A **Blend2D backend** (CPU rasterizer, no GPU sync surface at all)

See [ADR-007](./007-pluggable-backend-v2.md) for the v2 plan. Once one of
those ships, the GL backend stays as-is for Linux/Windows users who don't
want the new backend.
