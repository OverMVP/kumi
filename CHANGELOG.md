# Changelog

## 1.11.0

- Share one frame budget across related aura lists with `useAuraPreparation` from `@kumi/wow`. Pass the group to `useAuraListProfile` or to a standalone `useAuraList`. Kumi pauses native construction during combat, resumes on unlock and cancels pending steps when a list unmounts. Existing lists keep their current timing unless they opt in.
- `requestPhysicalBagSort` now checks bags and the character bank without building inventory snapshots. It still returns a failure if an item is locked or the client cannot confirm its state.

## 1.10.0

- Set the duration of smooth wheel scrolling across your addon with `configureAnimations({ scrollDuration: () => 0.2 })`. The duration is in seconds and defaults to 0.14. Changes apply on the next wheel input. Set it to zero for instant scrolling. Reduced motion still takes precedence.
- Fixed scrolling in scaled windows. The mouse wheel now reaches the last row in smaller windows and stops at the end of the list in larger ones.

## 1.9.2

- Fixed missing micro menu and bag buttons after a UI reload in combat. Each toolbar can now restore its native buttons as soon as the client allows the whole row to move.
- Restored toolbar placement when Blizzard reapplies its layout during login. Protected buttons keep their original click handlers and wait until combat ends. Custom layouts keep their existing behavior.

## 1.9.1

- Fixed green rectangles on WoW Forever when compressing transparent effects. For PNGs with up to 256 distinct RGB colors, `--target forever` now writes lossless TGA and preserves the alpha channel. Larger palettes still use BC1 or BC3. Retail keeps its existing texture formats.
- Cached builds now use the texture format for the selected client, including when switching between Retail and Forever. Existing `textureCompression` patterns continue to work.

## 1.9.0

- Declare modules with plain classes and omit empty `providers` and `exports`. Keep `ModuleType<typeof metadata>` when exporting typed services. Existing module subclasses still work.
- Register file and module pages in `RouteRegistry` to type-check navigation, links and the initial window page. Projects without a registry can still navigate by string.
- Select imported PNG artwork with `textureCompression` in `kumi.config.ts` to emit smaller BLP2 textures in dev and release. Up to 256 RGB colors and the alpha channel are stored exactly. Larger palettes use lossy block compression. Resolution and animation grids stay unchanged.
- CSS rounded corners and outlines now ship with the addon automatically. Custom texture resolvers remain available.
- Fixed staged window and list callbacks sharing the last node, and kept the current page visible while the next page mounts.

## 1.8.0

- Bind a passive JSX status bar to a native aura button with `applications` and `regions.applications`. WoW drives the fill even when Lua cannot read the stack count.
- Set `count: { minimum: 4 }` in `mountAuraButton` to show a stack label starting at four applications. If the client cannot install the formatter, the label stays blank.

## 1.7.1

- Fixed a reactive scope error when closing or switching views with a cast bar. Detaching the timer and other cast bar elements no longer reads disposed values. Reattaching the timer still respects its current visibility setting.

## 1.7.0

### Breaking changes and migration from 1.6.0

- Computed refs no longer expose `.result`. Read ordinary values through `.value` and pass refs directly to bindings.
- Replace `computedResult(read)` with `computed(read)` when the getter returns a `Result<T>`. Check `.value.ok` before using the payload. For unexpected failures, see [error handling and migration](docs/reactivity-and-hooks.md).

### Error handling

- Represent expected failures with `Either<Reason, Value>`, `left(reason)` and `ok(value)`. Use `protectResult` from `@kumi/wow` to protect an operation that already returns a result without nesting it.
- Register `onErrorCaptured` during setup to handle failures in reactive updates and scoped jobs. Unhandled failures propagate to the owning module's `onError` and then the addon. Return `false` to stop propagation.
- A failed watcher can recover on the next change without blocking updates in sibling scopes, including in standalone runtimes.

## 1.6.0

### Breaking changes and migration from 1.5.0

