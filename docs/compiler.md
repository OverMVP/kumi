# The Kumi compiler

Use this page when contributing to the compiler or diagnosing the generated Lua. For addon code, start with the [starter](../README.md#quick-start) and [project rules](rules.md).

## From TypeScript to Lua

1. The [Node frontend](../builder/src/project-front.mjs) type-checks the program with TypeScript, lowers decorators, JSX lists and secure snippets, and writes a stream of simple records.
2. The [Rust emitter](../builder/src/compiler.rs) reads the records, writes Lua and checks the Lua 5.1 limit of 60 upvalues per function. The check includes references captured through nested closures and runs for both standalone and shared addon code before publication.

`kumi build` prepares `kumi-pack` with Cargo. The project configuration supplies aliases for each SDK entry. See the [starter tsconfig](../templates/addon/tsconfig.json) and [public contract](public-api.json).

Linked addon builds define the Lua runtime helpers once in `KumiShared.lua`. Each entry binds the same functions to locals when it loads. The compiler derives the shared slots from the top-level Lua bindings in a stable order. Standalone files still include the helpers they need.

The API check follows referenced declarations from each public entry in the SDK tsconfig. The `#compiler` section tracks generated imports separately. Review changes before explicitly updating the snapshot.

Lua strings use byte offsets. The string methods `trim()` and `trimEnd()` recognize whole UTF-8 whitespace sequences. The validator `v.string().min(n)` counts Unicode code points, so a Cyrillic letter or a single emoji such as 🐱 counts as one. A base letter and a combining accent count as two.

The Lua backend delegates general array sorting to `table.sort`. Equal entries may change order. Window pages use a separate stable ordering rule.

Before the records, the frontend rewrites an inline `computed(() => ...)` in a JSX attribute to an internal getter ref when the attribute also takes the plain value (`builder/jsx-getters.mjs`). A named scalar projection with one native consumer can use the same path. Shared, captured and explicitly typed selections retain their cache.

## Standalone compiler fixtures

The [native compiler suite](../scripts/bench-native-project.mjs) uses private imports and its own test hosts. These fixtures live in `tests/native-compiler`. Keep runtime construction and native mounts in that test environment. The starter uses module views.

| Concern | Inputs |
| --- | --- |
| Activation and dependency injection | [Startup](../tests/native-compiler/addon-start.ts) and [module decorators](../tests/native-compiler/decorated-module.ts) |
| Value and callback semantics | [Scope](../tests/native-compiler/scope.ts), [collections](../tests/native-compiler/collections.ts), [scheduling](../tests/native-compiler/scheduled-scope.ts) |
| JSX and placement | [Static JSX](../tests/native-compiler/static-layout.tsx), [its test factory](../tests/native-compiler/layout-factory.ts), [SDK layout](../tests/native-compiler/kumi-layout.tsx), [placement](../tests/native-compiler/placement.ts) |
| Native ownership | [Status panel](../tests/native-compiler/status-panel.ts), [view](../tests/native-compiler/native-view.tsx), [secure handlers](../tests/native-compiler/secure-controls.ts) |

Build the tool in this checkout. The project suite runs its Lua checks with Python and `lupa.lua51`. `--native-only` runs the Kumi fixtures and omits the comparison with the historical TypeScriptToLua compiler, which is outside the SDK dependency set. Use `build/toolchain/debug/kumi-pack.exe` on Windows.

```sh
cargo build --manifest-path builder/Cargo.toml --target-dir build/toolchain
node scripts/bench-native-project.mjs build/toolchain/debug/kumi-pack --native-only
```

The standalone frontend validates module initializers before emission. It recognizes the SDK's read-only API tables, immutable result wrapper and lazy frame driver by resolved declaration and argument count. Arguments are still checked recursively. A local function with the same spelling has no special status. See [module resolution](../builder/module-resolution.mjs).

## Native JSX leaves

Resolve the static part of a view once. Reuse it for the lifetime of the common owner, keeping mutable state, native objects and cleanup with the instance. See [ownership rules](rules.md#static-structure-and-ownership).

The compiler resolves the named import, its SDK declaration and the Kumi JSX factory. The registered self-closing components are `Aura.Icon`, `Aura.Stacks`, `Aura.Duration`, `Aura.Cooldown`, `Aura.List`, `Aura.DispelBorder`, `CastBar.Progress`, `CastBar.Result`, `CastBar.Latency`, `CastBar.Name`, `CastBar.Time`, `CastBar.Icon`, `UnitHealth`, `UnitHealthText`, `UnitPower`, `UnitPowerText`, `UnitName`, `UnitPortrait`, `UnitRaidMarker`, `ActionButton.Icon`, `ActionButton.Cooldown`, `ActionButton.Recharge`, `ActionButton.Count`, `ActionButton.Label` and `ActionButton.Key`.

The helper receives the actual component and a fresh props table. It checks identity before consuming the table, so a replaced member still runs. For registered headless leaves, spreads, keys and custom factories keep ordinary construction. A component with explicit children can use the shared path below. Function calls retain ownership of borrowed inputs. For recycled regions, `useHealthText` can bind directly to a FontString that the pool already owns.

Self-closing `text`, `span`, `image`, `texture`, `cooldown`, `statusbar`, `frame` and `div` with explicit properties can use `jsxNativeLeaf`. The compiler passes up to three possible getter keys for runtime checks. Literal values, refs and callbacks such as `ref`, `nodeRef` and `onClick` need no scan. Ambiguous values keep the type check. More than three possible getters use ordinary construction. The renderer still owns CSS, media, native regions, subscriptions and cleanup.

Before list and JSX lowering, `builder/jsx-bindings.mjs` checks the original ref declaration, expression and contextual binding type. A direct ref read forwards the ref when assignable. A permitted scalar expression becomes a lightweight internal getter. This transformation is independent of the leaf optimization. See [binding examples](reactivity-and-hooks.md#bindings-in-jsx).

Lua 5.1 doubles the initial hash capacity when a table constructor crosses a power of two. For a wide native leaf with 17, 33 or more fields at this boundary, the compiler can append the last optional expression with `setField`. The table stays private and expressions run once in source order. This avoids reserving 32 fields for a sparse 17-property texture.

### Shared plans

The compiler emits one definition per imported function. For imported and local function components with fresh props, `jsxComponent` passes a private list of JSX children and preserves media reads without copying the inputs. A direct call still accepts borrowed props. A native frame with explicit JSX children receives its dense list directly. An unkeyed fragment returned by a component still flattens. Frames, unstyled buttons and function components can normalize up to twelve child expressions, including lists and conditionals. Only meaningful children count. A separate helper handles seven to twelve children, so small rows keep the short call. A self-closing text input with a literal type can produce an editbox directly. Styled buttons keep their text conversion. Dense lists are traversed in order. Sparse Lua lists use sorted keys. Render callbacks and foreign factories keep ordinary construction. A key on a native tag or function component survives the fast path. Returning a borrowed element with a different key never mutates its original identity.

When the tag and normalization rules are fixed, the plan is a Lua table constructor. Every mount still gets private props, a child list and native regions. The compiler can expand a small generated class without inline overrides into a class name and fresh style. Token descriptors keep their identity. State and media variant lists are copied per instance. Their contents remain shared. A literal array such as `className={[styles.row, styles.compact]}` can combine two to four generated classes with up to twelve distinct fields. Later declarations win. Dynamic entries, conflicting state or media lists, and overrides of earlier token recipes use runtime resolution. Treat generated class exports as immutable.

Three or more matching JSX trees can share a module function. Supported trees have at most five nodes, ten attributes and eight templates per module. A sibling may join the template when moving its inputs before the previous component call is safe, for example a literal or a local constant. A later call such as `width={measure()}` keeps the original order. The JSX report records each selected template, its use count and whether it has siblings.

A fresh spread such as `{ ...{ width: w, height: h }, x }` with distinct static fields can use one constructor. Component JSX with a spread still builds a private props table. Unknown keys and borrowed inputs preserve copy semantics.

For dense arrays, the Rust emitter can lower a single-return arrow passed to `some`, `every`, `find`, `findIndex`, `map` or `filter` into a numeric Lua loop. The receiver is evaluated once. Indices start at zero and a predicate can exit early. Named callbacks, more complex bodies and contexts that cannot introduce statements retain the helper call. The output array of `map` or `filter` remains private.

For a simple record comparison such as `rows.find(row => row.id === id)`, the compiler can share a single Lua loop across `some`, `find` and `findIndex` calls. The comparison value must be a literal or stable local. Calls and mutable reads still run inside the loop, and scalar membership such as `units.some(unit => unit === token)` keeps its inline loop. Array and string length use their native operations.

Linked Lua uses short, module-local binding IDs, grouped declarations and tab indentation. These transformations operate on compiler-owned names and generated lines. Field names, asset paths, text and public exports keep their original spelling.

The compiler can lift synchronous SDK `batch` and `batchResult` arrows with no captures or up to three immutable local inputs into module functions. Passing the inputs as arguments preserves per-call values. For `protect`, only callbacks without captured inputs qualify, preserving the Lua 5.1 error boundary. An inline `useEvent` registration can also own up to six stable callbacks for `batch`, `batchResult`, `protect` and the nameplate driver's `forEachActive`. These closures can read owner state. A callback reading an event argument or event-local value stays tied to that invocation. The report lists lifted `batches` and their capture counts, `literal` constructors and `staticStyle` names. [Shared sources](reactivity-and-hooks.md#shared-sources) own live data separately.

### Inspecting JSX decisions

The report also lists `allocations` from annotated hot functions and local event and watch callbacks. Callback entries are candidates for inspection. The optional `lowering` field identifies a callback moved to subscription setup or replaced by a shared search. A missing field is inconclusive because the Rust backend may inline an array callback later. Frequency comes from runtime traces. `KUMI-LUA006` warns when a hot function constructs JSX on every invocation. The compiler keeps calls and getters lazy in conditional expressions. It can select between inert locals and nil without allocating a closure. A boolean literal on either arm also permits a short-circuit expression.

Use `KUMI_BUILD_TIMING=1` to see TypeScript, IR, texture conversion, Rust emission and linking times. A linked build typechecks the project once. Each plugin reuses the lowered representation of shared modules. Imports and re-exports receive the current graph's module numbers. Entry scopes stay independent.

With `KUMI_BUILD_CACHE=1`, unchanged builds verify both inputs and outputs. A changed input triggers typechecking and linking. Projects with plugins can still restore individual IR records from `build/kumi/module-ir-<mode>.json`. A changed source invalidates its transitive importers, including type-only dependencies. Ambient declarations, compiler changes and build options invalidate broader sets. Rust can restore one packet per unchanged linked entry from `build/kumi/emission`. Its key includes the compiler binary, mode, link identity and the complete entry IR. A damaged or missing packet triggers emission for that entry. Linking and stamping still run when inputs change. `npm run check:starter` edits the playtime plugin and compares incremental Lua with a clean build. Texture reuse requires a matching source key and a verified output hash. Removing the cache forces fresh lowering. Use this option for self-contained projects with pinned dependencies. Leave it off for custom roots, external styles, dynamic configuration or patched dependency trees. JSX reporting bypasses disk caches.

Set `KUMI_JSX_REPORT` to an output directory for a build. Each entry writes a JSON file with per-module totals and a `sites` list. A site identifies its tag, declaration when available, source line and column, selected helper, possible getters and fallback reason. `direct` skips getter discovery, `specialized` retains dynamic checks and `generic` uses normal JSX construction. A location marked `transformedLocation` refers to rewritten source. Plugin entries can share modules, so deduplicate by source location before counting unique sites. Remove the environment variable to disable reporting. Reports stay outside the Lua output.

Run `npm run test:performance` to compare element construction and mounted rows separately. The compiler fixture checks short-circuiting, per-event captures, sparse children, keyed elements and allocation growth over 2,000 roster checks. The Lua 5.1 fixture mounts 5 party rows, 40 raid rows, 20 plates, 96 action slots and 150 settings rows with fixed inputs. It checks region counts, updates, owner changes, idle frames and disposal with stand-ins for game regions. KiB here measure Lua allocations in each phase, excluding the client's graphics and frame time.

### Repeated native artwork

Use `prepareAuraButton` for repeated, structurally identical passive artwork. Create one initializer per shape. The first successful passive mount saves the JSX description. Each button still gets independent native regions, CSS environment, snapshots and ref cleanup. The scope ends before Blizzard takes over. A node query, media reads or host frame/text callbacks keep the full mount path. The initializer cannot be reentered.

Use `current()` only during synchronous ref delivery to write handles to the current button's record. Keep hooks, changing branches and per-button data reads out of the render factory. Use `mountAuraButton` when each button needs a different tree. Assigning a new unit to an existing container does not require preparing the tree again.

`npm run test:performance` compares identical work under Lua 5.1 with the collector stopped for a bounded loop. The counters measure allocated KiB, including temporary objects. They do not measure client frame time or native frame memory.

## Lua shape

The generated Lua avoids closures and temporary tables on the paths that run often. A construct that would need a temporary value is lowered without an immediately invoked function where its semantics allow:

| TypeScript | Lua |
| --- | --- |
| `a ?? b` with a number, string, table, array, function or class instance on the left | `a or b` |
| `a ?? literal` when `false` is possible on the left | `nullishOr(a, literal)` |
| `x?.y`, `x?.[k]`, `x?.y.f()` guarded only by a bare name | an `and` guard that reads the name again |
| `f()?.x` | `fieldOf(f(), "x")` |
| `cond ? a : b` when `b` is never `nil` or `false` | `(not cond and b or a)` |
| `{ ...a, b: 1 }` | `setField(copyFields({}, a), "b", 1)`, arguments in source order |
| an optional chain as a whole `local`, assignment or `return` value | statements that save intermediate values and exit early |
| `session?.drivers[key++]?.update(++calls)` as a statement | a scoped block that checks each receiver before evaluating the next key or argument |
| `target.push(source[index++])` | save the receiver and source, advance the index once and append the element at the old index |
| a loop with `continue` | a single-iteration inner loop, with a separate exit flag only when a `break` also targets the outer loop |

Secret values, `{}` and `Object` keep the nil check, since they can hold `false`. Array spreads and expressions that cannot safely move into statements can still require closures. The checked push path still rejects `nil`.

When lifted locals exceed the Lua 5.1 budget, the compiler retries individual top-level functions so a large declaration can keep its expression form while smaller siblings retain the optimization. It checks the complete module again and can still use the module-wide fallback. See the [emission fixture](../tests/lua/compiler-emission.ts) for evaluation order and nested loop exits.

A property or tuple write keeps JavaScript's order by evaluating the target before the value, which takes a temporary local. When the target is a bare name, the tuple index a literal, and the value a name or literal that runs no code, the backend writes directly, as in `node[3] = link`.

Classes without accessors index their methods table directly, and a new instance's table is created with room for its declared fields. Classes with getters or setters use an index function and write declared fields with `rawset`.

`Map` and `Set` iterate without cursor objects: the loop's control value is the entry itself, and an entry deleted during the loop steps back to its nearest live predecessor (`builder/src/collections.lua`). The native signal cell is its own dependency node (`builder/src/native_signal.rs`). It keeps its value, and a custom comparison, in the array part, picks its equality rule by metatable, and reserves four hash keys: `version`, `subs`, `subsTail` and `value`. Lua 5.1 inserts a missing key before it calls `__newindex`, so the reserved `value` key keeps the first write from rehashing the cell.

## Forwarding and allocation checks

The frontend forwards a trailing rest directly through eligible calls in statements, local declarations, loops and returns. The Lua backend keeps `...` in the same function. A captured or indexed rest, a non-final spread or a protected function boundary can require a packed table. Forwarded sequences retain their argument count, including trailing `nil`.

[Allocation diagnostics](rules.md#lua-allocation-diagnostics) run after rest-use analysis. `npm run test:performance` builds compiler fixtures, checks the emitted forwarding call, tests both annotation severities and executes the hot paths under Lua 5.1.

## Linking

In release builds the compiler follows references from entry exports, the addon UI namespace and module initializers. It combines named imports across plugin graphs before pruning unused declarations and re-exports. Namespace consumers retain all exports. Classes, calls and potentially effectful reads are kept. Guard diagnostic calls and their arguments with `if (devBuild)` so their imports can disappear too.

The linker moves identical factories into `KumiShared.lua`, stamps all parts with one build ID and checks plugin ownership. The host publishes its module slots before startup can request a plugin. A plugin reads an existing host slot only when the module key, fingerprint and emitted factory match. Plugin-only factories still initialize on demand. A folder named `shared` gives no special runtime privileges.

## Builds

`scripts/addon-build.mjs` reads `kumi.config.ts`, writes TOCs and the `KumiAddon.lua` manifest, and builds every folder in a staging area before it swaps them into `build/addons`.

## Tests

- `npm run test:lua` compiles each file in `tests/lua` with `kumi-pack --test-entry` and runs it in Lua 5.1. `--workspace <dir>` compiles the listed files with that project's `tsconfig.json` instead, so an addon can keep its own Lua tests and benches next to its source. In test mode, `declare function` mocks in a test file bind to Lua globals the test defines.
- `npm run test:unit` runs the Node tests of the builder, the CSS compiler and the build scripts.

When you change code generation, add or extend a fixture in `tests/lua` and check allocation-sensitive fixtures such as `style-states.ts` and `reactive-bench.ts`. `optional-lowering.ts` covers the closure-free forms above, including evaluation order.

## Historical context

The reactivity audit of 2 December 2026 (`git show 82988a6e:docs/reactivity-compiler-audit.md`) records the original implementation decisions and measurements. Its backlog and timing samples describe that revision. Use the current fixtures above to evaluate the present compiler.

## Store refs

A direct call to the SDK's `readonly(ref)` emits only its argument. A renamed import works the same way. A user function with the same spelling still runs. Keep the public write restrictions in the TypeScript store types. Lua uses the same signal for actions, persistence and readers. A store's metatable reads from its ref table and writes to its signal cells. Computed fields have no cell.

## Local Result values

A private module function with an explicit Kumi `Result<T>` return type can return two Lua values. The first is the success value. The second is nil on success and the original Failure on error. Tests of `.ok` check the second value, so nil and false can both represent success.

The compiler checks all uses in the module together. Direct const bindings may read result fields and forward a narrowed failure. Exported functions, captured results, callbacks, unknown producers and values passed as objects retain the table representation. Keep writing ordinary TypeScript and use `.result` only when you need an explicit failure.
