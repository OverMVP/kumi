# Working on Kumi

Kumi is a TypeScript and TSX framework for World of Warcraft addons with its own TypeScript-to-Lua 5.1 compiler. This repository is the SDK: runtime packages, the compiler, the CLI and the starter template.

## Where things are

| Folder | Contents |
| --- | --- |
| `src/` | `@kumi/core`: elements, JSX runtime, reactivity, scheduler, modules and DI, module UI (`module-ui.ts`) |
| `state/` | `@kumi/state`: `defineStore`, persistence, `batch`, `inject` |
| `form/`, `router/`, `animation/` | `@kumi/form`, `@kumi/router` (file routes, `RouterView`), `@kumi/animation` |
| `wow/` | `@kumi/wow`: everything that touches the game: views, secure frames, events, SavedVariables, plugins, hooks |
| `builder/` | The compiler: `src/project-front.mjs` (TypeScript frontend), `src/compiler.rs` (Rust backend), CSS and style modules, the linker |
| `scripts/` | The `kumi` CLI and the build (`addon-build.mjs`) |
| `templates/addon/` | What `kumi init` creates |
| `tests/lua/` | Lua 5.1 fixtures compiled by the native compiler |
| `docs/` | User guides |

## Rules

- Portable code stays out of `wow/`; WoW calls, secret values and protected writes stay in `wow/`.
- SDK code compiles with Kumi's compiler. Loop over owned collections (`ownedArray`, `ownedMap`, or cast to `OwnedReadonlyArray`), no RegExp, no circular imports, destructure WoW multiple results directly. See `docs/rules.md`.
- The starter is the reference app. Keep it on public APIs only, following its layers: `api → services → model → ui/widgets`.
- Keep new mechanics reusable and public API additions focused on the capability they expose. Ask the maintainer when the public contract or its compatibility implications are unclear.
- For a Blizzard UI replacement, hide the displaced frame and unregister its events after the replacement succeeds. Scope changes to the replaced frames, defer protected writes through combat lockdown, and cover both visibility and the original event registrations in rollback. Use a target-specific restoration contract when the host cannot enumerate subscriptions.
- Document new mechanics and API changes in the relevant `docs/` guide, including an example when the change introduces a new way to use Kumi. Update the starter if it uses the API. Update the affected `AGENTS.md` or skill guide when contributor workflows change.
- Do not commit `build/`, `node_modules/`, credentials or game files.

## Checks

Run `npm run check`, `npm run test:unit` and `npm run test:lua -- --require-lua`. For Rust: `cargo fmt` and `cargo clippy`. For template or compiler changes, build a fresh project (see CONTRIBUTING.md). Open the game only when the maintainer asks.

## Skills

Task guides for agents are in `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex): adding a WoW adapter, changing the compiler, testing, checking the starter, releasing.