- `computed(read).value` now returns the plain value. `watch(computedRef, callback)` passes that value to the callback. Use `.result` for checked reads and `watch(() => total.result, callback)` to observe failures. Use `computedResult` when the getter itself returns a `Result`.
- `derived` and `followRef` are internal. Pass existing refs directly to JSX. Use `computed` for projections and `watch` for synchronization. Create them in setup or an owned render callback.
- `readonly(ref)` preserves ref identity. The public write restriction is enforced at build time. Store patches reject extra keys on variables and spreads.

### Runtime and compiler

- Ordinary computed reads, store fields and bindings share cached values without allocating a success table on every change. Watchers share a runner and keep the previous value on the scheduler node.
- The Lua compiler emits local result and error pairs when all calls and reads are known. Exported results and values passed to other code keep their object shape.
- Native JSX bindings track eligible scalar store fields. Single-use scalar projections can use a lightweight getter. Store refs keep their original Lua tables.
- `useNow` accepts a boolean ref as its gate. Image sizing, scrolling and native texture updates create fewer temporary objects.

### Starter and documentation

- Updated the starter, README examples, guides and review checklist for the new reactivity API. The starter check now covers the opening README examples as well as the target HUD.

## 1.5.0

- Pass a ref directly to `watch(source, callback)`. Getters still work for projections and dynamic dependencies. Watching a computed ref delivers its full `Result`.
- `followRef` now reads its getter once during ordinary setup. Deferred stores still take a snapshot before hydration and subscribe afterward.
- The Lua emitter shares more helpers and reduces repeated work in guarded calls and indexed array pushes.
- Dressing scenes support full-length scale, vertical placement and synchronized zoom. Unprotected addon-owned previews can open in combat.
- Migration note for JSX authors. Remove unused `ariaLabel` props on buttons and checkboxes. Use visible labels for these native controls.
- Fixed formatting in the component guide so the starter can check the README examples on both clients.

## 1.4.2

- The addon starter review checklist now covers hook placement, type-only files, reusable formatting helpers, boolean names and service ownership across modules. No SDK runtime changes.

## 1.4.1

- Choose `character` or `account` when calling `usePlugins().setEnabled()`. Omitting the scope keeps the manifest default. Character-only changes now fail safely if the player name is unavailable.

## 1.4.0

- Keep rows mounted when values change with `useKeyedRows`. Recycle only the slots leaving the visible range with `useRollingRows`.
- Give a native button a fixed-size `slot` while keeping Blizzard artwork, counters and input handlers.
- Check auction throttling and item readiness, send manual searches and request more results with five new `@kumi/wow` helpers.
- Use integer CSS border radii from 0 to 70 px, including live CSS variables. Supply masks for the positive radii your addon uses.

## 1.3.0

- Reuse one refresh callback for multiple WoW events with `useEvents`. Check chat access and addon sends with `isChatMessagingLocked` and `isAddonChatRestricted`, and handle upcoming restrictions with `chatRestrictionChange`.
- Move one player model between preview windows with `createDressingScene`. Bag input pools can handle dress-up clicks through `onPreview`.
- Control hover independently of clicks with `propagateMotion`. Dialog overlays and popovers now block hover on underlying frames by default.
- Prepare item tooltip rows before native measurement with `observeItemTooltipRows`. Show two-column prices, opt into equipment comparisons and refresh visible bag annotations on modifier changes with `refreshBagItemTooltip`.
- Preview auction prices during paging with `readAuctionPricePreview`. Price lookups exclude other item variants and keep individual buyouts separate from available stock.
- Read FPS, latency and map art layers, split copper amounts and format English and Russian counters with `formatCount`. Cached bag details include item quality when available.
- Add optional Forever API types for group finder queries, talent groups, unit tooltips, quest items and achievements.

## 1.2.2

- Compose pooled nameplates with `Nameplates.Root`, `Plate`, `Health`, `Name`, `Cast`, `Auras` and `Custom`. The SDK registers each visual with its driver and waits for the replacement to appear before hiding the stock plate.
- Pooled nameplates bind directly to each slot's data. Replacing an owner releases the previous bindings, even when the new slot has the same index.

## 1.2.1

