# Migrating to the Kumi 1.0 development candidate

This guide describes the checkout. The version in the local package is 1.0.0. Follow the [archive installation](../README.md#quick-start) to try it alongside an existing 0.10 project.

## Start here

1. Keep a working build and a backup of your saved settings. Create a fresh starter in a separate directory and compare [configuration](configuration.md), TypeScript aliases and ESLint rules with your project.
2. Install the same SDK archive in the project you are upgrading. Keep the existing addon and database names. Run `npm run check` from the addon directory to find imports and bindings that need attention.
3. Rebuild the main addon and its plugins together. Specify `--target forever` or `--target retail` explicitly. [Check both output folders](getting-started.md#check-build-and-run) before changing any links.

## Migrating from 0.10

### Startup and ownership

The [starter entry](../templates/addon/src/app/main.ts) still calls `startAddon(AppModule, { theme })`. If your entry already looks like this, keep it. The SDK now owns the runtime, frame driver and root lifetime.

| If your old code used… | Move the behavior here |
| --- | --- |
| `addonRuntime` or a custom `frameDriver` for ordinary startup | Declare the [root module](project-structure.md#start-the-addon) and call `startAddon` once. The result exposes activation through `addon.value.activation` after the success check. |
| `mountNative` for an addon HUD | Register a component in the owning module’s `views`. The [target HUD](../README.md#target-health-hud) includes the module import and stylesheet. |
| `withReactiveScope` for event or timer setup | Register hooks inside a store or component setup. Use [frame jobs](runtime-performance.md#frame-jobs) for queued work. |
| `createStateStore` | Declare a [setup store](stores.md) with `defineStore`, register it in the module's `stores` and call the factory from consumers. Inspect the [greeting store](../templates/addon/src/modules/greeting/model/greeting.store.ts) for actions and persistence. |

A persistence migration depends on your previous keys and saved shape. Keep the store ID and field names when possible. Test a real 0.10 save, change one setting, reload and verify that unrelated fields survived. A successful type check cannot validate a player's existing data.

### Views and bindings

- The starter accepts `kumi/ui` and `@kumi/ui`. For an older project, compare its aliases against [tsconfig.json](../templates/addon/tsconfig.json) before changing imports.
- Use `opacity={active.value ? 1 : 0.5}` for a live native binding. Reading `const initial = active.value` during setup gives a snapshot. Existing getters remain valid. Check [the expression rules](reactivity-and-hooks.md#bindings-in-jsx) before simplifying them.
- Move parent-relative placement into [CSS anchors](styling.md#anchoring-a-hud). A native Y of -120 maps to CSS Y of 120px. Keep native frame relationships and protected input geometry in JSX.
- `actionBindings.icon(state)`, `count`, `label`, `cooldown` and `recharge` feed custom surfaces from the same action state as ActionButton. `actionBindings.key(command, keyText, enabled)` avoids resolving a hidden command. Special buttons can supply their own texture and timer sources. Omit unused parts.
- `useVirtualList({ items, enabled: () => open.value, rowHeight, visibleRows })` releases the items dependency when closed. While suspended, height is zero and `at` returns undefined. The same physical slots can be rebound after opening.
- Development trace snapshots can include a `work` field. Readers of older snapshots should allow it to be absent.

## SDK contributor checks

Public signatures are checked by `npm run check:api` against [the manifest](public-api.json). Regenerate with `node scripts/public-api.mjs --write` after inspecting intended changes. The manifest is a change detector. Runtime semantics, generated client declarations and types reachable only through other packages need independent tests. Deprecate public names with a replacement and a migration example before removal in a subsequent major version. Internal helpers, compiler records and generated names are implementation details.

## Client and ownership matrix

| Surface | Forever and Retail contract | Native boundary |
| --- | --- | --- |
| Frame, box, div, text, span, image, texture | Layout, visibility, pointer events where supported, themed classes and per-owner variables | Native ref or nodeRef as declared. Clear retained handles on undefined. A Texture is a region. |
| Statusbar, cooldown | Range and fill from bindings, native timers and optional countdown | Use duration objects or native setters for restricted readings. Cooldown has its own narrower props. |
| Button, secure actions, slot | Press handlers and explicitly declared secure input | Defer protected changes in combat. Keep hover policies and assignment rules in the addon. |
| Editbox, checkbox, slider, listbox | Controlled input, disabled state and callbacks | Cancel unfinished slider drafts on hide or disable. EditBox forwards focus, Enter and Escape. |
| Scrollview, virtual list and carousel | Stable slots, scrolling, wheel teardown and selection | Unbind old handles when reusing rows. Pass enabled to suspend hidden data sources. |
| Dialog, popover, tabs, select, tooltip | State and behavior are separate from artwork | Close on owner disposal. The caller owns focus policy for custom surfaces. |
| Units, aura lists, action buttons | Pass explicit owner, limits, filters, ordering and optional parts | Availability of individual Blizzard APIs depends on the client build. Use the generated declarations for that build. Native maps, protected Blizzard windows and special hover casting stay adapter or addon responsibilities. |

A display filter and a stack predicate are independent. For a known active aura call `matchesAuraStacks(rule, threshold, applications)`. The rule `any` needs no counter. For `equal` and `atLeast` an inaccessible count fails closed, and a readable zero indicates a single active aura. A restricted spell ID cannot be compared to select a custom aura. Delegate restricted lists and sorting to client-supported filters. Keep owner tokens, generation and personal filters separate. Do not copy secret readings to a cache or log.

## Validation and rollback

- Run `npm run check`, `npm run test:unit`, `npm run test:lua -- --require-lua` and `npm run test:performance`. Exercise clean project builds with `npm run check:starter -- --target forever` and `--target retail`.
- Test one unit and then a full group. Check equal-HP target replacement, owner removal, a zone change, an interrupted cast followed by a new cast, a hidden list and a profile change. Check X/R/E across party changes, the shaman Call and Recall buttons, a combat reload and recovery after combat. Inspect performance with and without tracing on identical profiles.
- Verify actual motion, secret restrictions, protected actions and frame time on the target client before publishing. The mock provides functional checks only.
- To roll back, restore the previous SDK and the compatible addon source together, reinstall the pinned dependencies and rebuild the full package with caching disabled. Restore the saved profile backup if the addon migrated its own data. Keep account data outside the build tree.
