# ADR-002: FFI bindings split by runtime, routed dynamically

## Status
Accepted

## Context

We support both Deno and Bun. Their FFI APIs are similar in spirit but
differ in surface:

- Deno: `Deno.dlopen(path, { fn: { parameters: [...], result: '...' } })`
  returns `{ symbols: { fn(...) } }`. Callbacks via `Deno.UnsafeCallback`,
  pointer accessed via `.pointer`.
- Bun: `dlopen(path, { fn: { args: [...], returns: ... } })` from `bun:ffi`,
  using `FFIType` constants. Callbacks via `JSCallback`, pointer via `.ptr`.

We can't write one source file that uses both — even with runtime guards,
both runtimes parse the whole module at import time. A static
`import { dlopen } from 'bun:ffi'` in a file Deno parses throws "unknown
specifier" before the guard can run.

## Decision

Split the FFI surface into three files:

```
src/ffi/
  bindings.deno.ts    # Deno.dlopen + Deno.UnsafeCallback
  bindings.bun.ts     # bun:ffi dlopen + JSCallback
  bindings.ts         # runtime router (dynamic import)
```

`bindings.ts` is the only file the rest of the codebase imports. At module
load, it runs:

```ts
const isDeno = typeof Deno !== 'undefined' && typeof Deno.dlopen === 'function';
const mod = isDeno
  ? await import('./bindings.deno.ts')
  : await import('./bindings.bun.ts');
export const ffi = mod.ffi;
export const createFrameCallback = mod.createFrameCallback;
```

Dynamic import means each runtime only parses its own file. Both files
export the same `ffi.symbols.*` shape, so consumers don't need to know
which one loaded.

The callback abstraction is normalized too:

```ts
interface FrameCallbackHandle {
  readonly ptr: unknown;
  close(): void;
}
function createFrameCallback(fn: () => void): FrameCallbackHandle;
```

Each backend wraps its native callback type (Deno's `UnsafeCallback`, Bun's
`JSCallback`) and exposes the same `{ ptr, close }` shape.

## Alternatives considered

- **Single file with conditional imports** (`if (isDeno) { ... } else { ... }`):
  rejected — both runtimes parse the whole file at import, so a static
  `import 'bun:ffi'` fails to load in Deno even if it's in an else branch.

- **Single file with `eval('require("bun:ffi")')` style hack**: works
  technically but loses type safety, is ugly, and Deno's strict module
  parser may still complain in some modes.

- **Process the FFI mismatch with TypeScript declaration merging**: doesn't
  help — the issue is module loader behavior, not types.

## Consequences

- Two files to keep in sync when the FFI surface changes. Mitigation:
  add/remove symbols in both files together; the consumer-facing
  `bindings.ts` router stays unchanged.
- The runtime check (`typeof Deno !== 'undefined'`) is a tiny bit of
  branding-dependence, but Deno isn't going anywhere and Bun also exposes
  `typeof Bun !== 'undefined'`. The check is in one place.
- A static-analysis tool like `deno lint --rules=no-process-global` may
  complain about `process` references in shared code; we use
  `import process from 'node:process'` to keep it portable.

## Verified by

- `deno check mod.ts canvas-native.ts` passes
- `deno test --allow-ffi --allow-read --allow-env tests/ffi_test.ts` passes
  (verifies the Deno path loads the lib + binds all symbols)
- `bun run demos/bouncing-balls.ts` works after `bunx jsr add` (verifies
  the Bun path loads and runs end-to-end)
