---
name: kumi-sdk-compiler
description: Change Kumi's TypeScript-to-Lua compiler - the frontend in builder/src/project-front.mjs, the Rust backend in builder/src/compiler.rs, CSS compilation and the addon linker. Use for unsupported syntax, wrong Lua output, performance of generated code, or new diagnostics.
---

# Change the compiler

## Pieces

- `builder/src/project-front.mjs`: type checks with TypeScript and emits records (`emit(tag, ...args)`). Unsupported code calls `unsupported(node, message)`, which reports `file:line:column`.
- `builder/src/compiler.rs`: turns records into Lua. `expression()` handles value records, the statement loop handles statement records.
- `builder/css-v1.mjs`: CSS declarations to native style objects; `builder/style-modules.mjs` compiles CSS and Sass modules.
- `builder/link-addon-package.mjs`: links per-part fragments, shares modules through `KumiShared.lua`.

## Workflow

1. Reproduce with a small fixture in `tests/lua` or a stand project.
2. Read the generated Lua (`build/native-tests/<fixture>.lua`) to see what changes.
3. Change the frontend, the backend or both. A new record needs both sides.
4. Rebuild: `cargo build --manifest-path builder/Cargo.toml` (the test runner does it).
5. Run `npm run test:lua -- --require-lua`, `npm run test:unit`, `cargo fmt --manifest-path builder/Cargo.toml` and `cargo clippy --manifest-path builder/Cargo.toml`.
6. Build a fresh starter and run it (kumi-sdk-starter skill).

Watch hot paths: avoid closures per call in generated code. `tests/lua/style-states.ts` asserts zero allocations for paint transitions.
