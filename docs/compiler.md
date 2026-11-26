# Experimental TypeScript compiler

`kumi-pack compile src/result.ts` typechecks a standalone TypeScript module and emits Lua 5.1 to `build/compiler/result.lua`. `--dev` writes to `.kumi/compiler`. `--check` compares the generated Lua with the file already on disk. Paths are relative to the workspace. Install `typescript` in the invoking project so the frontend can resolve it.

The [npm starter](getting-started.md) uses Kumi's compiler for its addon build. To run it directly in an npm-generated project, first generate the WoW API declarations with `npm run prepare:types`, then run:

```sh
npm exec -- kumi pack compile src/app/main.tsx --tsconfig tsconfig.json --addon-entry --compile-output build/addons/MyAddon/MyAddon.lua
```

`npm run build` also copies the TOC. The commands below run the compiler from the SDK source checkout.

```powershell
npm ci
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts
cargo run --locked --manifest-path builder/Cargo.toml -- compile src/result.ts --check
```

The TypeScript frontend uses the compiler's parser and type checker and writes a versioned instruction stream. Rust emits Lua expressions, functions, lexical bindings and the module's exports. The frontend reports unsupported syntax with its TypeScript file and line. It checks conditions for boolean or callable values so JavaScript and Lua cannot silently disagree about the truthiness of zero or an empty string.

The first target is [`src/result.ts`](../src/result.ts), including its discriminated results, `chain`, `map`, `fold` and `pipe`. It supports standalone functions and overloads, object literals, typed callbacks, direct calls, returns and branches. Imports, TSX, classes, asynchronous functions and native WoW call conventions still use the regular TypeScriptToLua build. Keep the experimental output out of the addon's TOC until the backend can compile and validate a full module.

Expected failures flow through `Result`. `@kumi/wow` exports a `protect` boundary backed by Lua `pcall` for native calls that can raise an error. Keep `try`, `catch`, `finally`, and `throw` out of framework source. The target host supplies protection when it invokes third-party code.
