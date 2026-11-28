
# Changelog

## 0.4.0

- **Styles.** CSS custom properties are enabled by default. Components can combine style classes with `clsx`, size controls to their contents, and use native gradients and alpha image masks.
- **Rounded surfaces.** Rounded fills and borders share the physical pixel grid. An exact fill supplied by the host can also mask a CSS surface whose radius has no legacy Round texture.
- **Motion.** Reactive slides, velocity-preserving springs, and staggered reveals support reduced motion. Components can read the active reduced-motion preference.
- **Navigation.** Router links expose active state and preserve keyed navigation context.
- **WoW controls.** Secure macro actions, custom cooldown swipes, and short-click detection are available in JSX. Cooldown bindings keep observing after an empty value.
- **Cast identity.** `readUnitCast` preserves the client's optional GUID and cast-bar ID so event handlers can correlate updates and stops safely.
- **Lifecycle and compilation.** Protected input is restored even if its coordinator closes first. Native control mounts and the compiler protect the Lua 5.1 limit of 60 upvalues per closure.
- **Native frame replacements.** Module manifests can pair replacement views with stock frame disable and restore adapters. Kumi coordinates takeover, rollback and combat lockdown.
- **Combat HUDs.** Visual module views can opt in to live updates in combat. Kumi checks the mounted root's protection and keeps mount, disposal, and stock takeover behind combat lockdown.
- **Texture fills.** `setTextureFill` applies matching wrap modes and tile flags so patterns repeat beyond the first tile.

## 0.3.0

0.3.0 is a new start for the public API. Read the [guides](docs/) for the new way to build an addon.

- **Project.** `kumi.config.ts` describes the addon and Kumi writes every TOC from it. `kumi init` creates a module-based addon with a HUD panel, a window with pages, saved settings, a slash command and a plugin.
- **Stores.** One instance per store ID for the whole addon. Modules list their stores in `stores`, and store setup can `inject` services. `readonly`, `batch` and `$patch`. Persisted stores save to the addon's SavedVariables without a storage adapter, also per character.
- **Plugins.** Plugins in `kumi.config.ts` build as their own addons that players turn on or off; demand plugins load with `usePlugins().load(id)`.
- **UI.** Modules declare `views`, `window`, `pages` and `extensions`. `useWindow`, `<RouterView>` with page activation, `<Extensions>`, and the hooks `useEvent`, `useNow`, `useCombat`, `useSlashCommand`, `onCleanup`.
- **Styles.** `border-width`, `border-color`, per-side border properties and `border: none`.
- **Rules.** The SDK ships its ESLint preset in `eslint.mjs`.
- **Compiler.** Assignments and `++` used as statements, and conditionals whose first branch is never nil or false, compile without closures. `NaN` and the `Number` constants compile. The Lua tests run through the native compiler; TypeScriptToLua is gone.

### Migrating from 0.2

| 0.2 | 0.3 |
| --- | --- |
| A hand-written `<Name>.toc` | `addon` in `kumi.config.ts` |
| `build.lazyModules`, `prepareLazyModules`, `addonLazyModules` | `plugins` in `kumi.config.ts` with `load: "demand"`, and `usePlugins().load(id)` |
| A store factory provider and `useStore(scope)` | `stores: [useX]` in the module and `useX()` anywhere |
| `createStoreSnapshot` | refs with `readonly` and `batch` |
| `savedVariablesStorage({ ..., isReady })` in the addon | `persist: { pick }`; the storage comes from `addon.savedVariables` |
| Native panels and routers mounted in a service | `window` and `views` in the module, `useWindow()` |

## Unreleased · 0.2.0

- `kumi init` creates Kumi Demo, a native action bar for bag items, toys, and learned spells. The editor saves 1–10 slots, appearance, and reduced motion.
- Native builds support Kumi's automatic JSX runtime. The starter uses SCSS and includes ESLint, a TOC, and a walkthrough of its module, store, and secure HUD.

## 0.1.0

- First public `@overmvp/kumi` package with the TypeScript frontend and Rust Lua 5.1 compiler, the Kumi SDK, and a native TSX counter starter.
- The CLI generates WoW API types from a client export and can link a built addon folder on Windows.
