# Working on Kumi

Kumi is a TypeScript and TSX framework for World of Warcraft addons with its own TypeScript-to-Lua 5.1 compiler. This repository is the SDK: runtime packages, the compiler, the CLI and the starter template.

## Where things are

| Folder | Contents |
| --- | --- |
| `src/` | `@kumi/core`: elements, JSX runtime, reactivity, scheduler, modules and DI, module UI (`module-ui.ts`) |
| `state/` | `@kumi/state`: `defineStore`, persistence, `batch`, `inject` |
| `form/`, `router/`, `animation/` | `@kumi/form`, `@kumi/router` (file routes, `RouterView`), `@kumi/animation` |
| `devtools/` | `@kumi/devtools`: the development-only frame, job and event recorder. Import it from `devEntry` only |
| `wow/` | `@kumi/wow`: everything that touches the game: views, secure frames, events, SavedVariables, plugins, hooks |
| `builder/` | The compiler: `src/project-front.mjs` (TypeScript frontend), `src/compiler.rs` (Rust backend), CSS and style modules, the linker |
| `scripts/` | The `kumi` CLI and the build (`addon-build.mjs`) |
| `templates/addon/` | What `kumi init` creates |
| `tests/lua/` | Lua 5.1 fixtures compiled by the native compiler |
| `docs/` | User guides |

## Rules

