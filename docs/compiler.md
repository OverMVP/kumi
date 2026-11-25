# Experimental TypeScript compiler

`kumi-pack compile src/result.ts` typechecks a standalone TypeScript module and emits Lua 5.1 to `build/compiler/result.lua`. `--dev` writes to `.kumi/compiler`. `--check` compares the generated Lua with the file already on disk. Paths are relative to the workspace. Install `typescript` in the invoking project so the frontend can resolve it.

```powershell
npm ci
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts --check
```

The TypeScript frontend uses the compiler's parser and type checker and writes a versioned instruction stream. Rust emits Lua expressions, functions, lexical bindings and the module's exports. The frontend reports unsupported syntax with its TypeScript file and line. It checks conditions for boolean or callable values so JavaScript and Lua cannot silently disagree about the truthiness of zero or an empty string.

The first target is [`src/result.ts`](../src/result.ts), including its discriminated results, `chain`, `map`, `fold` and `pipe`. It supports standalone functions and overloads, object literals, typed callbacks, direct calls, returns and branches. Imports, TSX, classes, asynchronous functions and native WoW call conventions still use the regular TypeScriptToLua build. Keep the experimental output out of the addon's TOC until the backend can compile and validate a full module.

Expected failures flow through `Result`. `@kumi/wow` exports a `protect` boundary backed by Lua `pcall` for native calls that can raise an error. Keep `try`, `catch`, `finally`, and `throw` out of framework source. The target host supplies protection when it invokes third-party code.

The game build also accepts `--lua-only --native-kernels signal` for offline comparison. The host gives the checked TypeScript Program to `builder/src/ts-lower.mjs`, which admits the canonical internal Signal factory by its declaration and versioned source fingerprint. `kumi-pack emit-native --ir <file> --out <file>` validates that IR and emits the Lua module. The TSTL plugin replaces the module before bundling. Its consumers keep the same exports and `.value` accesses. The default `--native-kernels none` compiles the TypeScript fallback. The host records native IR, emitted Lua, and the final provider hash in its build receipt.
