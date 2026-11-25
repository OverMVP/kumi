# Standalone Lua 5.1 compiler

`kumi-pack compile <entry.ts>` typechecks the entry and its dependencies, then emits a Lua 5.1 bundle to `build/compiler/<entry>.lua`. The compiler uses TypeScript for analysis and Rust for Lua code generation and linking. Install `typescript` in the invoking project. The resulting Lua loads as a chunk that returns the entry's exports.

```powershell
npm ci
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts --check
cargo run --locked --manifest-path builder/Cargo.toml -- compile examples/native-compiler/status-panel.ts --tsconfig tsconfig.json
```

Paths are relative to the workspace. Pass `--tsconfig` to use the project's type settings and aliases and `--sdk-root` to identify a vendored SDK. With no SDK option, the workspace is the SDK root. `--dev` writes to `.kumi/compiler`, and `--check` compares the output with the file already on disk. The compiler publishes the output after successfully lowering the full graph.

The first supported graph includes [Result](../src/result.ts) and the [Signal factory](../src/signal-kernel.ts). It supports named imports, functions and overloads, local constants, object literals, property access, typed callbacks, explicit receiver methods, scalar calls, assignments, returns and branches. The frontend rejects cycles in runtime imports and reports unsupported syntax with its TypeScript file and line. Use explicit comparisons in conditions where JavaScript and Lua disagree on truthiness. The Signal intrinsic admits a canonical SDK declaration and checks the implementation fingerprint. A structurally similar user class remains outside this subset.

The standalone backend is being extended toward full SDK and KumiUI coverage. Lua multiple returns, general classes, TSX and CSS integration require further work. Keep standalone artifacts out of the production TOC until the relevant target passes the full Lua regression.

Expected failures flow through `Result`. `@kumi/wow` exports a `protect` boundary backed by Lua `pcall` for native calls that can raise an error. Keep `try`, `catch`, `finally`, and `throw` out of framework source. The target host supplies protection when it invokes third-party code.

Run `node scripts/bench-native-project.mjs <kumi-pack executable>` with Lua 5.1 available through `lupa.lua51`. If needed, supply its import path in `KUMI_PYLIBS`. The runner compiles the native fixture in a temporary directory with only TypeScript installed and executes the linked Lua with `require` disabled. It compares the status panel against a separate TSTL build of the same source. The generated bundles and regression results go to `.kumi/native-project-bench`.
