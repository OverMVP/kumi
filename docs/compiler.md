# Kumi Lua 5.1 compiler

`kumi-pack compile <entry.ts>` typechecks the entry and its dependencies, then emits a Lua 5.1 bundle to `build/compiler/<entry>.lua`. The compiler uses TypeScript for analysis and Rust for Lua code generation and linking. Install `typescript` in the invoking project. The resulting Lua loads as a chunk that returns the entry's exports.

The [npm starter](getting-started.md) uses Kumi's compiler for its addon build. To run it directly in an npm-generated project, first generate the WoW API declarations with `npm run prepare:types`, then run:

```sh
npm exec -- kumi pack compile src/app/main.ts --tsconfig tsconfig.json --addon-entry --compile-output build/addons/MyAddon/MyAddon.lua
```

`npm run build` also stages the TOC and generated demo textures. Run it with `--target` or `--toc` to select the interface number. [Build targets](getting-started.md#put-the-build-in-addons)

The starter uses automatic JSX with `jsx: "react-jsx"` and `jsxImportSource: "@kumi/core"`. Import your components and hooks as usual. Kumi supplies the element and fragment factories. [Styled TSX example](examples.md#create-a-reactive-ui-component)

The commands below run the compiler from the SDK source checkout.

```powershell
npm ci
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts --check
cargo run --locked --manifest-path builder/Cargo.toml -- compile examples/native-compiler/status-panel.ts --tsconfig tsconfig.json
```

Paths are relative to the workspace. Pass `--tsconfig` to use the project's type settings and aliases and `--sdk-root` to identify a vendored SDK. With no SDK option, the workspace is the SDK root. `--dev` writes to `.kumi/compiler`, and `--check` compares the output with the file already on disk. The compiler publishes the output after successfully lowering the full graph.

Pass `--compile-output <file>` to stage the chunk at an explicit path. Addon plugins use `--addon-plugin external` or `--addon-plugin embeddable`. The plugin receives the original WoW arguments, and KumiUI declarations and the linked module registry resolve against the core addon. An embeddable chunk can also load directly into the core addon table.

`--addon-entry` gives one closed bundle the WoW entry arguments `(addonName, addonTable)`. It binds the KumiUI platform declarations to the addon table, its locale callback and the linked SDK core. The entry can run synchronous initialization after its dependencies load. In KumiUI, exported route previews and their exclusive imports are removed before the native dependency graph is typechecked. The compiler embeds descriptors for uncompressed power-of-two TGA imports under `Assets`. With `--addon-assets-dir <stage>`, other supported image imports are converted by the Rust image tool into `<stage>/KumiGenerated/Assets`. `--check` also checks those image bytes. Building addon TOCs and routing media across plugins require the package linker.

Pass `--addon-link <build-stamp>` to link chunks meant to run on the same addon table. Chunks in one package use the same stamp and resolved inputs. The registry checks the runtime ABI, build stamp and compiled module fingerprints. A module initializes once and exports retain their identity across chunks. The registry shares the Kumi class and collection runtime. An initialization error clears the failed module entry so the caller can retry. A reentrant initialization of the same module reports a cycle. The standalone command without a link stamp retains its own graph.

For a complete addon package, pass `--addon-fragments` with `--addon-link` and an explicit `--compile-output` for each entry. The output is a versioned build artifact. The package linker reads the opaque Rust output and emits one shared definition for each repeated combination of module key, source fingerprint and generated factory bytes. Other definitions stay in their entries. Entry chunks retain their original initializer order and pass resolved imports and the active addon arguments into each factory. Load the generated definition file before the first consumer in the core TOC, including when a plugin is embedded or first loaded externally. Loading the definition file does not run module initializers. A missing or mismatched definition file fails before any consumer initializes. The normal single-entry command continues to emit closed Lua.

The first supported graph includes [Result](../src/result.ts) and the [Signal factory](../src/signal-kernel.ts). It supports named imports, functions and overloads, local bindings, object literals, property access, typed callbacks, explicit receiver methods, assignments, returns and branches. The frontend rejects cycles in runtime imports and reports unsupported syntax with its TypeScript file and line. Use explicit comparisons in conditions where JavaScript and Lua disagree on truthiness. The Signal intrinsic admits a canonical SDK declaration and checks the implementation fingerprint. A structurally similar user class remains outside this subset.

The [scope fixture](../examples/native-compiler/scope.ts) builds with the real [context](../src/context.ts) and [WoW protection adapter](../wow/protect.ts). A direct call can bind several locals when its return signature uses the SDK's generated Lua ABI. Lua supplies the values in one assignment, preserving false and nil slots. A constant result index selects a single result without building a table. Explicit receiver methods require a member call. Global `pcall` is available through the canonical protection adapter.

A class can extend a compiled class identified by the checker. The derived instance retains the base methods and accessors and passes both class checks. Explicit derived constructors start with `super(...)`. An implicit constructor forwards the original slots. The regression exercises both cases and class identity across addon chunks.

The scope fixture also checks optional access on object-typed locals and nil coalescing. A fallback evaluates once and only when its input is nil. A tail return lowers to a branch without allocating a closure. Plain `compile` requires compatible truthiness in conditions. The WoW application compiled with `--addon-entry` retains the historical Lua truth tests, where zero and the empty string are true.

An optional expression supplies exactly one result in a scalar position, including the last argument of a Lua call. Its short-circuit branch returns one `nil`, never zero results. Optional calls also normalize a native callback's result count. They preserve `false`, evaluate the receiver once, and skip keys and arguments on an absent receiver. Explicit `LuaMultiReturn` remains a separate ABI and requires destructuring or explicit forwarding; scalar optional-chain lowering does not widen it. The Lua 5.1 regression counts arguments with `select('#', ...)` and covers `tostring(saved?.[0])` with no saved tuple.

The compiler can inline the canonical `isSecret` guard into the SDK's `wow/native.ts` implementation of `reveal`. It checks the source path, function bodies and resolved symbols before selecting this lowering. The emitted code reads the current host predicate per call and hides the value only for the boolean `true`. A different implementation uses ordinary lowering. The benchmark compiles the same SDK source with Kumi and TSTL and checks predicate replacement, `nil`, `false`, protected values and error propagation.

The linker initializes each module once in dependency order. A module can keep private mutable state and export fixed bindings. Addon chunks run supported synchronous initializers in source order after their imported modules initialize. Plain `compile` without `--addon-entry` admits data and selected calls to initialized imports. An exported mutable binding stops the build. The regression covers a diamond import that retains one shared state and startup effects that run once across chunks.

The compiler includes its own Lua Map and Set implementation when needed. Empty standard constructors and direct uses of a proven local collection support lookup, updates, deletion, clearing and insertion order. Iteration tests cover mutation of pending entries and insertion after clearing. A parameter with a structurally compatible Map or Set type needs a representation proof before this lowering can use it.

The reactive kernel uses private collection types from `src/owned-collections.ts` for dependencies and observer metadata. These types carry a TypeScript-only brand. The compiler recognizes the brand by its canonical SDK declaration. Those collections retain the standard Map and Set API in the comparison build.

Reactive dependencies keep their numeric ID in an ordinary record beside the owned observer Set. Revision checks use those IDs without a Map lookup. The compiler continues to reject arbitrary property writes on collection objects. Disposal clears the observers and removes the recorded dependencies.

Include `builder/native-lua.d.ts` in the project configuration to use the compiler's Lua declarations for multiple results, raw tables and iterators. Use `LuaIterable<T, S>` for a native iterator with state of type `S`. `LuaIterable<T>` describes a single iterator closure. Lua table operations lower to indexed reads or writes on a Lua table. `has` tests for nil, so false remains present. `LuaMap` and `LuaSet` iterate with Lua `pairs`. Canonical declaration paths distinguish these operations from user methods with the same names.

The compiler can build the public WoW adapter and mount a TSX view with reactive or manual bindings. The Lua regression covers scope disposal, protected parents and rendered geometry. Keep standalone artifacts out of the production TOC until the full addon regression passes.

The native view regression also covers synchronous initial CSS layout and decorative image layers from the Trial runtime. Initial geometry is visible before mount returns; later layer updates reuse textures, unchanged layers avoid native writes, and disposal stops the binding. The same fixture runs on both backends.

Expected failures flow through `Result`. `@kumi/wow` exports a `protect` boundary backed by Lua `pcall` for native calls that can raise an error. Protected `try` and `catch` blocks support bare returns and local loop control. `finally` runs before that return or before an unhandled error is rethrown. An error in cleanup replaces the pending error. The target host supplies protection when it invokes third-party code.

Run `node scripts/bench-native-project.mjs <kumi-pack executable>` with Lua 5.1 available through `lupa.lua51`. If needed, supply its import path in `KUMI_PYLIBS`. The runner compiles the native fixtures in a temporary directory with only TypeScript installed and executes the linked Lua with `require` disabled. It compares the status panel and verifies the scope lifecycle and Lua ABI against a separate TSTL build of the same sources. The generated bundles and regression results go to `.kumi/native-project-bench`.
