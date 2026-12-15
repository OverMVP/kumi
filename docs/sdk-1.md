# Kumi 1.0 development candidate

The checkout carries the 1.0.0 version for local installation. Publishing, tagging and updating production projects remain separate decisions.

## Start here

1. [Create a starter](getting-started.md) and [configure it](configuration.md). With an unpublished checkout, run `npm pack` in the SDK and install the archive in the project as a development dependency.
2. [Understand ownership and updates](reactivity-and-hooks.md). Setup runs once per mounted component. Read changing values inside a binding or a tracked callback. Dispose a scope to retire its listeners and jobs.
3. [Compose native controls](components.md) and [style them](styling.md). The [public example](../examples/CombatParts.tsx) compiles against the installed package in `npm run check:starter`.
4. Read [WoW constraints](wow-api.md), [profiling](devtools.md) and [compiler decisions](compiler.md). For exact JSX types follow [IntrinsicProps and NativeProps](../src/elements.ts). For headless parts follow [kumi/ui](../ui/index.ts).
5. [Stores](stores.md), [plugins](plugins.md) and [modules](modules-and-services.md) own state. Keep styling, gameplay policy and user settings in the addon.

## Migrating from 0.10

- The starter accepts `kumi/ui` and `@kumi/ui`. Existing aliases work. Keep the SDK and its builder together. Run `npm run check` and rebuild every plugin after updating.
- For a static snapshot read `const initial = active.value` during setup and pass `initial`. For reactive output use `opacity={active.value ? 1 : 0.5}`. An existing explicit getter remains valid. Check [the precise expression subset](reactivity-and-hooks.md#bindings-in-jsx) before removing a getter.
- `actionBindings.icon(state)`, `count`, `label`, `cooldown` and `recharge` feed custom surfaces from the same action state as ActionButton. `actionBindings.key(command, keyText, enabled)` avoids resolving a hidden command. Special buttons can supply their own texture and timer sources. Omit unused parts.
- `useVirtualList({ items, enabled: () => open.value, rowHeight, visibleRows })` releases the items dependency when closed. While suspended, height is zero and `at` returns undefined. The same physical slots can be rebound after opening.
- Existing profiles require no SDK schema rewrite. New development snapshots can have a `work` field. Older snapshots can omit it.
- Public signatures are checked by `npm run check:api` against [the manifest](public-api.json). Regenerate with `node scripts/public-api.mjs --write` after inspecting intended changes. The manifest is a change detector. Runtime semantics, generated client declarations and types reachable only through other packages need independent tests. Deprecate public names with a replacement and a migration example before removal in a subsequent major version. Internal helpers, compiler records and generated names are implementation details.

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
