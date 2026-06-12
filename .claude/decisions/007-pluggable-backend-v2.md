# ADR-007: Pluggable backend roadmap for v2 (Blend2D first)

## Status
Proposed (v2 roadmap)

## Context

The v1 renderer (NanoVG over OpenGL) has hard ceilings:

1. **Per-primitive draw call overhead** — every `ctx.fill()` becomes ~one
   GL draw call. On heavy scenes (32k+ primitives) GPU + driver overhead
   dominates (~5× slower than Chrome's Skia-based canvas on the same
   workload).
2. **Apple's deprecated GL** — cross-context sync doesn't work; we pay a
   ~150 FPS ceiling on macOS to keep correctness via mutex (see ADR-005).
3. **No batching of similar primitives** — NanoVG doesn't coalesce same-style
   fills; Skia does.

We don't want to lock ourselves into NanoVG forever. The right architecture
is a thin backend interface that lets us swap in other renderers.

## Decision

For v2, introduce a backend abstraction roughly:

```cpp
class Backend {
public:
  virtual void begin_frame(int width, int height) = 0;
  virtual void end_frame() = 0;
  virtual void execute_batch(const float* cmds, size_t cmd_len,
                             const uint8_t* strs, size_t str_len) = 0;
  // ID of the texture main composites for display.
  virtual unsigned int display_texture() = 0;
};
```

Ship two backends:

- **NanoVG/GL** (existing): default for v1 → v2 migration; works everywhere.
- **Blend2D**: new high-perf option. CPU rasterizer with JIT-compiled SIMD
  + multi-threaded tiled rendering. Eliminates the GPU sync surface
  entirely (only GPU step is the final texture upload for display).

The compositor stays renderer-agnostic — it just samples a texture.

### Why Blend2D over alternatives

Compared on the actual canvas-native workload (many small primitives per
frame):

- **Blend2D**: SIMD CPU rasterization, tile-parallel. ~3–5× faster than
  NanoVG for our workload. No GL context drama. Predictable across
  platforms.
- **nanovg-xc** (a NanoVG fork with better path AA): only ~1.2–1.5× over
  stock NanoVG. Same fundamental architecture, doesn't fix the draw-call
  bottleneck. Not worth a backend slot.
- **Skia**: would be fastest but multi-MB binary, complex build, C++ API
  churn. Maybe v3.
- **Metal (NanoVG-Metal port)**: 1.5–2× over GL on macOS, doesn't help
  Linux/Windows, doesn't solve batching. Could be a tactical macOS-only
  backend later.

Blend2D is the best ROI for v2: biggest perf win, simplest cross-platform
story, dodges the macOS GL nightmare entirely.

## Alternatives considered

- **Stick with NanoVG, optimize harder**: limited upside. NanoVG's
  rendering model is the bottleneck, not its implementation.
- **Rewrite the rendering core in-house**: high effort, low payoff vs.
  picking a mature library.
- **Use Skia from day one**: better than Blend2D for some workloads, but
  far heavier in every other dimension (binary size, build complexity,
  API stability). Save it for if/when v2 isn't enough.

## Consequences

- API surface stays stable across backends (Canvas 2D semantics).
  RenderingContext2D / DrawCommandBuffer / FFI shapes don't change.
- The `Backend` interface itself is the new commitment. Need to design it
  carefully so future backends (Metal, Skia, software) all fit.
- macOS users on the Blend2D backend get away from the GL mutex tax
  entirely. macOS users staying on NanoVG/GL keep the v1 behavior.
- Bundling decisions: Blend2D + AsmJit adds ~100 KB to the binary.
  Negligible vs SDL3 (~5 MB statically linked).

## Path forward (rough)

1. Define `Backend` interface
2. Refactor v1 NanoVG path into `backends/nanovg_gl.cpp` behind the interface
3. Add `backends/blend2d.cpp` as the second implementation
4. Build-time flag (or runtime env var) to pick the backend
5. Document tradeoffs in README

## Verified by

Not yet implemented — this is a roadmap ADR. Will be split into per-backend
ADRs as we build them.
