# Architecture Decision Records

These document non-obvious design choices and the alternatives that were
ruled out. Read the relevant ADR before re-attempting any of these areas.

| # | Title | Status | Tags |
|---|---|---|---|
| [001](./001-single-script-api.md) | Single-script API via self-relaunch | accepted | API design, workers |
| [002](./002-runtime-routed-ffi.md) | FFI bindings split by runtime, routed dynamically | accepted | Bun, Deno, FFI |
| [003](./003-worker-creates-sab.md) | Worker creates the SAB (one-way handshake) | accepted | Bun, workers, sync |
| [004](./004-sync-atomics-wait.md) | Frame loop uses synchronous `Atomics.wait` | accepted | workers, sync |
| [005](./005-gl-mutex-on-macos.md) | Mutex + glFinish for canvas_layer access | accepted (v1 GL backend) | rendering, macOS, sync |
| [006](./006-growable-command-buffer.md) | Draw command buffer grows on demand, no auto-flush | accepted | commands |
| [007](./007-pluggable-backend-v2.md) | Pluggable backend roadmap for v2 (Blend2D first) | proposed | rendering, roadmap |

## Conventions

Each ADR follows the same shape:
- **Status**: proposed / accepted / superseded / obsolete
- **Context**: the problem being solved
- **Decision**: what we do
- **Alternatives considered**: what we tried or rejected, *with concrete
  failure modes for the ones we tried* — that's the most valuable part for
  future-you (or future-me)
- **Consequences**: tradeoffs we're taking
- **Verified by**: how we know this works (tests, manual confirmation, etc.)

If you write a new one, also add it to the table above and reference it from
the relevant code site with a `// see .claude/decisions/NNN-name.md` comment.
