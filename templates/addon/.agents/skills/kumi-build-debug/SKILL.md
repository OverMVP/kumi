---
name: kumi-build-debug
description: Run, build and debug a Kumi addon - check, build, link to the game, and fix TypeScript, ESLint, style and native compiler errors. Use when npm run check or npm run build fails, or to test a change in the game.
---

# Build and fix

Check `KUMI-LUA001` to `005` against the function's annotation. `@hot` warns and `@noalloc` rejects local table creation, copying spreads, closures, collection helpers and packed rest. Inspect emitted Lua for direct `...` forwarding. Preserve optional arguments and trailing nils. Run the typed ESLint preset and compiler on the same input. Formatting fixes cannot decide whether a snapshot is safe to reuse.

```powershell
npm run check
npm run format                     # format source and tooling with Prettier
npm run format:check               # check formatting without writing
npm run build -- --target forever
npm run link -- "<game>/_forever_/Interface/AddOns"   # once
```

Then `/reload` in the game. Lua errors appear in BugSack or the default error frame.

The build compiles the `kumi-pack` compiler with Cargo the first time. If `cargo` is missing, install Rust or add `~/.cargo/bin` to `PATH`.

## Reading errors

Errors name `file:line:column`. Fix the first one and rerun.

| Message | Fix |
| --- | --- |
| `... import is restricted ...` | The code is in the wrong layer. Move the call down a layer (component → store action → service → api). |
| `Unsupported property X` | That CSS property is not supported. Use a supported one (see the kumi-ui skill). |
| `Iteration currently requires a native collection` | Loop over an array you created, or a store/ref value. For data from Lua tables, copy it into an array first. |
| `Array length requires a proven dense representation` | The array comes from outside; build your own array, or use a typed list from the SDK. |
| `Destructure native multiple results from calls` | Write `const [a, b] = api.F()` in one statement. |
| `Circular runtime import` | Two files import each other. Move the shared part into a third file. |
| `Lua 5.1 function at generated line N captures more than 60 upvalues` | One function and its nested functions use more than 60 imports and module-level names. Move self-contained parts into module-level functions or their own file. |
| `Method signatures require an explicit this type` | Often a RegExp or a library method. Use string methods instead of regular expressions. |
| `inject(X) works only inside the setup…` | Inject in a registered store's setup or in a model hook called during module UI setup. Capture the service before registering an event or click handler. |
| `Store X persists fields but has no storage` | Set `addon.savedVariables` in `kumi.config.ts`. |
| `X belongs to plugin Y, but Z imports it` | Core code imports a plugin file. Use `import type` or move the code into a core module. |

## In the game

- Nothing appears: check that the addon and its plugins are enabled in the addon list, and that the build was linked.
- A plugin shows "Failed" in the Plugins page: its error text says why; fix it, rebuild, `/reload`.
