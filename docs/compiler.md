# The compiler

This page is for people working on Kumi itself.

Kumi compiles TypeScript to Lua 5.1 in two steps:

1. **Frontend** (`builder/src/project-front.mjs`, Node): type-checks the program with TypeScript, lowers decorators, JSX lists and secure snippets, and writes a stream of simple records.
2. **Backend** (`builder/src/compiler.rs`, Rust): reads the records, writes Lua and checks the Lua 5.1 limit of 60 upvalues per function. The check includes references captured through nested closures and runs for both standalone and shared addon code before publication.

`kumi-pack` is the Rust binary. `kumi build` builds it with Cargo the first time and calls it once per addon part.

Before the records, the frontend rewrites an inline `computed(() => ...)` in a JSX attribute to the `derived` getter ref when the attribute also takes the plain value (`builder/jsx-getters.mjs`).

## Native JSX leaves

The [design principle](../README.md) in the maintainer's original wording

> Разработчик платит в runtime только за поведение, которое действительно требуется его интерфейсу. Абстракции, которые можно разрешить при компиляции, должны исчезать при сборке.

`builder/native-jsx.mjs` recognizes self-closing `Aura.Icon`, `Aura.Stacks`, `Aura.Duration`, `Aura.Cooldown`, the six `CastBar` parts and `UnitHealth`. The frontend checks the named import, its resolved SDK declaration and the JSX factory. The type of a member alone is insufficient. A local object can have the same type and different behavior.

The frontend emits an ordinary call to a shared helper from the defining module. The helper receives the actual function and the one fresh props table. It checks identity before consuming the table, so a replaced member still runs. Spreads, keys, children, custom factories and unrecognized components keep their ordinary JSX path. Function calls can pass borrowed tables and always retain ownership.

The compiler emits a constant indicating whether getter discovery can be skipped. A literal width needs no getter scan. A width supplied as an expression can still be a getter, so the helper delegates that case to normal intrinsic creation. Both paths preserve refs, CSS classes and the renderer's per-property reactive bindings.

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

Secret values, `{}` and `Object` keep the nil check, since they can hold `false`. The remaining closures come from ternaries whose branches can both be empty, array spreads, multi-step chains on a call result and `++` inside an expression.

A property or tuple write keeps JavaScript's order by evaluating the target before the value, which takes a temporary local. When the target is a bare name, the tuple index a literal, and the value a name or literal that runs no code, the backend writes directly, as in `node[3] = link`.

Classes without accessors index their methods table directly, and a new instance's table is created with room for its declared fields. Classes with getters or setters use an index function and write declared fields with `rawset`.

`Map` and `Set` iterate without cursor objects: the loop's control value is the entry itself, and an entry deleted during the loop steps back to its nearest live predecessor (`builder/src/collections.lua`). The native signal cell is its own dependency node (`builder/src/native_signal.rs`). It keeps its value, and a custom comparison, in the array part, picks its equality rule by metatable, and reserves four hash keys: `version`, `subs`, `subsTail` and `value`. Lua 5.1 inserts a missing key before it calls `__newindex`, so the reserved `value` key keeps the first write from rehashing the cell.

## Forwarding and allocation checks

The frontend forwards a trailing rest directly through eligible calls in statements, local declarations, loops and returns. The Lua backend keeps `...` in the same function. A captured or indexed rest, a non-final spread or a protected function boundary can require a packed table. Forwarded sequences retain their argument count, including trailing `nil`.

[Allocation diagnostics](rules.md#lua-allocation-diagnostics) run after rest-use analysis. `npm run test:performance` builds compiler fixtures, checks the emitted forwarding call, tests both annotation severities and executes the hot paths under Lua 5.1.

## Linking

An addon with plugins is compiled per part. `builder/link-addon-package.mjs` moves modules used by several parts into `KumiShared.lua`, stamps all parts with one build ID and checks that no part bundles another part's files. At run time, every part shares one module registry inside the addon's private table.

## Builds

`scripts/addon-build.mjs` reads `kumi.config.ts`, writes TOCs and the `KumiAddon.lua` manifest, and builds every folder in a staging area before it swaps them into `build/addons`.

## Tests

- `npm run test:lua` compiles each file in `tests/lua` with `kumi-pack --test-entry` and runs it in Lua 5.1. `--workspace <dir>` compiles the listed files with that project's `tsconfig.json` instead, so an addon can keep its own Lua tests and benches next to its source. In test mode, `declare function` mocks in a test file bind to Lua globals the test defines.
- `npm run test:unit` runs the Node tests of the builder, the CSS compiler and the build scripts.

When you change code generation, add or extend a fixture in `tests/lua` and check allocation-sensitive fixtures such as `style-states.ts` and `reactive-bench.ts`. `optional-lowering.ts` covers the closure-free forms above, including evaluation order.
