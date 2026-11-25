# Standalone Lua 5.1 compiler

`kumi-pack compile <entry.ts>` typechecks the entry and its dependencies, then emits a Lua 5.1 bundle to `build/compiler/<entry>.lua`. The compiler uses TypeScript for analysis and Rust for Lua code generation and linking. Install `typescript` in the invoking project. The resulting Lua loads as a chunk that returns the entry's exports.

```powershell
npm ci
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts --check
cargo run --locked --manifest-path builder/Cargo.toml -- compile examples/native-compiler/status-panel.ts --tsconfig tsconfig.json
```

Paths are relative to the workspace. Pass `--tsconfig` to use the project's type settings and aliases and `--sdk-root` to identify a vendored SDK. With no SDK option, the workspace is the SDK root. `--dev` writes to `.kumi/compiler`, and `--check` compares the output with the file already on disk. The compiler publishes the output after successfully lowering the full graph.

`--addon-entry` gives one closed bundle the WoW entry arguments `(addonName, addonTable)`. It binds the KumiUI platform declarations to the addon table, its locale callback and the linked SDK core. The entry can run synchronous initialization after its dependencies load. The compiler recognizes uncompressed power-of-two TGA imports declared by the SDK and embeds the texture descriptor for files under `Assets`. This command produces a Lua chunk. Building addon TOCs and routing media across plugins require the package linker.

Pass `--addon-link <build-stamp>` to link chunks meant to run on the same addon table. Chunks in one package use the same stamp and resolved inputs. The registry checks the runtime ABI, build stamp and compiled module fingerprints. A module initializes once and exports retain their identity across chunks. The registry shares the Kumi class and collection runtime. An initialization error clears the failed module entry so the caller can retry. A reentrant initialization of the same module reports a cycle. The standalone command without a link stamp retains its own graph.

The first supported graph includes [Result](../src/result.ts) and the [Signal factory](../src/signal-kernel.ts). It supports named imports, functions and overloads, local bindings, object literals, property access, typed callbacks, explicit receiver methods, assignments, returns and branches. The frontend rejects cycles in runtime imports and reports unsupported syntax with its TypeScript file and line. Use explicit comparisons in conditions where JavaScript and Lua disagree on truthiness. The Signal intrinsic admits a canonical SDK declaration and checks the implementation fingerprint. A structurally similar user class remains outside this subset.

The [scope fixture](../examples/native-compiler/scope.ts) builds with the real [context](../src/context.ts) and [WoW protection adapter](../wow/protect.ts). A direct call can bind several locals when its return signature uses the SDK's generated Lua ABI. Lua supplies the values in one assignment, preserving false and nil slots. Scalar calls always produce one value. Explicit receiver methods require a member call. Global `pcall` is available through the canonical protection adapter.

The scope fixture also checks optional access on object-typed locals and nil coalescing. A fallback evaluates once and only when its input is nil. A tail return lowers to a branch without allocating a closure. Boolean short-circuit operators require compatible truthiness on the left operand.

The linker initializes each module once in dependency order. A module can keep private mutable state and export fixed bindings. Module initializers admit plain data and calls with safe arguments to initialized imports. An exported mutable binding or an initializer that can run code in a partially initialized module stops the build. The regression covers a diamond import that retains one shared state.

The compiler includes its own Lua Map and Set implementation when needed. Empty standard constructors and direct uses of a proven local collection support lookup, updates, deletion, clearing and insertion order. Iteration tests cover mutation of pending entries and insertion after clearing. A parameter with a structurally compatible Map or Set type needs a representation proof before this lowering can use it.

The reactive kernel uses private collection types from `src/owned-collections.ts` for dependencies and observer metadata. These types carry a TypeScript-only brand. The compiler recognizes the brand by its canonical SDK declaration. Those collections retain the standard Map and Set API in the comparison build.

Include `builder/native-lua.d.ts` in the project configuration to use the compiler's Lua declarations for multiple results, raw tables and iterators. Lua table operations lower to indexed reads or writes on a Lua table. `has` tests for nil, so false remains present. `LuaMap` and `LuaSet` iterate with Lua `pairs`. Canonical declaration paths distinguish these operations from user methods with the same names.

The compiler can build the public WoW adapter and mount a TSX view with reactive or manual bindings. The Lua regression covers scope disposal, protected parents and rendered geometry. Keep standalone artifacts out of the production TOC until the full addon regression passes.

Expected failures flow through `Result`. `@kumi/wow` exports a `protect` boundary backed by Lua `pcall` for native calls that can raise an error. Keep `try`, `catch`, `finally`, and `throw` out of framework source. The target host supplies protection when it invokes third-party code.

Run `node scripts/bench-native-project.mjs <kumi-pack executable>` with Lua 5.1 available through `lupa.lua51`. If needed, supply its import path in `KUMI_PYLIBS`. The runner compiles the native fixtures in a temporary directory with only TypeScript installed and executes the linked Lua with `require` disabled. It compares the status panel and verifies the scope lifecycle and Lua ABI against a separate TSTL build of the same sources. The generated bundles and regression results go to `.kumi/native-project-bench`.
