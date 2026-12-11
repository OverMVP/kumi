# Configuration and CLI

## kumi.config.ts

```ts
import type { KumiConfig } from "@overmvp/kumi/config";

export default {
    addon: {
        name: "MyAddon",                       // folder and TOC name
        title: "My Addon",                     // shown in the addon list
        notes: "What the addon does",
        author: "Me",
        version: "1.0.0",
        icon: "Assets/Art/Icon.tga",           // a texture inside the addon
        interface: { retail: 120105, forever: 16001 },
        savedVariables: "MyAddonDB",           // account-wide saved stores
        savedVariablesPerCharacter: "MyAddonCharDB",
        optionalDependencies: ["BugSack"],
    },
    plugins: {
        playtime: { module: "src/modules/playtime/playtime.module.ts", title: "Playtime" },
    },
    pluginState: "account",
    devEntry: "src/app/main.dev.ts",
} satisfies KumiConfig;
```

Kumi writes every TOC from this file. A project has no hand-written TOC.

Only `addon.name` and `addon.title` are required. `interface` defaults to Kumi's current numbers for each client. See [Plugins](plugins.md) for the plugin fields.

## Commands

| Command | What it does |
| --- | --- |
| `kumi init <Name>` | Creates a new project in the folder `<Name>`. |
| `npm run check` | Generates WoW types, style classes, routes and plugin types, then runs TypeScript, reactive JSX checks, configured Prettier formatting checks and semantic ESLint rules. |
| `npm run typecheck` | Generates types and runs TypeScript only. |
| `npm run format` | Runs the project's pinned Prettier over TS/TSX, CSS/SCSS, JSON and tooling, respecting `.prettierignore`. Run from the addon root. |
| `npm run format:check` | Checks the same formatting without writing. |
| `npm run build -- --target retail` | Compiles to Lua into `build/addons`. `--target forever` builds for WoW Forever. `--toc 120105` sets the interface number. |
| `npm run link -- <AddOns folder>` | Links every built folder into the game's AddOns folder, once. It also removes links to plugins you deleted. |

A build that fails leaves the previous build untouched.

### Development entry

`kumi build --mode dev` compiles the TypeScript or TSX file configured in `devEntry`. Put that file under `src/`. It can import `src/app/main.ts` to reuse startup and then register development-only features. Keep imports of those features on the development side of the entry point. `@kumi/devtools` is one: see [Development tools](devtools.md).

`kumi build --mode release` and `kumi build` start from `src/app/main.ts`. Modules reachable only from `devEntry` are absent from the release Lua bundle. Both modes use the same output folders and addon identity.

## Environment

| Variable | Use |
| --- | --- |
| `KUMI_WOW_DOCS` | The folder of Blizzard's API documentation export. Needed to generate WoW types. |
| `KUMI_WOW_INSTALL`, `KUMI_WOW_EXTRACTOR` | Instead of an export: the game folder and a CASC extractor to read the documentation from the installed client. |

## Generated files

Everything under `build/` is generated. Do not edit it and do not commit it.

- `build/types/wow-api.d.ts`: the WoW API types.
- `build/styles/`: typed classes of your stylesheets.
- `build/routes/`: the router for `src/app/routes`.
- `build/kumi/`: plugin entries and plugin types.
- `build/addons/`: the addon folders to load in the game.
