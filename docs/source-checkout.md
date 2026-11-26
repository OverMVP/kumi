# Working from a Kumi checkout

kumi is a TypeScript and TSX toolkit for World of Warcraft addons. It provides a platform-independent UI runtime and a typed adapter for WoW Lua. Host applications choose their renderer, event transport, and packaging.

## Create an addon

```sh
npx @overmvp/kumi init MyAddon
cd MyAddon
npm install
npm run check
npm run build
```

The starter includes TypeScript, TSX, ESLint, a Retail TOC and a native Lua 5.1 build. For the build, install Rust with Cargo and set `KUMI_WOW_DOCS` to an export for the targeted client. Run `npm run link -- "<WoW Retail>/Interface/AddOns"` to link the built addon into an existing AddOns directory.

[Build the Retail starter](getting-started.md#build-the-starter) to compile a reactive TSX counter into a standalone Lua addon.

| Directory | Responsibility |
| --- | --- |
| [`src/`](../src) | JSX primitives, automatic JSX runtime, reactivity, routines, and themes |
| [`state/`](../state) | `@kumi/state` reactive primitives and stores |
| [`form/`](../form) | `@kumi/form` typed fields and validation |
| [`validate/`](../validate) | `@kumi/validate` synchronous schemas for Lua and JavaScript |
| [`translate/`](../translate) | `@kumi/translate` optional application translation hook |
| [`router/`](../router) | `@kumi/router` matches and renders file-based routes in either host |
| [`motion/`](../motion) | `@kumi/motion` transitions and timing |
| [`animation/`](../animation) | `@kumi/animation` native animation specs, keyframe cycles, and presets |
| [`utils/`](../utils) | `@kumi/utils` text, number, and formatting helpers for Lua and the browser |
| [`wow/`](../wow) | WoW API access, typed frames, and scoped event subscriptions |
| [`builder/`](../builder) | Rust `kumi-pack` CLI and Blizzard documentation reader |

## Guides

- [Start an addon project](getting-started.md) covers the npm starter, the Kumi compiler, and addon output.
- [File-based routing](routing.md) shows route groups, nested layouts, typed services, navigation, and cleanup.
- [Module dependencies](modules.md) shows declarative `imports`, `exports`, and typed `context.services`.
- [Components and forms](components.md) shows native WoW JSX, local and shared state, validation, transitions, and result pipelines.
- [Native animations](animation.md) covers typed JSX refs, playback, reduced motion, and native animation groups.
- [Scoped native hooks](native-hooks.md) covers scope-owned post-hooks for native frame scripts and methods.
- [Scoped special windows](special-window.md) shows how a window manager routes Escape through a scope-owned native proxy.
- [Protected layout](protected-layout.md) covers scope-owned geometry and visibility updates after combat lockdown.
- [Images and asset packaging](assets.md) shows static image imports, TGA output, and browser preview integration.
- [Kumi Lua compiler](compiler.md) documents the Rust Lua backend and supported syntax.
- [API reference](api.md) covers elements and controls, reactive state, routines, themes, and the WoW adapter.
- [State and persistence](state.md) covers reactive stores and host-supplied storage.
- [Reactive text children](text-children.md) shows how text bindings track refs and computed values.
- [Form and store values](form-values.md) documents writable fields and patch behavior.

## Compose a view

```tsx
import { createElement } from "@kumi/core"

interface ReadyPanelProps {
    onReady: () => void
}

export function ReadyPanel({ onReady }: ReadyPanelProps) {
    return (
        <div width={220} height={74}>
            <span value="Group" anchor={{ point: "TOP", y: -8 }} />
            <button value="Ready check" width={144} height={26} anchor={{ point: "BOTTOM", y: 8 }} onClick={onReady} />
        </div>
    )
}
```

The same component can receive a real ready-check callback in WoW and a mock callback in a browser. The addon owns its settings page, field labels, and placement. [Component examples](components.md)

## Generate WoW types

Install Rust and Node.js. The CLI can read an export produced by the client or extract the documentation from the installed client with [CASCConsole](https://github.com/WoW-Tools/CASCExplorer/releases).

```powershell
cargo run --locked --manifest-path builder/Cargo.toml -- wow-api --docs "D:\WoW\BlizzardInterfaceCode"
# Or read the installed client. Supply the extractor path once per environment.
cargo run --locked --manifest-path builder/Cargo.toml -- wow-api --wow "D:\WoW" --extractor "D:\Tools\CASCConsole.exe"
npm ci
npm run check
```

The CLI reads the active build from `.build.info`. Its extraction cache is keyed by product, version, and build key. With an installed client, a new build triggers a new extraction. `--product` selects the client flavor, `--listfile` accepts a local FileDataID CSV, and `--dev` selects `.kumi/types` for output. CI can supply an exported snapshot through `--docs`. Generation verifies the source TOC before replacing a declaration. Add `--diff` to compare the new declarations with the ones already in the output folder.

To typecheck Kumi inside a host project, use the framework's tsconfig with your installed TypeScript. The config resolves generated WoW declarations from Kumi first, then from the host's `build/types` or `.kumi/types`.

## Run the Lua tests

Run `npm run test:lua` after generating the WoW declarations and installing the dev dependencies.
With no file arguments it checks reactive lists, scheduling and the Lua fixtures under `tests/lua/`.
Pass a path to run one fixture, for example `npm run test:lua -- tests/lua/animation.ts`.

The runner uses Lua 5.1 through Python with `lupa`, or a `lua5.1` or `luajit` executable on PATH.
Set `KUMI_PYLIBS` to the directory containing a local copy of `lupa` when needed.
Use `npm run test:lua -- --require-lua` to fail when a compatible runtime is unavailable.

## Use the adapter

```ts
import { api, createFrame, reveal } from "@kumi/wow"

const panel = createFrame("Frame")
const button = createFrame("Button", undefined, panel)
button.SetSize(112, 24)
button.SetScript("OnClick", (self, mouseButton) => {
    if (mouseButton === "LeftButton") self.Disable()
})

const [name] = api.UnitName("player")
const visibleName = reveal(name)
```

Pass `"BackdropTemplate"` to `createFrame` to get typed backdrop and border methods.

```ts
const card = createFrame("Frame", undefined, panel, "BackdropTemplate")
card.SetBackdrop({ bgFile: "Interface\\Buttons\\WHITE8X8" })
card.SetBackdropColor(0.08, 0.08, 0.10, 0.9)
```

Configure `@kumi/core` to point to `src/index.ts`, `@kumi/wow` to `wow/index.ts`, and `@kumi/wow-generated` to the generated declarations. See the [TypeScriptToLua compatibility guide](legacy-tstl.md) for the TSTL form of this setup. Use the [npm starter](getting-started.md) for a new project. The declaration types describe Lua values and preserve multiple returns. APIs with secret values or combat restrictions still follow the client's rules.

Use `createEvents(subscribe)` to bind a host's event service. A subscription takes a runtime scope and is cancelled when that scope closes. Event names and payload positions come from the selected client's documentation.

See [CONTRIBUTING.md](../CONTRIBUTING.md) for validation, commits, and release branches.
