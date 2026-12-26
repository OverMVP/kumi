# Project rules and diagnostics

Run `npm run check` from a generated addon. Fix the first diagnostic at its source, then rebuild the same target. In the SDK repository `npm run check` verifies TypeScript and the public contract. Use `npm run check:starter -- --readme` there to check generated addon code against the packaged rules.

`KUMI001` shares [automatic binding recognition](reactivity-and-hooks.md#bindings-in-jsx) with the addon compiler. A typed `opacity={active.value ? 1 : 0.5}` can stay reactive. A call such as `opacity={choose(active.value)}` needs a getter. Spreads, keys, plain scalar props and custom factories keep snapshot diagnostics.

## Static structure and ownership

Compile static interface structure once. When creating an instance, perform only the work that depends on that instance.

Use the resolved symbol, ownership of inputs and lifetime of captured data to decide what can be shared. A directory name alone conveys no permission to share mutable state. A shared definition can serve many independent owners. Keep input order, child normalization, keys, media reads, refs, native objects and disposal observable exactly as on the general path. Test two simultaneous owners, a replacement and a fallback before enabling a compiler shortcut.

## Lua allocation diagnostics

The compiler can fold a private `const` record used exclusively in disjoint object spreads into its consumers. Use simple named fields with literal values or earlier local constants. Within a block the temporary preset and field-copy loop disappear. When a function captures the preset, the compiler keeps the original binding and reads its fields directly. Aliasing, mutation, duplicate keys and effectful initializers keep the ordinary copy path. Each independent output record still allocates once and triggers KUMI-LUA001 in an annotated function. Use direct reads when no output object is needed.

A block-local `const` record with only direct field reads can disappear entirely. Stable literals, earlier constants and unchanged parameters are read directly. One computed field can reuse the record's Lua local to preserve evaluation time and side effects. Returning the object, capturing it in a callback, writing fields, indexing dynamically or computing multiple snapshots keeps the table. The allocation diagnostics use the same analysis and still check nested allocations.

The starter warns through `kumi/hot-path-work` without annotations. It checks frequent SDK event handlers and frame tickers for collection copies. In reactive callbacks it flags copying spreads and discarded watch payloads. See [the starter rule guide](../templates/addon/config/eslint/README.md) for scope and examples. Project owners can tune this rule independently of the compiler.

The ESLint rule `kumi-lua/function-size` reports functions from 250 lines of code, including nested callbacks. It skips blank lines and comments. For a rare exception put `// eslint-disable-next-line kumi-lua/function-size -- reason` immediately above the function. Function length and the Lua limit on simultaneously active locals are separate constraints.

Use JSDoc on a function declaration, a method or an arrow assigned to a variable. The typed ESLint preset and compiler share the analysis.

**`src/modules/raid/model/scale.ts`**

```ts
/** @hot */
function copyIds(ids: number[]) {
    return [...ids]; // KUMI-LUA002 warning
}

/** @noalloc */
function scale(value: number, factor: number) {
    return value * factor;
}
```

| Diagnostic | Local operation |
| --- | --- |
| KUMI-LUA001 | An array or object literal, or a constructor |
| KUMI-LUA002 | Copying spread or rest destructuring |
| KUMI-LUA003 | A nested function that may create a closure, including a callback capturing local state |
| KUMI-LUA004 | A standard operation that builds a result collection, such as `Object.keys(record)`, `items.map(fn)`, `items.slice(1)` or `items.filter(fn)` |
| KUMI-LUA005 | Materializing a rest parameter as a Lua table |
| KUMI-LUA006 | Constructing a JSX element inside an annotated hot function |
| KUMI-LUA007 | Creating a source or shared computation in a hot function instead of its owner setup |

For example, Kumi can compile `const doubled = items.map(n => n * 2)` into a numeric Lua loop. The loop writes into a fresh table for `doubled`. That table accounts for `KUMI-LUA004`. The same applies to a filtered array. Even `for (const key of Object.keys(record))` builds an array of keys before iteration. If you only need a count, [count in one pass](best-practices.md#move-work-out-of-a-loop).

`KUMI-LUA003` checks the callback separately. The source check runs before Lua generation, so it can flag an arrow that the compiler later inlines. For example, `const found = items.some(n => n > 0)` can compile to a loop with an early exit and no closure. Its boolean result needs no collection, so `KUMI-LUA004` does not apply.

Lifted synchronous batch callbacks are checked at the call site. Their bodies still count toward allocations. A callback that captures a mutable local stays on the ordinary path and still counts as a closure.

`kumi-lua/hot` warns. `kumi-lua/noalloc` reports an error and compilation rejects a detected operation in that function. ESLint uses TypeScript project services. The compiler checks the emitted function's actual rest-packing decision. Forwarding a tail rest directly in a loop can pass, while reading `args[0]` requires storage.

These are local source checks. A called function, a native API, string formatting or another compiler transformation may still allocate. Use [the Lua performance tests](runtime-performance.md#performance-tests) to measure a complete operation. Unannotated functions keep the existing behaviour.

## Layer rules (ESLint)

The generated [ESLint configuration](../templates/addon/eslint.config.mjs) wires the package preset to the project's local rules. Keep the package import written by `kumi init`.

`kumi init` creates the project's editable TypeScript rules under `config/eslint`, grouped by architecture, UI, reactivity, Lua and performance. A separate `config/eslint/tsconfig.json` keeps Node tooling outside the Lua program and is included in `kumi check`. Runtime boundaries resolve TypeScript symbols and paths, including aliases and reexports. The JSX rule reuses KUMI001 once for the full TypeScript program, including imported row components. CLI output and the editor use the same diagnostics.

Errors enforce concrete architecture and native contracts. Warnings cover scalar keyed membership and selected temporary collection work in frequent event handlers. A fresh array does not prove a full row remount or a stutter. Constant lists, changing object payloads, user methods with native-like names, optional GUIDs and positive IDs are valid. Native layout, secure inputs, viewport geometry and forwarded bindings remain explicit. Use CSS variables for settings-driven presentation sizes; a generic number type alone does not establish a settings origin.

| Rule | Why |
| --- | --- |
| Only `api/` may import WoW access (`api`, `readableApi`, `reveal`, `savedVariablesStorage`, ...) or use game globals such as `CreateFrame`. | Every WoW call lives in one place per feature, easy to find and to replace in tests. |
| `services/` must not import `model/`, `ui/` or `widgets/`. | Logic does not depend on state or screens. |
| `model/` must not import `api/`, `ui/` or `widgets/`. | Stores reach the game through services. |
| Within a feature, the starter blocks runtime imports from `api/` and `services/` in `ui/` and `widgets/`. Direct `inject()` calls in both UI layers are also blocked. | Capture services in a [model hook](modules-and-services.md#use-a-service-in-a-model-hook) or a registered store. Type-only imports are allowed. |
| Another feature is imported only through its `<feature>.module.ts`. | Each feature has one public API. |
| `shared/` must not import `app/` or `modules/`. | Shared code knows nothing about your addon's features. |
| No deep imports of the Kumi package. Use the `@kumi/*` paths. | Deep imports would skip these rules. |
| Modules are declared with `@Module`, services with `@Injectable`. | One way to declare them. |
| No `SetPoint`, `SetScript`, `CreateTexture` and similar calls. | Frames and scripts come from JSX and the SDK. |
| No `SetAllPoints`, `HookScript`, `IsProtected`, `InCombatLockdown`, `hooksecurefunc` or `issecretvalue`, in `api/` as well. Use `fillNativeRegion`, `hookScript`, `canWriteRegion`, `isProtectedRegion`, `isUnprotectedRegion`, `isCombatLocked` and `isSecret` from `@kumi/wow`. | The SDK keeps combat, protection, hook lifetimes and secret values in one place. Hand-written copies drift apart: some treat an unreadable state as locked, others as free. |

## Code formatting

New projects pin Prettier and use `npm run format` (`kumi format`) to write formatting, and `npm run format:check` (`kumi format --check`) to verify it. TypeScript, TSX, CSS/SCSS, JSON and tooling share `.prettierrc.json`: four spaces, double quotes, 120 columns, LF, semicolons and trailing commas. Embedded source strings are preserved. `.prettierignore` excludes generated output, generated art metadata and design/docs. Editor settings use the same local formatter on save.

Use `formatting: false` with `kumiRules` when Prettier owns layout. Architecture, reactive JSX and native API rules stay enabled. Projects with `.prettierrc.json` get a read-only formatting gate in `kumi check`; `--types-only` skips it. Projects without that config keep the existing check behavior and legacy ESLint layout rules. The formatter runs separately rather than once inside every ESLint rule invocation.

## UI layout

Compose UI from focused JSX components. Use adjacent CSS modules for normal flow, alignment, spacing, and sizing. Pass settings-driven dimensions through CSS variables and use CSS insets for overlays within an owned container. Use `-kumi-anchor: top-right -8px 6px` for a parent-relative point. CSS Y grows downwards. Bind configurable points and offsets through CSS variables. Use `anchor` for native frame relationships, secure input geometry, and placement driven by the client.

## The compiler's TypeScript

Kumi's compiler supports the TypeScript you write in an addon, and turns it into fast Lua 5.1. A few things work differently from JavaScript, and the compiler says so when it meets them:

- **No regular expressions.** Use string methods, or `luaString` from `@kumi/wow` for Lua patterns.
- **Collections**: loop over arrays, `Map`s and `Set`s you create. When an array comes from elsewhere, such as SavedVariables or a Lua table, the compiler may ask for proof that it is a dense list.
- **Multiple results** from a WoW function are destructured in one statement: `const [a, b] = api.F()`.
- **Testing a ref.** Use `isRef(x)` from `@kumi/state` to identify a ref without reading its value. Testing for a property named `value` can also match plain objects.
- **No circular imports** between files.
- **Classes**: declare them at the top level of a file. Services are classes; components are functions.
- **Conditions**: in Lua, `0` and `""` are true. Write `count > 0` and `text !== ""` instead of `if (count)`.
- **At most 60 outer names per function.** Lua 5.1 lets a function capture 60 upvalues. A function captures every import and module-level name that it or its nested functions use, so a large factory with many nested helpers can go over. Move self-contained parts into module-level functions or their own file.

If the compiler stops with a message, it names the file, line and column, and what to write instead. The upvalue check runs on the generated Lua and names the generated line: look for the function with the most imports and nested functions in the chunk it names.

### Read-only store fields

The compiler and typed ESLint rule `kumi-lua/readonly-store` reject direct `Object.assign` writes to read-only Kumi refs and store fields. Write the original ref in a store action. TypeScript checks public assignments and `$patch` keys. These checks do not add a read-only layer in Lua.
