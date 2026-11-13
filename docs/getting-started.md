# Start an addon project

A kumi application has an entry point, TSX views, and a host that mounts them. The core produces element trees and handles state and scheduling. In WoW, the host creates frames, binds settings, and updates the UI. A browser host uses its own renderer and can supply mock services.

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
    "jsxFactory": "UI.createElement",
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
      "@kumi/utils": ["./vendor/kumi/utils/index.ts"],
      "@kumi/wow": ["./vendor/kumi/wow/index.ts"],
      "@kumi/wow/contract": ["./vendor/kumi/wow/contract.ts"],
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

Import kumi as `UI` in TSX files so the JSX factory is in scope. Run `wow-api` before typechecking code that imports the WoW adapter. List the compiled entry files in your addon's `.toc`, with shared code loaded before its consumers. [Generate WoW types](../README.md#generate-wow-types)

Projects that inherit paths can extend `vendor/kumi/tsconfig.app.json` for the `@/` alias. In Vite, add
`viteProjectAliases()` from `vendor/kumi/builder/vite-project.mjs` to resolve the same alias to `src/`.

JavaScript hosts can set `jsx: "react-jsx"` and `jsxImportSource: "@kumi/core"` without importing a JSX factory in
each view. Configure the Vite JSX transform to use the same import source. For the Lua build, use the classic JSX
configuration above with the current TypeScriptToLua version.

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