- Retail builds default to interface 120107 for WoW 12.1.7. Forever stays on 16001. Explicit interface settings still take precedence.
- The quick start creates the demo with the latest stable SDK and pins that version in the new addon.
- Starter review guides work across editors and project workflows. The in-memory ESLint checks now exercise their examples under CI.
- Public API checks produce the same namespace digest across checkout paths. GitHub Actions verifies the SDK, Lua fixtures and both starter targets.

## 1.2.0

- Added headless `Toolbar.Root`, `Toolbar.Group`, `Toolbar.Item` and `measureToolbar` for horizontal and vertical layouts.
- Charts support smooth trends, textured strokes, independent area opacity and markers that track the last sample.
- Added `combatMount` for unprotected visual views that need to appear after a reload in combat.
- Native tooltips support reactive theme colors and equipment variants by level and suffix when an exact link is unavailable.
- Native window skins support a fixed text height while retaining the original font flags and text color.
- The compiler folds private constant records into disjoint spreads and replaces eligible local records with direct reads. One computed field can reuse the original Lua local. Allocation diagnostics account for both optimizations.
- The ESLint rule `kumi-lua/function-size` reports functions with 250 or more lines of code. Blank lines and comments are excluded.

## 1.1.0

- Frame-scoped `useHotkeys` accepts `MOUSEWHEELUP` and `MOUSEWHEELDOWN` chords on the hovered frame without changing key bindings.
- Added `secureCommandShortcut()` to bind a native command temporarily and release it on combat entry.
- Fixed percentage insets while an absolute layout is waiting for its parent size.
- Typed the optional Forever skill line rank and bonuses on `api.C_SkillInfo`.
- Added headless `Chart` and `PieChart` parts in `kumi/ui` with `useChart` and `usePieChart`. Stroke, fill and sectors react to size and data changes. Use `gapBefore` to skip missing intervals and `Chart.Point` to anchor custom markers.
- Added `useChartScale` to `kumi/ui` for line, area and marker layers that share axes across different sample times and value ranges.
- Added `readInboxSales()` for final seller invoices with attached funds. The optional mailbox index identifies a slot in the current snapshot.
- Added scoped `hookSecureNamespace()` observation and `readBagItemLocation()` for verified container slots.
- Added `readAuctionBuyouts()` to read complete commodity and item search results in copper per unit without sending queries. Exact totals, buyout IDs and ownership evidence are included when available.
- Added `readLootWindowItems()` to capture loot sources, `readLootReceipt()` to recognize localized personal loot messages and `savedVariablesStorage().readEntry()` to load a single archived entry.

## 1.0.2

- Action buttons now show 0 when an item runs out. Spells without stacks keep an empty counter, and spells with charges retain the count supplied by the client.

## 1.0.1