- Compile static interface structure once. When creating an instance, perform only the work that depends on that instance. Verify shared plans with independent owners and a generic fallback. See [static structure and ownership](docs/rules.md#static-structure-and-ownership).

- For frequently called functions, follow [the runtime guide](docs/runtime-performance.md) and [Lua allocation rules](docs/rules.md#lua-allocation-diagnostics). Use `/** @hot */` to highlight candidate costs and `/** @noalloc */` for a checked local invariant. Keep the compiler and ESLint on the same analysis. Check emitted Lua and exercise both a failing case and a valid neighbour.
- Create recurring jobs once per owner with `createFrameJob`. Retain only the latest pending inputs. Keep callbacks stable, forward varargs directly and release native listeners with their scope.
- Preserve sparse and mixed Lua keys during persistence. Stage changed fields before committing. Keep manually partitioned archives separate from active stores. For UI deltas, test unchanged input, invalidation and recovery after a failed or deferred write.

- Portable code stays out of `wow/`; WoW calls, secret values and protected writes stay in `wow/`.
- SDK code compiles with Kumi's compiler. Loop over owned collections (`ownedArray`, `ownedMap`, or cast to `OwnedReadonlyArray`), no RegExp, no circular imports, destructure WoW multiple results directly. See `docs/rules.md`.
- Use the existing `Result` for fallible operations. Forward failures through the owning runtime at UI and event boundaries with `scope.report(result)`. Avoid introducing `throw`.
- Use `batchResult` for batched store writes whose action returns `Result`. Gate `useNow` on the activity that needs the clock when its owner can stay mounted while idle.
- The starter is the reference app. Keep it on public APIs only, following its layers: `api → services → model → ui/widgets`.
- Keep new mechanics reusable and public API additions focused on the capability they expose. Ask the maintainer when the public contract or its compatibility implications are unclear.
- Define empty-export modules with `@Module({ … })` and `extends ModuleType`. Keep a named manifest and use `ModuleType<typeof metadata>` when the class exports typed services.
- Declare Blizzard UI takeovers in the module manifest with `replaces`. Each target-specific adapter must hide the displaced frame and unregister all its events, and restore its original visibility and event subscriptions, including unit filters. Keep shared event drivers intact when the module replaces only a visual frame. Kumi orders the callbacks around view mounting and combat lockdown.
- Use `combatUpdates: true` only for mounted, unprotected JSX views that update their own visuals. Secure actions, secure templates, native slots and mutations of protected game frames use the existing protected lifecycle. Replacement adapters still wait for combat to end.
- Use `secureUnit` on JSX buttons for native unit targeting and `secureUnitMenu` for the client's protected right-click menu. Let the visibility driver own the button's visibility and keep dynamic combat visuals outside its protected view.
- Use `mountAuraButton` in a native aura group's initializer. JSX paints the initial regions and closes its scope before Blizzard starts writing live icon, stack and duration data.
- Bind a prepared, callback-free native aura loop through `bindAuraShownAnimation` in the initializer. Let Blizzard start and stop the group. Rebuild the static regions outside combat when the authored appearance changes.
- Use `clearBeforeRebind: true` for an exact native aura slot on a mutable unit token. Prepare the slot outside combat and rebind the existing slot on owner change. Keep the owned host hidden when the slot cannot confirm the new owner.
- Use `openColorPicker` with `commitOnClose: true` for colors that recreate a native region tree. Keep swatch previews on addon-owned visuals.
- Pass an optional JSX cooldown to `regions.cooldown` for native duration swipes. Put labels in a passive JSX layer above it and let Blizzard own the cooldown.
- Retain static CSS image masks with the corresponding native-owned aura textures when the initialization scope closes.
- Use native aura group row breaks for layout that depends on visible icons. Apply flow layout settings outside combat. Use `setFlowWidth` for visual obstacles on mounted grouped displays and keep the last applied placement if the client rejects the write. Keep dynamic aura counts with Blizzard.
- Use native aura group sort methods for ordering. Apply `setGroupSort` outside combat and keep aura comparisons with Blizzard.
- Use frame hotkeys with `consume: true` for shortcuts that must suppress a matching game command. Keep the original propagation decision through the key release and stop listening during combat.
- Use the native `nameplateShowAll` candidate filter when a regular nameplate debuff lane coexists with Blizzard's crowd-control lane.
- Use the native aura countdown formatter for display changes. The `abbreviated` format shows whole seconds up to 59 and rounds minutes, hours and days up without reading protected durations.
- Use `nativeAuraFollower` on a nested, explicitly sized JSX frame that follows a native aura container. Apply the anchor with `anchorAuraFollower` outside combat and keep protected input surfaces and geometry observers outside the linked frame.
- Use `nativeRelativeLayout` on explicitly sized, addon-owned visuals anchored to a native nameplate. Keep native geometry reads, borrowed frames and protected controls out of this layout subtree.
- Use `attachNameplateVisual` for the marked root of an active `nativeRelativeLayout`. The client still owns the native carrier, its visibility and its click area.
- Use `createSecureGroupHeader` for native party and raid roster input. Configure and prewarm buttons outside combat. Read the resulting slot order to bind the addon's visuals to the same units as the secure buttons.
- Use `statusbar smooth` for native value interpolation and a reactive `resetKey` for source changes. Keep opaque range bindings stable between range events. Supply the app theme's `reduceMotion` policy so bars can stop interpolation.
- Use `setTextureFill` for repeating native fill textures so the sampling mode and tile flags agree.
- Paint square CSS fills and backgrounds directly to the frame edges. Explicit radius zero can select a host one-pixel outline. Align rounded outlines, fills and backgrounds with matching host pixel art. Use a radius mask on rounded backgrounds when the style leaves `mask-image` unset.
- Use `secureActionSlot` for action bar buttons and `secureActionPaging` with `onPage` for paged bars. Keep their icons and cooldowns in a separate `combatUpdates: true` view, and pass secret-capable cooldowns as `cooldownDuration` boxes.
- Use `useKeyCapture` for a full-screen quick keybind mode. It releases the keyboard on hide and in combat.
- Do not copy a scope with object spread: its methods are created on first use. Use `scopeWith(scope, overrides)`.
- Bind native properties with a shared apply function and a `target` (`bindValue(scope, value, apply, equals, validate, target)`) instead of a closure per element.
- Keep reactive hot paths free of per-update tables and closures. Measure changes to `src/reactivity.ts`, `src/scheduler.ts`, `src/bindings.ts` or `wow/view.ts` with `tests/lua/reactive-bench.ts`.
- Bind native JSX props with a getter (`width={() => size.value}`) or an inline `computed`, which the compiler lowers to a `derived` getter ref. Keep `computed` for a value several readers share.
- Use frame-scoped `useHotkeys` for passive UI shortcuts, `Bindings.xml` for player-assigned commands, and secure binding APIs for protected actions. Keep Escape on the shared dismissal stack.
- For `window.mount: "staged"`, keep the settings tree unprotected. `open()` acknowledges a cold request. Use `isOpening` for the loader and `isOpen` for visibility, and scope work so a discarded mount can release it.
- Wrap an unprotected `RouterView` in `Suspense` to stage later page mounts. Keep the window shell and initial window loader outside the boundary, and use the render slot for the routed content.
- For `window.suspendInCombat`, let the window host own the combat gate and route restoration. Close app-specific popups when `isOpen` turns false.
- For CSS scrolling, measure the default viewport from its containing box. The scroll layout owns the child width while native anchors settle.
- Keep Kumi UI JSX/CSS-first. Use adjacent CSS modules for flow, alignment, spacing, and visual sizing. Use CSS variables for settings-driven dimensions. Use `-kumi-anchor: top-right -8px 6px` for a parent-relative point. CSS Y grows downwards. Bind configurable points and offsets through CSS variables. Native anchors express client frame relationships and secure or native input geometry.
- Mount the default JSX scrollview's body through the view's initial stages. Publish its native ref after mounting its children.
- Enable native wheel motion with the theme's `smoothScroll` or the `scrollview` `smooth` prop. Use `createScrollMotion` for custom clipped scroll regions and `setScrollOffset` for direct position changes.
- Document new mechanics and API changes in the relevant `docs/` guide, including an example when the change introduces a new way to use Kumi. Update the starter if it uses the API. Update the affected `AGENTS.md` or skill guide when contributor workflows change.
- A ref compares by identity. Keep native frames, regions and other objects in `ref` or `shallowRef`. Give a list or a record that a source rebuilds on every change a content comparison with `deepRef`, `structuralEquals`, `followRef(read, { equals })` or `computed(read, { equals })`, so a reactive keyed `.map` does not run again, and mount its rows again, for nothing. Read no ref while a component is set up inside a keyed `.map`: tell a ref from other values with `isRef`, not `"value" in x`.
- Cut a frame job that can run for several milliseconds into tasks with `createFramePass`, so it yields to the frame budget.
- Keep reactive list membership in the list source. Bind reactive field values and slider bounds at the control. `kumi check` reports eager reads that make a keyed row rerender or tie its identity to a changing field.
- New addon projects use pinned Prettier through `npm run format` and `npm run format:check`. Pass `formatting: false` to `kumiRules` so its legacy layout rules do not compete with Prettier; semantic rules stay enabled. Existing projects keep the default ESLint layout rules until migrating. A local `.prettierrc.json` enables the read-only formatting gate in `kumi check`. Use `kumi check --fix` to apply Prettier before diagnostics and linting.
- Keep secure-only FrameXML events out of the generated subscription map. Reject known secure-only registrations before native dispatch. The client can emit an addon-forbidden event even when Lua catches the error.
- Do not commit `build/`, `node_modules/`, credentials or game files.
- Merge work branches into local `develop` after review. The maintainer pushes `develop`. Release through a `develop` → `main` pull request, then merge `main` back into local `develop`. Follow the [release workflow](CONTRIBUTING.md#release-an-sdk-version) to verify the npm archive, GitHub refs and affected addons.

## Checks

Run `npm run check`, `npm run test:unit` and `npm run test:lua -- --require-lua`. For Rust: `cargo fmt` and `cargo clippy`. For template or compiler changes, build a fresh project (see CONTRIBUTING.md). Open the game only when the maintainer asks.

## Skills

Task guides for agents are in `.agents/skills/`: adding a WoW adapter, changing the compiler, testing, checking the starter, releasing, and a strict review (`/kumi-review` for a change, `/kumi-review session` for a dedicated reviewer). It is the only skills folder. `kumi-review` is a copy of `templates/addon/.agents/skills/kumi-review`: change the template copy, copy it over, and add new failure cases to its `references/cases.md`. A review reports a finding only with a realistic trigger: it tries to refute each candidate first and drops failures that only generated, property-test style inputs reach. `tests/review-skill.test.mjs` checks that the copies match. For Claude Code, `.claude/skills` is a local link to it that stays out of git: `New-Item -ItemType Junction -Path .claude\skills -Target .agents\skills` (PowerShell) or `ln -s ../.agents/skills .claude/skills`.
