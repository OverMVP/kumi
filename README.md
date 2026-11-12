# kumi

kumi is a TypeScript and TSX toolkit for World of Warcraft addons. It provides a platform-independent UI runtime and a typed adapter for WoW Lua. Host applications choose their renderer, event transport, and packaging.

| Directory | Responsibility |
| --- | --- |
| [`src/`](src) | JSX, scoped reactivity, routines, themes, and route matching |
| [`wow/`](wow) | WoW API access, typed frames, and scoped event subscriptions |
| [`builder/`](builder) | Rust `kumi-pack` CLI and Blizzard documentation reader |

## Guides

- [Start an addon project](docs/getting-started.md) covers folder layout, TypeScriptToLua configuration, the host renderer, and the build hooks.
- [File-based routing](docs/routing.md) shows route groups, nested layouts, typed services, navigation, and cleanup.
- [Module dependencies](docs/modules.md) shows declarative `imports`, `exports`, and typed `context.services`.
- [Components and forms](docs/components.md) shows native WoW JSX, local and shared state, validation, transitions, and result pipelines.
- [Images and asset packaging](docs/assets.md) shows static image imports, TGA output, and browser preview integration.
- [Experimental TypeScript compiler](docs/compiler.md) documents the Rust Lua backend and supported syntax.
- [API reference](docs/api.md) covers elements and controls, reactive state, routines, themes, and the WoW adapter.

## Write a settings page

```tsx
import * as UI from "@kumi/core"

interface Settings {
    roleCheck: boolean
    pullSeconds: number
}

const { Toggle, Slider } = UI.fieldsFor<Settings>()

export function LeaderToolsPage() {
    return (
        <UI.SettingsPage.Root title="Leader tools" subtitle="Ready checks and pull timers">
            <UI.SettingsPage.Section key="group" title="Group">
                <Toggle field="roleCheck" label="Role check" default={true} />
                <Slider field="pullSeconds" label="Pull timer" min={1} max={60} default={10} />
            </UI.SettingsPage.Section>
        </UI.SettingsPage.Root>
    )
}
```

This component returns a typed tree. A host mounts the tree and connects the controls to its settings store. A browser preview can render the same tree with mock game services. [Elements and field types](src/elements.ts)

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

Configure `@kumi/core` to point to `src/index.ts`, `@kumi/wow` to `wow/index.ts`, and `@kumi/wow-generated` to the generated declarations. Compile game code with TypeScriptToLua. The declaration types describe Lua values and preserve multiple returns. APIs with secret values or combat restrictions still follow the client's rules.

Use `createEvents(subscribe)` to bind a host's event service. A subscription takes a runtime scope and is cancelled when that scope closes. Event names and payload positions come from the selected client's documentation.

See [CONTRIBUTING.md](CONTRIBUTING.md) for validation, commits, and release branches.
