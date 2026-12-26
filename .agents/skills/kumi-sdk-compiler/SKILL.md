---
name: kumi-sdk-compiler
description: Change Kumi's TypeScript-to-Lua compiler - the frontend in builder/src/project-front.mjs, the Rust backend in builder/src/compiler.rs, CSS compilation and the addon linker. Use for unsupported syntax, wrong Lua output, performance of generated code, or new diagnostics.
---

# Change the compiler

## Pieces

- `builder/src/project-front.mjs`: type checks with TypeScript and emits records (`emit(tag, ...args)`). Unsupported code calls `unsupported(node, message)`, which reports `file:line:column`.
- `builder/src/compiler.rs`: turns records into Lua. `expression()` handles value records, the statement loop handles statement records.
- `builder/css-v1.mjs`: CSS declarations to native style objects; `builder/style-modules.mjs` compiles CSS and Sass modules.
- `builder/link-addon-package.mjs`: links per-part fragments, shares modules through `KumiShared.lua`. Compare a plugin emitted alone and in a linked build. Keep plugin-only initialization lazy.
- Compile static interface structure once. Verify independent props, bindings and cleanup on two simultaneous instances. Check `builder/batch-plans.mjs` against the allocation diagnostics before changing capture rules.
- Source transforms before the frontend: `builder/jsx-lists.mjs` (keyed lists), `builder/jsx-getters.mjs` (inline `computed` in JSX attributes to an internal getter), `builder/jsx-form.mjs`.
- Lua runtime embedded with `include_str!`: `collections.lua`, `classes.lua`, `records.lua`, `arrays.lua`; the signal cell is emitted by `native_signal.rs`. A change to any of them needs a rebuild of `kumi-pack`.

## Workflow

For JSX binding changes keep `builder/jsx-bindings.mjs` shared by diagnostics and lowering. Validate a typed conditional, a plain scalar prop, an ordinary object, a callback and a foreign factory. For native leaves compare the getter keys with `src/elements.ts`. Set `KUMI_JSX_REPORT` to a separate directory to inspect symbols, helpers and fallback reasons, then compare generated Lua with reporting disabled.

For allocation changes edit `builder/allocation-diagnostics.mjs`, shared by the frontend and typed ESLint. Keep `directRestUse` aligned with Lua lowering. Test both direct tail forwarding and a read that forces packing. Verify diagnostic code, location and severity on an annotated function and leave unannotated code alone. Check an identically named user method before treating a library operation as allocating.

Run `npm run test:unit` and `npm run test:performance`. Inspect the emitted forwarding call in `build/native-tests/forwarding.lua`. Update `docs/rules.md` and the starter lint guide when changing diagnostics.

1. Reproduce with a small fixture in `tests/lua` or a stand project.
2. Read the generated Lua (`build/native-tests/<fixture>.lua`) to see what changes.
3. Change the frontend, the backend or both. A new record needs both sides.
4. Rebuild: `cargo build --manifest-path builder/Cargo.toml` (the test runner does it).
5. Run `npm run test:lua -- --require-lua`, `npm run test:unit`, `cargo fmt --manifest-path builder/Cargo.toml` and `cargo clippy --manifest-path builder/Cargo.toml`.
6. Build a fresh starter and run it (kumi-sdk-starter skill).

Watch hot paths: avoid closures per call in generated code. `tests/lua/style-states.ts` asserts zero allocations for paint transitions, `tests/lua/optional-lowering.ts` checks the closure-free forms and their evaluation order, and `tests/lua/reactive-bench.ts` prints memory and garbage for a HUD-shaped workload.

Lowering rules (see `docs/compiler.md`):

- Prefer an existing closure-free form: `luaNullishOr` (`a or b`), `simple_path` guards for `?.`, `fieldOf`, `nullishOr`, `setField`/`copyFields`, `select-else-truthy`, statement forms in `scalar_value`.
- A lookahead that may fall back must `rewind` to a `position()` taken before it read any record.
- Never repeat an expression that can have side effects; repeat only simple paths.
- Expression statements must be calls in Lua: an `and` expression needs `local _ = …`.