- Model hooks can capture services with `inject()` during module UI setup. Views, module pages and extensions resolve their own providers. File routes use the window module. See [the working example](docs/modules-and-services.md#use-a-service-in-a-model-hook).
- The starter checks direct injection in UI and widgets. Existing projects can copy the updated `config/eslint/architecture/module-boundaries.rule.ts` from the starter.
- The [search guide](docs/search.md) opens a page with `Link` and marks individual fields on selection.
- The [allocation guide](docs/rules.md#lua-allocation-diagnostics) and closure warning distinguish callback inlining from allocating a result table.

## 1.0.0

### Upgrading from 0.10

- **Breaking changes.** Use `defineStore` in place of `createStateStore`. Start an addon with `startAddon` and register HUD components in module `views`. The SDK owns the runtime and frame driver. See the [migration guide](docs/sdk-1.md) for existing projects and saved data.
- **Compiler and layout.** The compiler lowers supported reactive JSX expressions, shares static layout work and checks allocations in hot paths. CSS modules support grid, container queries and parent-relative positioning with `-kumi-anchor`.
- **Settings.** Use `@kumi/search` for routes and fields, connect forms to stores and build controls from the headless parts in `kumi/ui`. A minimap launcher can open a settings page without a separate frame controller.
- **Documentation.** Follow [one addon in nine chapters](docs/course.md), from a checkbox to a raid grid and a plugin. Generate the searchable [SDK reference](docs/reference.md) with `npm run docs:api` in the SDK checkout.

The npm package includes TypeScript for style compilation during project creation. The archive omits compiler unit tests. Run them from the SDK checkout with `npm run test:unit`.

### HUD and runtime

- **Reactive meter readings.** `createMeterSource` separates availability, amount, range and tint without replacing the reading on a value change.

- **Movement and resizing.** `useMove`, `useDragDrop` and `useResize` separate a preview from the final write.

- **Tabs and dialogs.** `useTabs` pairs each trigger with a controlled panel and skips repeated selections.

- **Scrolling and carousels.** `useVirtualList` exposes a bounded set of stable row slots for fixed-height content.

- **Select, menu, popover and tooltip.** `usePopover` provides a stable anchor ref, optional opening guard, automatic dismissal on disable and explicit show, toggle and close operations.

- **Form controls.** `Slider.Root` edits a draft until pointer release, or forwards changes immediately with `live`.

- **Pooled health labels.** `useHealthText` binds an existing text region to a pooled owner and reuses the health bar reading.

- **HUD performance.** Nameplates reuse recently released visuals and can prepare native aura groups during login. Action bars share per-slot reads and skip empty slots on state broadcasts. Relative units keep a stable portrait across owner events when the client confirms continuity. Development traces include named view subscribers and native aura registration costs.

- **Frame pools.** `createFramePool` maintains a ready queue with generation-checked release. Nameplate slots receive a pool lifetime for their event and timer cleanup.

- **Unit indicators.** Use independent threat signals, range opacity and native incoming-heal, absorb and heal-absorb overlays with fixed units or existing HUD queues.

- **Secure interactions.** `SecureUnitButton`, `SecureActionButton`, `wrapSecureSnippets` and `secureAttributes` expose scoped secure input primitives.

- **Action buttons.** Share slot dispatch, cooldowns, charge state, usability, range and key captions with `useActionButtons`, `useActionKeyText` and `ActionButton` parts.

- **Aura lists.** `useUnitAuras` and `useAuraList` bind native groups and expose unstyled `Aura` parts.

- **Scheduling.** Module scheduling policies and `useFrameBatch` share frame time across bounded queues. A batch can prioritize a pending target while counting it against the same limit.
- **Unit frames.** `kumi/ui` exposes headless health, power, name, portrait and raid marker parts. `UnitHealthText` reports failed native writes through the owning runtime.
- **Cast bars.** `CastBar` parts share a native timer. Removing `Progress` clears the time label. Pooled controllers inherit the active setup scope when passed `undefined` and reject missing or disposed owners.
- **Tests.** The Lua fixture runner converts imported textures into the test output directory, including when running against an addon workspace.

## 0.10.0

- **Rendering.** Stable keyed rows skip reconciliation, flex roots reuse their layout workspace, and absolute descendants avoid redundant layout work. Initial view work can be spread across frames.
- **Runtime.** Event dispatch forwards Lua varargs directly and reuses listener snapshots. Status bars avoid temporary results. Scoped jobs, inventory updates and persistence reuse work across updates.
- **DevTools.** Session traces record sustained frame slowdowns and attribute work within individual view updates. Short spikes and sustained dips are tracked independently.
- **Compiler and linting.** Allocation diagnostics cover frequent handlers and functions annotated with `@hot` or `@noalloc`. New tests cover emitted Lua and runtime budgets.
- **WoW.** Writable managed panels can update during combat and defer protected reflow until combat ends.

## 0.9.0

- **Nameplates and unit frames.** Native nameplate carriers keep stable stacking bounds. Replaced stock plates suspend their event handlers, and cast bars restore events for their own unit. Reusable aura containers support native candidate processing.
- **Minimap.** Launchers can follow the minimap rim and use scoped drag bindings.
- **Performance.** The scheduler reuses cascade records and detailed heal prediction updates reuse live ranges.
- **CLI.** Run `kumi check --fix` to apply Prettier fixes before the remaining checks.

- **Sprite sheets.** `texCoords` of a `<texture>` takes a binding, so one texture shows another cell of a sheet with one native write. The documented order is left, right, top and bottom, as in `SetTexCoord`. `blendMode="ADD"` and a bound `rotation` complete a texture for glows and projectiles.
- **Code formatter.** New projects pin Prettier and include shared formatting/editor settings. `kumi format` writes formatting; `kumi format --check` verifies it, also through `kumi check` when the project has `.prettierrc.json`. The `kumiRules` option `formatting: false` leaves layout to Prettier while keeping semantic lint rules active.

- New addon projects include editable TypeScript ESLint rules under `config/eslint`, a separate tooling typecheck and symbol-aware architecture, native API, JSX/CSS, reactive and Lua checks. The JSX rule reuses KUMI001 across the full program; older projects retain their existing preset until opting into local rules.
- `readUnitRange` / `drawUnitRangeAlpha` and the raid marker helpers forward restricted client values into native paint operations. `readUnitThreatDetails` returns readable raw, scaled and lead percentages without UI rounding.
- `SecureGroupHeader.visitButtons` visits prepared hidden buttons as well as visible units. `NativeWindowSkin.editBox` applies caller-supplied input surfaces, text and optional rim replacement with the skin's existing restoration.
- `createNativeTooltipPort` supplies an optional native tooltip host with item links, spells, reactive content, placement and cancellable hover delay.

- **Comparing values.** `shallowRef` is the explicit name for a ref that compares by identity, as `ref` does. `computed` and `computedResult` take `{ name, equals }`, so one computed value can compare by content while the rest of the scope compares by identity. `deepRef` and `structuralEquals` from `@kumi/wow` compare arrays and plain records by content and fall back to identity for native frames, maps, class instances and secret values, within 2048 tables and eight levels. Use them for a list or a record that a source rebuilds on every change, so a keyed list does not run, and its rows do not mount again, for nothing. The compiler lets `wow/structural-equals.ts` call `getmetatable`.
- **Cost totals in a session.** `timeline.totals("job" | "event", limit)` returns what every scheduler job and every measured event cost over the whole recording, with the share that fell in combat. A session report and snapshot carry the tables (`jobs`, `events`), so a trace shows where time goes between hitches, not only inside them. A module view's layout jobs are named after the view (`Native layout nameplatesHud view 1`), so a layout pass can be tied to the view that asked for it.
- **`@kumi/devtools`.** A development package for the frame, job and event recorder that an addon kept for itself: `createTimeline`, `createHitchDetector`, `createSessionTrace`, the capture and live monitors, and `devTrace`, which wraps the frame driver and event dispatcher from a `devEntry`. It has no interface. `@kumi/wow` gains the pieces that call the game: `readClientFrameCosts`, `readLiveAddonCpu`, `readPreciseTimeMs`, `readServerClockSeconds`, `readLuaHeapKib`, `observeFrameDurations`, and the marks and gauges `devMark`, `registerDevGauge`, `readDevGauges` and `setDevMarkSink`, which cost one comparison while nothing records. The compiler lets `wow/profiler.ts` call `collectgarbage`.
- **`followRef`.** `followRef(read, { equals })` holds the current value of a getter as a plain ref and follows it with an effect owned by the current scope. A computed value hands out a `Result` and a `derived` getter keeps no cache, so a control that binds a plain value and a keyed list that needs a content comparison had no shared primitive. The first read is untracked, so creating the ref inside a keyed `.map` does not subscribe the map to the getter's sources.
- **`scope.report`.** `scope.report(result)` reports a failed `Result` through the runtime on the next tick and ignores a success or `undefined`. It replaces the idiom `if (!result.ok) scope.nextTick(() => result)`, with the same timing and the same rule that a disposed scope drops the failure.
- **Frame passes.** `createFramePass(scope.frameJobs, tasks)` cuts a long pass into tasks that run across frames, within the frame budget and at least one task per frame. `pass.request()` adds one more pass when the work changes while a pass runs. A job that paints many native windows no longer makes one long frame.
- **`isRef`.** Tells a ref, a computed value or a view of one from any other value without reading it. A membership test such as `"value" in x` runs the getter in Lua and subscribes the caller, which during the setup of a component built inside a reactive keyed `.map` subscribes the whole map: a change of that ref then mounted every row again.

- **Review skill: false positives.** `kumi-review` tries to refute every candidate against guards, types and tests before reporting it, and each finding names a trigger that real use produces. It drops failures that only generated inputs reach, in the manner of property-based tests, and keeps rare triggers with severe results such as old SavedVariables shapes, secret client data and combat during a deferred write. The report lists dropped candidates under "Dropped".

- Addons can import `.module.css` and `.module.scss` directly. New projects include typed stylesheet imports at initialization.
- Game Menu, Micro Menu, and bag bar buttons are available as individual JSX components. A custom button view supplies CSS layout and artwork while the client handles input.

- CSS percentage sizes follow the containing frame for view roots and absolute regions. Layout also accepts percentage minimum sizes, maximum sizes, and flex bases.

- Native window skins can set `singleLine` on a width-constrained FontString. Blizzard truncates its display and keeps its full text available to native actions.

- **Nameplate driver.** A configurable driver owns the visual pool, frame budget, native ownership, discovery retries and stock restoration.
- **Nameplate adapters.** Find and verify native nameplate hosts, observe the stock driver, and suspend and restore their presentation. Frame event snapshots preserve both unit filters when a replacement returns Blizzard's subscriptions.
- **Frame event snapshots.** Use `indexFrameEvents` to narrow a large event catalog before capturing several frames in one pass.
- **Native window paint.** Use a scoped skin for explicitly named Blizzard panels and text buttons. It reuses pixel chrome and restores borrowed decoration, font and text color when the client allows the write.
- **Equipment levels.** Read effective item levels for inventory slots and the equipped averages for Character and Inspect.
- **Game Menu.** Read the stock button pool, listen for native layout changes, and dismiss the visible panel through Blizzard's panel API.
- **Native tabs and lists.** Style stock tabs and scrollbar art, observe tab selection and realized row changes, and tint texture RGB while preserving native opacity.
- **SavedVariables with empty defaults.** An empty Lua table can hydrate a persisted record such as item protection or an inventory archive. Nonempty lists and records still have distinct shapes.
- **Throttled jobs.** `createThrottle(scope, seconds, job)` from `@kumi/core` runs a job at most once per interval: the first request after the current reactive work, later requests once at the end of the interval with the latest state. Use it for client events that arrive in bursts, such as combat data updates.
- **Inventory adapters.** Read bags, keyring and personal bank slots, use pooled native item buttons, and park and restore the stock bag windows. New bag operations validate the live slot, cursor and merchant before organizing inventory or selling an item.

- **Writes to borrowed frames.** `canWriteRegion(frame)` tells an adapter whether it can move, resize, show or hide a Blizzard frame now: outside combat lockdown, or an accessible unprotected frame during combat. `isUnprotectedRegion(frame)` answers only the protection part, and `isProtectedRegion(frame)` confirms a protected frame. `isCombatLocked()` reports lockdown and counts an unreadable state as locked. `fillNativeRegion(region, target)` makes a region cover another. Protected views and special windows use the same checks.
- **Breaking: SDK boundary rules.** The ESLint preset reports `SetAllPoints`, `HookScript`, `IsProtected`, `InCombatLockdown`, `hooksecurefunc` and `issecretvalue` in addon code, the `api/` layer included, and names the SDK helper to use. A `rawField` lookup of these globals is reported too.
- **Pixel panel outline opacity.** `attachPixelPanel` takes `borderOpacity` for the outline, separate from the fill's `opacity`.
- **Edit box hooks.** `hookScript` accepts an edit box's own scripts, such as `OnEditFocusGained` and `OnEnterPressed`.
- **Chat declarations.** The native declarations include the optional `ChangeChatColor` and `SetChatWindowShown`.
- **Hex alpha.** `hexToRGBA` from `@kumi/utils` reads `#rrggbb` and `#rrggbbaa` colors.
- **Review skill.** New projects get `.agents/skills/kumi-review`, a strict read-only code review for agents. It checks SDK boundaries, layers, WoW API use, the Lua compiler subset, lifetimes, restore paths and docs against a checklist and the failure cases already seen. It verifies claims in the SDK source and WoW sources. Run `/kumi-review` for a change, or `/kumi-review session` for a dedicated reviewer. Existing projects can copy the folder.

## 0.8.0

- **Smaller reactive core.** A computed value takes about 480 bytes instead of 1.1 KB, a scope 224 bytes instead of 1.1 KB, and `fork()` about 400 bytes instead of 2 KB. Recomputing a computed whose value compares equal allocates nothing. A binding over a `derived` getter calls the getter directly, and a binding updated by a ref skips the dependency check.
- **Smaller refs.** A signal cell takes about 232 bytes instead of 376: its value sits in the array part and the default equality rule takes no field.
- **Leaner element bindings.** `bindValue` takes an optional `target` passed to `apply`. Size, visibility, texture source, desaturation and plain text bindings use shared apply functions with the region as their target, and a plain tint keeps a four-slot state instead of two closures. A texture with a `var()` tint retains about 3.3 KB instead of 4 KB.
- **Direct writes.** A property or literal tuple slot written from a name or literal compiles to a direct store instead of a `do local target … end` block.
- **Computed values release their dependencies.** A computed that loses its last subscriber unlinks from its dependencies, which releases any computed only it read, and runs from scratch on its next read, as in alien-signals 3. A computed read without subscribers stays linked and cached until its scope stops it. The write epoch and the history of forced writes are gone.
- **Garbage-free update frames.** The reactive flush and protected view updates keep their frame queue entries, and the frame scheduler restarts its driver without new callbacks or Results. A frame with a reactive update allocated about 1 KB in the scheduler before; now it allocates nothing there. `ok(true)` and `ok(false)` share one value each.
- **Steady frame driver.** The addon's frame driver keeps `OnUpdate` for 500 ms after the last job instead of clearing and setting it around every burst. `FrameDriver.keepAliveMs` enables this for custom drivers. The frame statistics reuse their two counters.
- **Scope ownership.** A scope keeps its values, effects, cleanups and child scopes in one list. A function passed to `onDispose` twice now runs twice.

- **Protected WoW results preserve secret values.** Native calls and computed values can return secret booleans without comparing them in the success wrapper.

## 0.7.0

- **Allocation-free reactivity.** The reactive core links dependencies alien-signals style, with the seen version on each link, and reuses links in read order. Updating a ref that drives a binding allocates no Lua tables. Effects and bindings run without closures of their own, and a watcher that reads nothing reactive is released after its first run.
- **One reactive flush per frame.** Updates, including the updates they cause, run together after the frame's events and before it is drawn, within the frame's time budget. `frameLimits` on `startAddon` sets the budget for other frame jobs, and views that modules mount inherit it. The frame driver steps from one `OnUpdate` handler.
- **Getter bindings.** Native JSX props take getters such as `width={() => size.value}`. `derived(read)` is a light getter ref. The compiler turns an inline `computed(() => …)` in a JSX attribute into `derived` when the attribute also takes the plain value.
- **Leaner Lua.** `??`, optional chaining, object spreads and some ternaries compile without closures. Classes without accessors index their methods table directly, and instances are created with room for their fields. `Map` and `Set` iterate without cursor objects. A colored region with one authored color keeps no paint machinery.
- **Breaking: scope objects.** Scopes create their methods on first use. Copy a scope with `scopeWith(scope, overrides)` instead of object spread. The scheduler no longer limits reactive updates by job count; `maxJobs` applies to layout, staged mounting and timers.
- **Action bars.** `secureActionSlot` binds secure action buttons with paging, `secureClickTarget` forwards clicks to a named button, `cooldownDuration` passes secret-capable cooldowns to JSX cooldowns, and `useKeyCapture` drives a quick keybind mode.
- **Diagnostics.** `setMountProfiler` reports each mounted element's own allocations, and a frame driver's `measure` wraps view mounts. Development builds can observe selected native event durations and label HUD mount and replacement timings. `tests/lua/reactive-bench.ts` measures memory and garbage for a HUD-shaped workload.
- **Native auras and nameplates.** Native aura visibility animations, exact aura slots that clear before an owner handoff, fixed aura slots initialized on visible hosts, abbreviated countdowns that round up, and guarded nameplate reparenting.
- **Tooling.** A development-only addon entry (`devEntry`). Color pickers can commit on close. Projects keep one skills folder in `.agents/skills`, and `kumi init` links `.claude/skills` to it.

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
