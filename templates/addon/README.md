# __ADDON_NAME__

Use `npm run build -- --target forever --mode dev` for local work. `src/app/main.dev.ts` imports the shared entry and is the place for development tools. Release builds start directly at `src/app/main.ts`.

A World of Warcraft addon built with [Kumi](https://github.com/OverMVP/kumi): TypeScript and TSX, compiled to Lua.

## Commands

```powershell
npm install
npm run format                     # format TS/TSX, CSS/SCSS, JSON and tooling
npm run format:check               # check formatting without writing
npm run check                      # types, styles, routes, project rules and formatting
npm run build -- --target forever  # or --target retail
npm run link -- "D:/Games/World of Warcraft/_forever_/Interface/AddOns"
```

`check` and `build` need the WoW API documentation export in `KUMI_WOW_DOCS`. Link once; after that `npm run build` and `/reload` in the game.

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
| Add a control | `src/shared/ui`, then use it in a widget |
| Add a window page | `src/app/routes/(window)/<name>/page.tsx`, rendering a widget |
| Add a panel on screen | a widget, listed in the module's `views` |
| Add a plugin | a module under `src/modules`, listed in `plugins` in `kumi.config.ts` |

## Learn more

- [Project and Lua allocation rules](config/eslint/README.md). Run `node scripts/check-hot-path-work.mjs` to exercise the typed ESLint checks locally.

- [Kumi guides](https://github.com/OverMVP/kumi/tree/main/docs)
- `AGENTS.md` and `.agents/skills/` for AI coding agents
