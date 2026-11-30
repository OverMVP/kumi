
# Changelog

## 0.6.0

- **Routed views.** Wrap a route in `Suspense` to stage the first mount, show a fallback for at least `minLoadingTime`, and revisit cached pages without replaying the loader. Scroll viewports stage their contents and support smooth wheel scrolling.
- **Reactive runtime and Lua compiler.** Cached computations skip downstream work when their result stays the same. Route deactivation cleans up subscriptions installed by `onActivated`. `batchResult` batches work that returns a result, and `useNow` can pause while inactive. The compiler emits fewer closures for guarded expressions and argument forwarding.
- **Native aura displays.** Aura groups support configurable sorting and row breaks, in-place flow width updates, native cooldown swipes, and the nameplate crowd-control filter. Aura textures keep their masks and retain a fallback tint if the client rejects a dispel tint.
- **WoW input and visuals.** Secure JSX unit buttons can opt into native outgoing pings. The native dispatcher preflights secure-only events, and `tryUseEvent` returns subscription failures as a `Result`. Status bars support vertical fill, health text can be rendered into one font string, and existing textures can be painted with a native atlas.
- **Layout and input fixes.** Native visuals can lay out under restricted anchors without reading the host's geometry. Frame-scoped hotkeys can consume matched input. Rounded and square CSS surfaces preserve their edges on the physical pixel grid. Single-line text layouts use the live font region's intrinsic width and round up to preserve glyphs.
- **Native HUD hosts.** `attachNameplateVisual` attaches an addon-owned `nativeRelativeLayout` to a Blizzard nameplate carrier. `createSecureGroupHeader` exposes Blizzard's secure party and raid roster order so visuals and click targets can follow the same units in combat.
- **JSX checks and formatting.** `kumi check` reports eager reads inside keyed JSX rows and changing values used as row keys. The ESLint preset formats addon TypeScript and TSX, and new projects include `npm run format`.
- **Live controls.** Native sliders update reactive bounds in place. `useCombat` shares the underlying combat event subscriptions across consumers in an addon.

## 0.5.0

- **Module declarations.** `ModuleMetadata` describes required and optional fields. Modules with no public service exports can use `@Module({ … })` directly and extend `ModuleType` without a type argument. Modules with typed exports still use `ModuleType<typeof metadata>`.
- **UI lifecycle.** Settings windows can stage their first mount across frames and suspend in combat. CSS scroll viewports retain their measured content width. Square CSS surfaces and thin borders stay opaque.
- **Native input.** JSX secure unit buttons can target units and open their native right-click menu. Frame-scoped hotkeys and player-assigned binding commands use the native input lifecycle. Range inputs can cancel an unfinished pointer adjustment on hide or disable.
- **Unit displays.** Status bars can smooth native updates and snap when their input changes. Aura containers can mount JSX regions, change flow settings in place, prioritize and cap their groups, and display abbreviated countdowns. A render frame such as a cast bar can follow native aura bounds. The WoW API includes the incoming resurrection status.
- **Reusable hooks.** `useScreenSize` and `useFramePixel` track display geometry. `useAnimationWhile` runs decorative motion only while active and respects Reduce Motion. `formatClock` in `@kumi/utils` formats elapsed time with hours when needed.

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
