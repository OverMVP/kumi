# Work on the Kumi SDK

For an addon, start with [the npm template](getting-started.md). Use this guide when changing the SDK or rebuilding its package.

## Generate WoW types and check the SDK

Use Node.js 24 or newer and Rust with Cargo. Generate declarations from the same Retail client version your addon targets.

```powershell
npm ci
cargo run --locked --manifest-path builder/Cargo.toml -- wow-api --docs "D:/WoW/BlizzardInterfaceCode"
npm run check
```

If you need to extract the documentation from an installed Retail client, pass `--wow` and the path to [CASCConsole](https://github.com/WoW-Tools/CASCExplorer/releases).

```powershell
cargo run --locked --manifest-path builder/Cargo.toml -- wow-api --wow "D:/WoW" --extractor "D:/Tools/CASCConsole.exe"
```

The generated declarations live in `build/types`. Add `--diff` to compare signatures against an existing export and use `--dev` for `.kumi/types`. Extraction reads the active build from `.build.info` and caches documentation by product and build. Use `--product` for another client flavor and `--listfile` for a local FileDataID CSV. CI can supply the export directly with `--docs`.

## Verify Lua behavior

`npm run test:lua` runs the Lua behavior fixtures with a compatible interpreter. Use Lua 5.1, LuaJIT, or Python with `lupa.lua51`. Supply `KUMI_PYLIBS` if Lupa is installed outside Python's standard module path.

```sh
npm run test:lua -- --require-lua tests/lua/form-writes.ts
```

The fixture runner uses the compatibility backend. For native compiler or npm starter changes, also build the project from the packed SDK as described in [Release verification](releasing.md).

## Find the right package

| Package | Owns |
| --- | --- |
| `@kumi/core` | JSX, UI types, runtime scopes, modules, and themes |
| `@kumi/state` | Reactive refs and stores |
| `@kumi/form`, `@kumi/validate` | Form bindings and synchronous validation |
| `@kumi/router`, `@kumi/translate` | Routes, layouts, and translation |
| `@kumi/animation`, `@kumi/motion` | Native animation plans and view transitions |
| `@kumi/wow` | Typed WoW calls, frame creation, native mounting, and protection |
| `builder/` | The Rust compiler, TypeScript frontend, transforms, and WoW type generator |

See the [contribution guide](../CONTRIBUTING.md) for branch and release conventions.
