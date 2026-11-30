# The compiler

This page is for people working on Kumi itself.

Kumi compiles TypeScript to Lua 5.1 in two steps:

1. **Frontend** (`builder/src/project-front.mjs`, Node): type-checks the program with TypeScript, lowers decorators, JSX lists and secure snippets, and writes a stream of simple records.
2. **Backend** (`builder/src/compiler.rs`, Rust): reads the records, writes Lua and checks the Lua 5.1 limit of 60 upvalues per function. The check includes references captured through nested closures and runs for both standalone and shared addon code before publication.

`kumi-pack` is the Rust binary. `kumi build` builds it with Cargo the first time and calls it once per addon part.

The frontend selects a shorter Lua form for nullish expressions whose left type excludes `false` and opaque native values. Simple optional calls in statement positions use local guards. Rest parameters used only in proven terminal forwarding stay as Lua varargs. More general calls and records keep their existing checks and evaluation order.

## Linking

An addon with plugins is compiled per part. `builder/link-addon-package.mjs` moves modules used by several parts into `KumiShared.lua`, stamps all parts with one build ID and checks that no part bundles another part's files. At run time, every part shares one module registry inside the addon's private table.

## Builds

`scripts/addon-build.mjs` reads `kumi.config.ts`, writes TOCs and the `KumiAddon.lua` manifest, and builds every folder in a staging area before it swaps them into `build/addons`.

## Tests

- `npm run test:lua` compiles each file in `tests/lua` with `kumi-pack --test-entry` and runs it in Lua 5.1. In test mode, `declare function` mocks in a test file bind to Lua globals the test defines.
- `npm run test:unit` runs the Node tests of the builder, the CSS compiler and the build scripts.

When you change code generation, add or extend a fixture in `tests/lua` and check allocation-sensitive fixtures such as `style-states.ts`.
