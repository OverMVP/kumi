# __ADDON_NAME__

Use `npm run build -- --target forever --mode dev` for local work. `src/app/main.dev.ts` imports the shared entry and is the place for development tools. Release builds start directly at `src/app/main.ts`.

A World of Warcraft addon built with [Kumi](https://github.com/OverMVP/kumi): TypeScript and TSX, compiled to Lua.

The HUD and Home share the greeting store. In `src/modules/greeting/ui/GreetingCard.tsx`, both cards reuse the same fade description while each owns its playback.

## Reactive UI

Start in `src/modules/greeting/widgets/GreetingHud.tsx`. The HUD gets live fields from `storeToRefs(greeting)`. Pass an existing ref directly to a binding, as in `shown={showHud}`. For a calculation, declare a named `computed` before the JSX.

```tsx
const { opacity, showHud } = storeToRefs(greeting);
const hudOpacity = computed(() => opacity.value / 100);
```

Inside setup, `hudOpacity.value` is a number. The component passes `opacity={hudOpacity}` so the binding stays live. The greeting card uses `watch(props.waves, ...)` to replay its animation only when the count changes.

Create `computed` and `watch` during setup. In a timer or event handler, update an existing ref instead.

## Commands

Set `KUMI_WOW_DOCS` to the folder containing your WoW API documentation export. Choose the command for your shell and adjust the path.

| Shell | Example |
| --- | --- |
| Windows · PowerShell | `$env:KUMI_WOW_DOCS = "D:/WoW/BlizzardInterfaceCode"` |
| macOS · zsh or Bash | `export KUMI_WOW_DOCS="$HOME/WoW/BlizzardInterfaceCode"` |

Run these commands from the addon directory. Use `--target retail` for Retail.

```sh
npm install
npm run check
npm run build -- --target forever
```

Link the build once to your client's existing `Interface/AddOns` folder. Adjust the installation path and use `_retail_` for Retail. After each rebuild, type `/reload` in the game.

| Platform | Example command for Forever |
| --- | --- |
| Windows | `npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"` |
| macOS | `npm run link -- "/Applications/World of Warcraft/_forever_/Interface/AddOns"` |

Use `npm run format` to format source files and `npm run format:check` to check them without writing.

Prettier is pinned locally. `.prettierrc.json` uses four spaces, double quotes, a 120-column target and LF line endings. `.prettierignore` excludes generated output and design/docs. VS Code settings enable formatting on save for supported code files. ESLint keeps semantic rules; Prettier owns layout. `kumi check` also runs the read-only formatting gate when `.prettierrc.json` is present.

In the game, type `/__ADDON_SLASH__` to open the window.

## What is inside

```text
kumi.config.ts            Addon name, title, SavedVariables and plugins
config/eslint/            Editable typed project rules, registry and tooling typecheck
src/app/                  Startup, the root module, the window and its pages
src/modules/greeting/     A feature with every layer:
    api/                    WoW calls
    services/               logic
    model/                  the store, saved in SavedVariables
    ui/, widgets/           components, the HUD panel, the settings form
    greeting.module.ts      the feature's public API
src/modules/playtime/     A plugin: its own addon, turned on or off in the Plugins page
src/shared/               Reusable controls, tokens and helpers
```

Code in a feature depends in one direction: `ui/widgets → model → services → api → WoW`. `npm run check` enforces it.

## Common tasks

| Task | Where |
| --- | --- |
| Change a text or a rule | `services/` |
| Add saved state | the feature's store in `model/`, add the field to `persist.pick` |
| Format a count | Import `formatCount` from `@kumi/utils` and supply the noun forms for the current locale. |
| Add a control | `src/shared/ui`, then use it in a widget |
| Add a window page | `src/app/routes/(window)/<name>/page.tsx`, rendering a widget |
| Add a panel on screen | Register a component from `ui/` in the module's `views`. Use `widgets/` for panels composed of several feature components. |
| Add a plugin | a module under `src/modules`, listed in `plugins` in `kumi.config.ts` |

## Learn more

- [Project and Lua allocation rules](config/eslint/README.md). Run `node scripts/check-hot-path-work.mjs` to exercise the typed ESLint checks locally.

- [Kumi guides](https://github.com/OverMVP/kumi/tree/main/docs)
- `AGENTS.md` and `.agents/skills/` for AI coding agents
