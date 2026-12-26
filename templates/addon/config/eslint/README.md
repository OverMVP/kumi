# Project rules

The SDK reports functions with 250 or more lines of code through `kumi-lua/function-size`. Blank lines and comments are excluded. For an isolated exception put `// eslint-disable-next-line kumi-lua/function-size -- reason` directly above the function.

The SDK preset includes `kumi-css/supported-property` for `src/**/*.module.css`. The VS Code ESLint extension checks properties while you type. Sass and cross-declaration checks run through `kumi check`.

KUMI-LUA006 reports JSX construction inside an explicitly annotated hot function. Mount the row once, then bind the changing value. Ordinary view setup stays unrestricted.

These TypeScript rules are part of your project. `eslint.config.mjs` registers them through the SDK preset.
`kumi check` typechecks both `src` and this folder, checks Prettier formatting when configured, then runs ESLint. Node 24 runs the erasable TypeScript directly.
Keep tooling imports here; these files are outside the addon's Lua input.

| Rule | Default | Scope |
| --- | --- | --- |
| `module-boundaries` | error | Resolved runtime imports and reexports, public feature manifests and layer direction. Type-only contracts are allowed. |
| `module-declaration` | error | SDK `@Module` belongs in `src/app` or `src/modules`, in a `*.module.ts` file. |
| `native-api` | error | Actual SDK/native symbols and receivers, including aliases. Same-name application methods stay legal. |
| `release-devtools` | error | Release main and configured plugin graphs. Dev entry-only imports and type contracts are allowed. Run `kumi check` after changing config to refresh plugin entries. |
| `css-layout` | error | Proven fixed own-container geometry. Ordinary JSX layout belongs in CSS modules. |
| `native-button-view` | error | Proven non-button roots returned from SDK native button `view` functions. Unknown custom components are not guessed. |
| `reactive-jsx` | error | KUMI001 checks eager reads across the program. Typed scalar bindings like `opacity={active.value ? 1 : 0.5}` stay reactive. Use an explicit getter for calls or nested paths. |
| `ref-shape-test` | error | Shape/array tests on known refs. Use `isRef`; inspecting the ref's contents remains legal. |
| `retained-job-key` | error | Fresh object/array/new keys in actual retained frame scheduler jobs. |
| `unused-source` | error | Discarded or unread `useNow`/`useScreenSize` results. Effect and event hooks remain legal. |
| `truthiness` | error | Proven zero/empty domains such as array length, collection size, zero/empty fallbacks and reads of Kumi refs initialized with `0` or `""`. Optional GUIDs and positive IDs are allowed. |
| `boolean-conversion` | error | Unsupported global `Boolean` values and calls. `Number`, `String` and local names remain legal. |
| `stable-list` | warning | Fresh scalar membership used by keyed JSX lists. Constant lists and changing object payloads are excluded. |
| `hot-path-work` | warning | Repeated collection work in frequent events and frame tickers, table copies in reactive callbacks, and unused watch payloads. |

The automatic `kumi/hot-path-work` rule follows inline and file-local handlers on frequent `useEvent` and `tryUseEvent` subscriptions and on `createFrameTicker`. It checks copying spreads, array transformations such as `flatMap`, `Array.from/of`, and `Object.keys/values/entries/fromEntries`. It also checks spread copies in effects, direct clones returned by reactive getters and fresh watch payloads that neither callback nor comparator consumes.

Prefer direct iteration, reuse a scoped job for repeated work and preserve independent snapshots for mutable consumers. Use `node scripts/check-hot-path-work.mjs` to check invalid and valid examples in memory.

Use CSS variables, with pixel strings, for presentation sizes read from settings:

```tsx
<div className={styles.panel} cssVars={{ "--panel-width": followRef(() => String(settings.width) + "px") }} />
```

```css
.panel { width: var(--panel-width, 200px); }
```

Keep native frame anchors, protected input surfaces, measured viewport coordinates and forwarding components explicit.
The layout rule skips those cases, unknown spreads and mutable geometry. It does not infer a value's meaning from its variable name.
Dynamic settings versus client-coordinate origins cannot be decided safely from a generic number type; review these against the component's API.

Warnings are review prompts. A fresh array does not imply a full remount; stable keys can preserve rows.
Imperative pooled animation and native readouts are legitimate. Do not prohibit all `OnUpdate`, closures or allocations.
The Lua compiler already provides fresh classic `for (let ...)` iteration bindings.

Add project-specific rules under `project/` and register them locally. Add errors only for a proven application invariant.
For native operations without an equivalent SDK adapter, use a single-line disable with a concrete ownership/restore reason.
Avoid file-wide suppressions. Check both the invalid case and its nearest valid counterpart through ESLint before enabling a new error.

The SDK preset also supplies `kumi-lua/hot` (warning) and `kumi-lua/noalloc` (error) in typed projects. Mark a function with `/** @hot */` or `/** @noalloc */` to check local Lua allocation patterns. The compiler checks the same annotations. See `docs/rules.md` in the SDK repository.

### Read-only store fields

The compiler and typed ESLint rule `kumi-lua/readonly-store` reject direct `Object.assign` writes to read-only Kumi refs and store fields. Write the original ref in a store action. TypeScript checks public assignments and `$patch` keys. These checks do not add a read-only layer in Lua.
