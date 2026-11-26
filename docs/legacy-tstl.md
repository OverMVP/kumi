# TypeScriptToLua compatibility

The TypeScriptToLua workflow below is for existing integrations and compatibility fixtures. New projects use [Kumi's Lua compiler](getting-started.md).

A kumi application has an entry point, TSX views, and a host that mounts them. The core produces element trees and handles state and scheduling. In WoW, the host creates frames, binds settings, and updates the UI. A browser host uses its own renderer and can supply mock services.

## Build the starter

From the Kumi checkout, install its pinned Node dependencies and generate the client declarations with Rust. Use an exported copy of the Retail Blizzard UI documentation for `--docs`. [Other ways to generate WoW types](source-checkout.md#generate-wow-types)

```powershell
npm ci
cargo run --locked --manifest-path builder/Cargo.toml -- wow-api --docs "D:/WoW/BlizzardInterfaceCode"
npm run check
npm exec -- tstl -p tsconfig.starter.json
Copy-Item examples/starter/KumiStarter.toc build/starter/KumiStarter/
```

The output folder `build/starter/KumiStarter` contains `KumiStarter.toc` and `KumiStarter.lua`. Copy that folder into your Retail client's `_retail_/Interface/AddOns` directory, enable **Kumi Starter** on the AddOns list, and enter the world. The panel opens at the center of the screen. Reload the UI to reopen it after closing.

The TOC targets Retail 12.1.5. If you build for a different client version, generate the matching declarations and use that client's interface number in the TOC.

### Verify the starter in CI

Use Node.js 20 or newer with npm, a Rust toolchain with Cargo, and an exported Retail Blizzard UI documentation directory. Put Lua 5.1 or LuaJIT on PATH, or provide Python with `lupa.lua51`. The [Lua runner](source-checkout.md#run-the-lua-tests) also accepts a local Lupa library path.

```sh
npm run check:starter -- --docs "/path/to/BlizzardInterfaceCode"
```

The script runs `npm ci`, generates WoW types with locked Cargo dependencies, typechecks Kumi, compiles and assembles the starter, and requires the Lua fixtures to pass. Build artifacts stay under `build/`. CI supplies the export and interpreter. The check needs no WoW installation. A relative export path is resolved from the checkout.

For an existing checkout with its dependencies already installed, append `--skip-install`. The script labels that run as preinstalled.

## Check the framework copies

`npm run check` typechecks standalone Kumi and compares its tracked files with the vendored Kumi checkout when it finds a sibling `kumi-ui/kumi` directory. An outside contributor without that checkout sees `parity SKIPPED: peer not found` after typecheck. Set `KUMI_PARITY_PEER` to the other Kumi source directory if the checkouts live elsewhere. An explicit peer path must exist.

KumiUI Verify expects the standalone `kumi` checkout next to `kumi-ui`. If that checkout is unavailable, set `KUMI_PARITY_SKIP` to the reason. Verify prints the skip and its reason. The parity check compares tracked paths and Git-normalized content, including staged and working-tree edits. [Documented exceptions](../parity-allowlist.json)

## How the starter works

- [Counter.tsx](../examples/Counter.tsx) holds the click count in a local `ref`. It accepts the limit as a read-only ref and the close action as a callback. The label and disabled state update from `computed` values.
- [main.tsx](../examples/starter/main.tsx) creates a runtime with the WoW clock and error handler. It passes a render callback to `mountNative`, which runs component setup in a reactive scope and returns a `Result`. The close callback calls `dispose` from a successful mount.
- [tsconfig.starter.json](../tsconfig.starter.json) bundles the entry and its imports into one Lua 5.1 file. [KumiStarter.toc](../examples/starter/KumiStarter.toc) tells WoW which file to load.

Use named imports from `@kumi/state` for `ref` and `computed`. Pass refs directly to reactive props so the mounted view can subscribe. Use either `value` or [reactive text children](text-children.md) for labels. The starter uses `<span value={label} />` for the count and text children for static labels.

The native build uses TypeScriptToLua's classic JSX transform. The project config sets `jsx: "react"`, `jsxFactory: "createElement"`, and `jsxFragmentFactory: "Fragment"`. Import `createElement` from `@kumi/core` in TSX files and add the named `Fragment` import if you use `<></>`. The starter only needs the classic transform. Builds that use scoped JSX form descendants or deferred reactive lists also use Kumi's shared [JSX transform](../builder/jsx-lists.mjs). [More component examples](components.md)

## Suggested layout

```text
addon-project/
  tsconfig.json
  modules/
    core.module.json
    core.tsconfig.json
    settings.module.json
    settings.tsconfig.json
  scripts/
    build.mjs
  src/
    app/
      core.ts
      settings.ts
    modules/
      leader-tools/
        model/
          settings.ts
        ui/
          View.tsx
        wow/
          install.ts
    shared/
      styles/
  preview/
    routes/
      (settings)/
        layout.tsx
        leader-tools/
          page.tsx
  vendor/
    kumi/
```

Put state types and rules in `model/`, view composition and styling in `ui/`, and game integration in `wow/`. A feature's `<feature>.module.ts` declares imports, local providers, and public exports. Entry points bind host services and resolve the module through `createModuleContainer`. Split manifests by the addon or plugin that loads the compiled Lua. Route files are optional for a single screen. [Module dependencies](modules.md), [routing guide](routing.md)

## TypeScript and Lua

Install TypeScript and TypeScriptToLua in the host project. Add these options to its configuration.

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "jsx": "react",
    "jsxFactory": "createElement",
    "jsxFragmentFactory": "Fragment",
    "paths": {
      "@/*": ["./src/*"],
      "@kumi/core": ["./vendor/kumi/src/index.ts"],
      "@kumi/state": ["./vendor/kumi/state/index.ts"],
      "@kumi/form": ["./vendor/kumi/form/index.ts"],
      "@kumi/translate": ["./vendor/kumi/translate/index.ts"],
      "@kumi/validate": ["./vendor/kumi/validate/index.ts"],
      "@kumi/router": ["./vendor/kumi/router/index.ts"],
      "@kumi/core/*": ["./vendor/kumi/src/*"],
      "@kumi/motion": ["./vendor/kumi/motion/index.ts"],
      "@kumi/animation": ["./vendor/kumi/animation/index.ts"],
      "@kumi/utils": ["./vendor/kumi/utils/index.ts"],
      "@kumi/wow": ["./vendor/kumi/wow/index.ts"],
      "@kumi/wow/contract": ["./vendor/kumi/wow/contract.ts"],
      "@kumi/wow/events": ["./vendor/kumi/wow/events.ts"],
      "@kumi/wow-generated": ["./build/types/wow-api.d.ts"]
    }
  },
  "tstl": {
    "luaTarget": "5.1",
    "noImplicitSelf": true
  },
  "include": ["src/**/*.ts", "src/**/*.tsx", "vendor/kumi/src/jsx.d.ts"]
}
```

Import `createElement` from `@kumi/core` in TSX files and `Fragment` when using `<>…</>`. Run `wow-api` before typechecking code that imports the WoW adapter. List the compiled entry files in your addon's `.toc`, with shared code loaded before its consumers. [Generate WoW types](source-checkout.md#generate-wow-types)

The host defines its aliases in `compilerOptions.paths`. The starter inherits the smaller set it uses from Kumi's
`tsconfig.json`. To inherit just `@/`, extend `vendor/kumi/tsconfig.app.json`. Keep the `@/*` entry if you supply
your own `paths` map. In Vite, `viteProjectAliases()` from `vendor/kumi/builder/vite-project.mjs` maps `@/`
to `src/`. Configure the `@kumi/*` aliases your preview imports in Vite as well.

JavaScript hosts can set `jsx: "react-jsx"` and `jsxImportSource: "@kumi/core"` without importing a JSX factory in
each view. Configure the Vite JSX transform to use the same import source and resolve `@kumi/core/jsx-runtime`
and `@kumi/core/jsx-dev-runtime` to the files in `vendor/kumi/src/`. For the Lua build, use the classic JSX
configuration above with the current TypeScriptToLua version.

## Start a WoW addon

Compile an entry file and list its Lua output in the addon's TOC. Declare a root `@Module` in the entry and pass it to `startAddon` once. [Independent addon entry](../examples/addon-entry.ts)

```ts
import { api, startAddon } from "@kumi/wow"

const addon = startAddon(AppModule)
if (!addon.ok) api.geterrorhandler()(addon.reason)
```

Read `addon.value.activation.value` on a successful startup call. It is `undefined` until `PLAYER_LOGIN`, then holds the root exports or a failure. An addon loaded after login activates during the call. Deferred failures also reach `onError`, which defaults to the client error handler. Call `addon.value.dispose()` during teardown to release module scopes and native subscriptions. Disposing before login cancels activation.

An existing host can pass `{ phase: "immediate", modules, driver, prepare }`. Configure that container to fork from the root scope delivered to `prepare`. Startup reuses its resolved providers and bound dispatcher. Inject `addonRuntime` in a provider to use the runtime shared with the rest of the addon.

## Connect a view to the host

```ts
import { createRuntime, type Cancel, type Result, type RuntimeScope, type UIElement } from "@kumi/core"
import { clock, protect } from "@kumi/wow"

const runtime = createRuntime(clock, undefined, protect)

export function openView(view: UIElement, mount: (this: void, tree: UIElement, scope: RuntimeScope) => Cancel): Result<Cancel> {
    const scope = runtime.scope()
    const mounted = protect(() => mount(view, scope))
    if (!mounted.ok) {
        scope.dispose()
        return mounted
    }
    scope.onDispose(mounted.value)
    return { ok: true, value: () => { scope.dispose() } }
}
```

The host's `mount` creates controls from `tree.kind` and `tree.props`, then walks `tree.children`. It uses `scope` for bindings and returns a function that removes its frames. On success, call the function inside the result when the window closes. [UI element shapes](../src/elements.ts), [runtime scope](api.md#state-and-lifetimes)

## Build hooks

Run `kumi-pack` from the directory that contains `modules/` and `scripts/build.mjs`. The CLI generates WoW types, discovers module names from `*.module.json`, and calls `node scripts/build.mjs <module>` for each selected module. The host defines the contents of those manifests and implements compilation in its script. The CLI passes the resolved artifact directory in `KUMI_OUTPUT`.

| Option | Behavior |
| --- | --- |
| `build` | Build all discovered modules |
| `build <module>` | Build the named module |
| `--workspace <path>` | Set the root for generated declarations and build output |
| `--dev` | Write artifacts under `.kumi/` |
| `--check` | Forward `--check` to the host compiler to verify its output |
| `--lua-only` | Build without calling the packager |
| `--packager <script>` | Call the host's packaging script after a full build |

Ordinary builds write under `build/`. The packaging script can use the Lua bundles to assemble addon folders. [CLI implementation](../builder/src/main.rs)

### Generate bundle entries

For a plugin whose activation lives in the feature declaration, add an import to
`kumi.config.ts`:

```ts
export default {
    build: {
        imports: [{ bundle: "chat", mode: "plugin", entry: "module" }],
    },
}
```

Export a zero-argument `activate` function from `src/modules/chat/chat.module.ts`.
The CLI writes `build/entries/chat.ts` and `chat.json` beside it. Development builds
write both under `.kumi/entries/`. The JSON file records the source declaration, mode,
Lua output, and required addons from the TOC. The compiler reads the generated path
from `KUMI_BUNDLE_ENTRY`. Plugin and embedded builds use the same activation function.
The host packager owns TOC placement and supports embedded output only for plugins
whose manifest declares `embeddable: true`.
