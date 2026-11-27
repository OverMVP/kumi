# API reference

For a walkthrough from a generated project, open [Kumi by example](examples.md). The reference below links to the SDK contract behind each case.

Use `@kumi/core` for UI descriptions and `@kumi/state` for reactive state. Use `@kumi/wow` for calls in the game and type imports from `@kumi/wow/contract` for shared services and mocks.

## Text, numbers, and formatting

Import these helpers from `@kumi/utils`. They accept ordinary values and require no UI runtime or host. Use `reveal` from `@kumi/wow` before applying them to a restricted native value.

| API | Behavior |
| --- | --- |
| `clamp(value, minimum, maximum)` | Keeps a number within the given bounds. Pass `minimum <= maximum`. |
| `isFiniteNumber(value)` | Narrows an unknown value to a finite number without coercing it. |
| `replaceFirst(text, search, replacement)` | Replaces the first literal match and inserts the replacement verbatim. An empty search prepends it. |
| `formatInteger(value, separator?)` | Groups the digits of a safe integer with a comma or the supplied separator. Other values use ordinary string conversion. |
| `toPercent(fraction)` | Rounds a fraction to a whole percentage. |
| `fromPercent(percent)` | Converts a percentage to a fraction without rounding. |
| `formatPercent(fraction, digits)` | Formats a fraction as a percentage with the specified decimal places. |
| `formatCompactAmount(value, decimals?)` | Formats finite numbers with `K`, `M`, or `B`. Thousands have one decimal and millions and billions use the requested precision, defaulting to two. Non-finite values display as `-`. |
| `formatDuration(seconds, rounding?)` | Formats `m:ss`. Rounds to the nearest second by default. Use `up` for remaining time or `down` for elapsed time. Negative and non-finite values display as `0:00`. |
| `rgbToHex(color)`, `hexToRGB(value)` | Convert normalized RGB channels to and from six hex digits. `hexToRGB` returns `undefined` for malformed text. |
| `colorContrast(first, second)`, `contrastRatio(r1, g1, b1, r2, g2, b2)` | Calculate the contrast ratio between normalized sRGB colors. Black and white return 21. |

```ts
import { clamp, formatDuration, formatInteger, isFiniteNumber, replaceFirst } from "@kumi/utils"

clamp(120, 0, 100) // 100
isFiniteNumber("120") // false
replaceFirst("Gold: %s", "%s", formatInteger(42000)) // "Gold: 42,000"
formatInteger(-42000, " ") // "-42 000"
formatDuration(119.5) // "2:00"
formatDuration(119.5, "down") // "1:59"
```

## Elements and controls

JSX exposes typed `div`, `span`, `h1`–`h6`, `button`, `image`, `input`, `select`, and `option` tags.
The input's `type` determines its binding and callback types. Build styled controls by composing these tags in your app.
[Intrinsic elements](components.md#intrinsic-elements)

| API | Purpose |
| --- | --- |
| `createElement(Component, props, ...children)` | JSX factory. Calls the component and returns its `UIElement`. |
| `createNode(kind, props)` | Build a typed node. Extend `CustomElements` to define application-specific descriptors and handle them in your renderer. |
| `Fragment` | Group JSX children without creating a host region. |
| `Slot` | Mount a named, host-owned region. |
| `Transition` | Wrap a child with entry and exit motion. Set `enter`, `exit`, `duration`, offsets, and a named easing or `timing(progress)` callback. |

[Complete prop types](../src/elements.ts), [JSX declarations](../src/jsx.d.ts)

## State and lifetimes

Import `ref`, `computed`, `computedResult`, `watch`, and `watchEffect` from `@kumi/state`.
`ref` can live at module scope. Computed values and watchers created during a native mount belong to that mount's scope.
For a custom renderer, call `withReactiveScope(scope, render)` around component setup. Outside component setup, use the
owning service's scope to create and dispose subscriptions.

| API | Behavior |
| --- | --- |
| `ref(value)` | Read or write `.value`. Reads inside a watcher or computed establish dependencies. Reassign object or array values to notify subscribers. |
| `createRuntime(clock, onError?, protect?, options?)` | Create the runtime for one host. The clock takes seconds and returns a cancellation function. `options.driver` can share the host's existing frame budget. Queued failures are available via `runtime.errors.value` and `onError`. |
| `runtime.scope()` | Create a scope for one mounted view, route, or service. |
| `scope.computed(read, name?)` | Cache a derived `Result`. Recompute on the next read after a dependency changes. The optional name appears in cycle diagnostics. |
| `scope.computedResult(read, name?)` | Cache the result of a function that already returns `Result`. Use it to propagate failures across computed dependencies. |
| `scope.watchEffect(effect)` | Run immediately and again after tracked values change. Returns `Result<Cancel>`. |
| `scope.watch(read, change, immediate?)` | Run `change(value, previous)` when the result changes. Pass `true` to notify on the first read. Returns `Result<Cancel>`. |
| `scope.nextTick(job)` | Run after pending reactive work settles if the scope is still active. Work can take several frames. Use `runtime.nextTick(job)` for work owned by the host. |
| `scope.onDispose(cleanup)` | Register cleanup and return a `Result` containing the function that unregisters it. |
| `scope.dispose()`, `.isActive()` | End the scope and cancel its subscriptions, or check whether it is still active. |
| `scope.fork()` | Create a child scope using the same scheduler. Disposing the parent also disposes the child. |
| `createStore<Settings>(read)` | Expose an existing profile as read-only refs. Use `.field(key)` to read a ref and `.sync(key?)` after external writes or a profile switch. |
| `createStateStore(defaults, storage?)` | Create a typed store with field refs, `set`, `patch`, `reset`, and optional synchronous persistence. See [State and persistence](state.md). |
| `defineStore(id, setup)` | Lazily open one in-memory setup store per ID and runtime scope. Use `useStore(scope)` from the owning module or service. Read and write the exposed signal fields directly. |
| `storeToRefs(store)` | Supply stable field refs and readonly computed refs to JSX. Methods and plain values stay on the store. |

```ts
import { createRuntime, wait } from "@kumi/core"
import { createStore } from "@kumi/state"
import { clock } from "@kumi/wow"

const runtime = createRuntime(clock)
const scope = runtime.scope()
const profile = { visible: true }
const store = createStore<typeof profile>(key => profile[key])
const visible = store.field("visible")
const status = scope.computed(() => visible.value ? "Visible" : "Hidden")

export function bindStatus(setText: (this: void, value: string) => void) {
    return scope.watchEffect(() => {
        const next = status.value
        if (!next.ok) return next
        setText(next.value)
    })
}

export function hideAfterPreview() {
    return scope.createRoutine([
        wait(0.2),
        () => {
            profile.visible = false
            store.sync("visible")
        },
    ]).start()
}

export const dispose = scope.dispose
```

The runtime batches watcher updates and applies them through the frame scheduler. A routine is a list of immediate actions and `wait(seconds)` steps. Reuse its `start()` and `cancel()` functions when the same routine can be triggered repeatedly. Scope disposal cancels the active delay and pending watcher updates. [Reactivity](../src/reactivity.ts), [runtime](../src/runtime.ts), [scheduler](../src/scheduler.ts), [store](../state/store.ts)

A computed that reads itself through a dependency chain returns a failure with the cycle path. A later change to a tracked input can break a conditional cycle and let the computation run again. A failed job is reported independently of other queued work.

### Frame jobs and native updates

Use one runtime per addon. Reactive bindings already use its frame queue. In a native JSX view, pass the ref itself to a property such as `value`, `shown`, or `disabled`. The mounted property updates when its resolved value changes.

```tsx
import { createRuntime } from "@kumi/core"
import { ref } from "@kumi/state"
import { clock, frameDriver, mountNative, protect } from "@kumi/wow"
import type { FrameParent } from "@kumi/wow"

const runtime = createRuntime(clock, undefined, protect, { driver: frameDriver })
const text = ref("Ready")

export function mountStatus(parent: FrameParent) {
    return mountNative(parent, runtime, () => (
        <frame width={180} height={28}>
            <text value={text} />
        </frame>
    ))
}

export function showStatus(value: string) {
    text.value = value
}
```

Use `runtime.frameJobs.queue(key, job, { lane, label })` for scheduled work outside JSX. Queuing the same key replaces the pending callback and keeps its highest priority. The lanes run in `user`, `normal`, `idle` order. A task that returns `true` continues on a later frame. Use `remainingMs()` to decide when a task should yield between atomic operations. `cancel(key)` also cancels a task's pending continuation.

The defaults are six jobs per frame, with a time budget of 4 ms outside combat and 2 ms in combat when the driver supplies a clock. At least one ready job can run in each frame. A single native operation runs to completion. Idle jobs wait until combat ends or they have waited five seconds. Call `runtime.frameJobs.combatChanged()` from the host's combat-end handler to wake idle work promptly. The driver schedules work only while jobs are waiting. [Frame scheduler](../src/frame-scheduler.ts), [native renderer](../wow/view.ts)

## Forms and results

`useForm({ defaultValues, validator, protect })` from `@kumi/form` provides typed fields, reactive error and dirty state, and `submit(save)`. Pass `fields` for typed per-field getters and setters, or `values` for a single keyed storage adapter. `form.register(key)` returns the literal field name, default value, reactive value, and change and blur handlers for JSX. The save callback can return a failure. `validator` accepts a synchronous `safeParse` schema from `@kumi/validate` or a compatible host library such as Zod. `ok`, `fail`, `chain`, `map`, `fold`, and `pipe` are exported from `@kumi/core`. `pipe` supports up to five typed steps. [Components and forms](components.md)

## Themes

```ts
import { ThemeBuilder } from "@kumi/core"

const built = new ThemeBuilder({ accent: "#ff8395", gap: 12 })
    .add("Slate", { accent: "#8acfe0" })
    .build()

if (built.ok) {
    const selected = built.value.select("Slate")
    if (selected.ok) applyTokens(built.value.tokens.value)
}
```

`.add(name, tokens)` takes an override for existing token names and value types. On success, `.build()` gives you reactive `.tokens` and `.name` plus `.select(name)`. Select `"Default"` to use the original values. The host applies the tokens to WoW frames or to browser styles. [Theme types](../src/theme.ts)

## Routing

Kumi's check and build commands discover `page.tsx` and `layout.tsx` under `src/app/routes`. Import the router from `@kumi/routes` and the `RoutePath` type from `@kumi/routes/paths`. `@kumi/router` exposes `createRouter({ pages, layouts, paths })` for hosts that supply their own registry. The router matches paths and renders pages through nested layouts. [Full route example](routing.md), [router source](../router/index.ts)

## Module dependencies

Declare `imports`, `providers`, and `exports` in the metadata passed to `@Module`. A container created by `createModuleContainer` resolves public exports once per module ID and passes them to consumers through `context.services`. Bind typed environment inputs with `moduleInput` and `container.bind`. `container.resolve` returns a `Result`. `ModuleContext<Services>` also types the route context. [Module examples](modules.md), [module source](../src/module.ts)

## WoW adapter

| API | Purpose |
| --- | --- |
| `api` | Typed Blizzard globals and namespaces from the selected client build. |
| `readableApi` | Read-only view for code that needs readable results. Its guarded unit readers return `undefined` for restricted values. `C_Spell.GetSpellCooldown` returns a readable snapshot. Other APIs retain their existing signatures. |
| `startAddon(AppModule, options?)` | Create the addon runtime, root scope, and module container. Activate at `PLAYER_LOGIN` or immediately when the client is already logged in. The handle retains the activation `Result` and releases its owned resources on disposal. |
| `addonRuntime` | Module input for injecting the runtime shared by the addon and its providers. |
| `reveal(value)` | Low-level guard for values from raw WoW APIs. Returns `undefined` for a secret value. Prefer a feature-specific SDK adapter when one is available. |
| `readCursorKind()` | Read the type of the current cursor payload, such as `"item"` or `"spell"`. An empty or restricted cursor returns `undefined`. |
| `readCursorAction()` | Read a spell, item, or collected toy from the cursor as a `{ kind, id }` action. An empty, restricted, or unsupported payload returns `undefined`. |
| `hasCursorAction()` | Check whether the current cursor can be assigned to an action slot. Useful for hover feedback, where the complete action is unnecessary. |
| `readCooldownTiming(kind, id)` | Return readable cooldown timing for a spell, item, or toy, with `start` and `duration` in seconds and a `rate`. Unavailable or unreadable timing returns `undefined`. |
| `readClassColor(classFile)` | Read a cached RGB tuple for a WoW class file token such as `"MAGE"`. Uses `C_ClassColor.GetClassColor` first, then `RAID_CLASS_COLORS`. An absent or secret token, or a class with no readable color, returns `undefined` so the caller can supply a fallback. |
| `isSecret(value)` | Check whether a value is restricted. Use it when `undefined` already has a meaning in the API. |
| `formatWoWNumber(value)` | Format an ordinary finite number using client locale grouping, with a plain numeric string as fallback. Returns `undefined` for missing or restricted values. Round explicitly before calling if the display requires it. |
| `readPlayerMapPosition()` | Read the current player’s normalized map coordinates as two Lua return values. An unavailable or restricted axis is `nil`. |
| `formatMapCoordinates(x, y)` | Format two readable normalized coordinates as percentages with one decimal and no percent signs. |
| `clampWoWNumber(value, minimum, maximum, fallback?)` | Parse and clamp a WoW numeric input to the given bounds. |
| `protect(callback)` | Run a native callback and return a `Result`. Captures the Lua trace at the point of failure when a stack provider is available. |
| `formatFailure(failure)` | Format the failure reason and its optional trace for logging. |
| `createFrame(kind, name?, parent?, template?, id?)` | Create a frame with types for the selected frame's methods and script callbacks. |
| `createAuraContainer(parent, options)` | Configure a native aura display with groups and fixed slots. Returns its frame and lifecycle methods in a `Result`. |
| `bindAuraDispelTexture(button, texture, options?)` | Register a native dispel tint or icon. The client selects the visual from the aura type. |
| `configureAuraMouse(button, mode)` | Set aura hover mode to `shown`, `combat`, or `hidden` and let clicks pass through. |
| `createBarShade(bar, fill, options?)` | Attach a gradient to a native status-bar fill. Returns a `Result<BarShade>`. |
| `openColorPicker(options)` | Open the native Blizzard RGB picker with an initial value, a change callback, and an optional live preview callback. Returns a `Result`. |
| `BackdropFrame<Kind>` | A frame with the `BackdropTemplate` mixin. Pass the literal `"BackdropTemplate"` to `createFrame` to infer this type. Its color getters return zero values or four potentially restricted channels. Reveal the channels before using the mixin setters. |
| `BackdropInfo` | Background file, border file, tiling, size and insets for `SetBackdrop`. |
| `FrameMap["GameTooltip"]` | Native tooltip with `IsOwned(owner)` and optional `SetItemByID(itemId)` for clients that supply it. |
| `asTexture(region)` | Read a `Texture` from a mixed native region list. Returns `undefined` for absent, secret, forbidden, or non-texture regions. |
| `canAccessRegion(region)` | Narrow an optional or secret region to a readable region that the client reports as non-forbidden. |
| `setFrameEventListening(frame, event, enabled)` | Change one native subscription when its current state is readable. Returns a `Result`. |
| `setAuraCountdownFormat(cooldown, decimals?, style?)` | Configure the native display of aura countdowns. Omit both options to restore the client formatter. Returns a `Result<void>`. |
| `bindAuraDurationText(button, text, options?)` | Bind a native aura button's duration to a font string with optional warning color and threshold. Returns a `Result<void>`. |
| `bindAuraStackText(button, text, options?)` | Bind the native application count with optional single-stack display and warning color. Returns a `Result<void>`. |
| `reparentFrame(frame, parent)` | Move a native frame and retain its strata or raise it to the parent's. Keeps the relative levels of accessible, unprotected descendants within the first 13 levels, subject to native level bounds. Returns a `Result<void>`. The frame may already be under the new parent when a failure occurs. |
| `findSlashCommand(command)` | Find a registered slash handler by its command or alias. Returns the handler or `undefined`. The handler takes the text after the command. |
| `createEvents(subscribe)` | Adapt a host's event service. `.on(scope, event, handler, options?)` uses the generated payload type, returns `Result<Cancel>`, and unsubscribes on scope disposal. |
| `createSecureUnitButton(parent, options)` | Create a native unit button for targeting and the unit menu. Supports Blizzard pings when available. Returns a `Result`. |
| `mountNative(parent, runtime, render, options?)` | Mount a native JSX frame tree and bind its reactive props. Returns a `Result` containing the root frame and `dispose`. Hosts can pass a shared event coordinator and a tooltip port in `options.elementEvents`. |
| `createElementEventCoordinator(scope, events, escape)` | Share one outside-press listener and Escape stack across native mounts. See [Native element events](element-events.md). |
| `nodeRef`, `KumiNode`, `Portal` | Read the mounted JSX tree, query descendants and place portaled children under a native overlay. See [Mounted element nodes](element-nodes.md). |
| `style.stateStyles` | Apply paint rules from hovered, active, focused, disabled and checked states. See [State styles](style-states.md). |
| `className`, `StyleClass` | Compose compiled native CSS classes, with typed tokens and native layout and paint. See [Native CSS](css-v1.md). |
| `createHealPrediction(clip, health, options?)` | Attach native incoming heal, absorb, and heal absorb overlays to an initialized health bar. Returns a `Result<HealPrediction>`. |
| `renderUnitHealthText(options)` | Write abbreviated health or a formatted percent to native font strings, clearing stale text. Returns `Result<void>`. |
| `clock` | WoW timer adapter for `createRuntime`. |
| `frameDriver` | WoW frame driver with a high-resolution clock and combat-aware time budgets. |
| `luaString` | Typed Lua string operations. `gmatch<[string, number]>(text, pattern)` describes capture types in a native loop. `gsub` accepts a Lua replacement string or callback. |
| `rawField(table, key)` | Read a string or numeric Lua key without invoking the table's metatable. |
| `setRawField(table, key, value)` | Write a string or numeric Lua key without invoking the table's metatable. Pass `undefined` to clear it. |
| `wow` | Service contract for time, combat status, spell icons, party operations, and typed CVars. Implement the same `WoWApi` interface in a preview. |

```ts
import { createRuntime } from "@kumi/core"
import { clock, createEvents } from "@kumi/wow"
import type { Subscribe } from "@kumi/wow/events"

export function watchEnteringWorld(subscribe: Subscribe, onEnter: (this: void) => void) {
    const scope = createRuntime(clock).scope()
    return createEvents(subscribe).on(scope, "PLAYER_ENTERING_WORLD", onEnter)
}
```

Configure the `@kumi/wow/events` alias to `wow/events.ts` for the transport type in this example. The host's transport registers the game event and returns a function that unregisters it. `createEvents` removes the event name before passing the payload to your handler. [Adapter exports](../wow/index.ts), [frame types](../wow/frames.ts), [events](../wow/events.ts), [shared contracts](../wow/contract.ts)

Import `Frame`, `Button`, `StatusBar`, `Texture`, `FontString`, and `AnimationGroup` from `@kumi/wow` for native UI code. Use `FrameMap` to get the type for a specific `createFrame` kind. For Blizzard templates, extend the native type with the template's own fields. The client still decides whether it allows protected operations.

Button and status bar texture getters return `Texture | undefined`. For mixed native regions, use
`asTexture(region)` on an entry from `GetRegions()` before calling texture methods.

`StatusBar.SetValue` and `SetMinMaxValues` accept numeric secret values as native inputs. Pass the values through directly. Treat the number received by `OnValueChanged` as potentially secret. `smoothStatusBarValue(bar, value)` uses the client's exponential interpolation when available, with a plain `SetValue` fallback.

```ts
import { api, smoothStatusBarValue, type StatusBar } from "@kumi/wow"

export function updateHealth(bar: StatusBar) {
    smoothStatusBarValue(bar, api.UnitHealth("player"))
}
```


### Readable health and power

Import the readable view for arithmetic or comparisons in a model. A restricted result is unavailable. Use the existing native painting adapters when a value needs to reach a Blizzard widget while it is restricted.

```ts
import { readableApi as api, type UnitToken } from "@kumi/wow";

export function healthPercent(unit: UnitToken): number | undefined {
    const current = api.UnitHealth(unit);
    const maximum = api.UnitHealthMax(unit);
    if (current === undefined || maximum === undefined || maximum <= 0) return undefined;
    return current / maximum * 100;
}
```

`UnitGUID`, `UnitIsUnit`, `UnitThreatSituation`, `UnitGroupRolesAssigned`, `UnitInRaid`, `UnitIsAFK`, `UnitPhaseReason`, `UnitSex`, and `UnitSpellTargetClass` also return readable values. A readable `false` or `0` remains a value. The optional group, status, and spell-target readers return `undefined` when their host function is unavailable.

### Readable cursor, frame and catalog data

`readableApi.GetCursorPosition()` returns the two coordinates separately. Either can be unavailable. `readableApi.InCombatLockdown()` and `readableApi.PlayerHasToy(id)` preserve a readable `false`. A protected action should run only when combat lockdown is explicitly `false`.

Use `readFrameWidth`, `readFrameHeight`, `readFrameScale`, `readFrameShown` and `readFontPath` inside WoW adapters. UI components can use logical node refs and focus handles. See [Mounted element nodes](element-nodes.md).

`visitBagItems`, `visitCollectedToys` and `visitPlayerSpells` read the current client catalog and stop when the visitor returns `false`. Their callbacks receive a readable numeric ID and an optional link or label. Use `readItemId` to resolve an item name or ID without loading additional item details.

### Readable spell cooldown

Use the readable spell API when your UI needs the cooldown flags as well as timing. The function returns `undefined` when the client cannot supply a readable table. Individual fields can also be unavailable. A held cooldown still has `isEnabled === false`. Use `readCooldownTiming` when you only need active numeric timing for a spell, item, or toy.

```ts
import { readableApi as api } from "@kumi/wow";

export function isSpellCooldownOnHold(spellId: number): boolean | undefined {
    const info = api.C_Spell.GetSpellCooldown(spellId);
    return info?.isEnabled === undefined ? undefined : info.isEnabled === false;
}
```

### Readable unit identity

`UnitName`, `UnitFullName`, `UnitNameFromGUID`, `UnitNameUnmodified`, `UnitClass`, and `UnitRace` preserve the native result positions. An unavailable or restricted field is `undefined`. A regular Lua call returns the complete pair or triple. In direct code that reads a known subset, Kumi's compiler checks just the positions used.

```ts
import { readableApi as api, type UnitToken } from "@kumi/wow";

export function readIdentity(unit: UnitToken) {
    const [name, realm] = api.UnitName(unit);
    const [, classFile] = api.UnitClass(unit);
    return { name, realm, classFile };
}

const partyTarget = readIdentity("party1target");
```

`UnitToken` is derived from the client’s `Enum.UnitTokenType`. It accepts tokens such as `"player"`, `"party1"` and `"nameplate12"` with supported target suffixes. TypeScript reports unknown literals. The client handles dynamic strings.

### Native aura slots

Use `createAuraSlot(parent, options)` to show a single aura chosen by WoW. The native slot inherits the bounds of the parent frame. Set its filter, frame level and optional sort order when creating it. Style the icon or cooldown through `initializeFrame`.

```ts
import { createAuraSlot, reveal } from "@kumi/wow"

const level = reveal(anchor.GetFrameLevel())
if (level !== undefined) {
    const slot = createAuraSlot(anchor, {
        filter: "HARMFUL|CROWD_CONTROL",
        frameLevel: level + 1,
        sort: "ExpirationOnly",
        direction: "Reverse",
        initializeFrame: styleCooldown,
    })
    if (slot.ok) slot.value.activate("target")
}
```

Call `activate(unit)` again when a unit token points to a different occupant. Call `reread()` when polling the same unit. It refreshes an active slot without rebinding its unit and is a no-op while the slot is disabled. Use `disable()` to hide the slot and `retire()` when discarding the frame. The four operations return `Result<void>`.

`slot.frame` exposes the native frame for host placement and diagnostics. Use the optional `onActivated(frame, unit)` callback to observe successful binds. A `reread(frame)` callback can provide the host's own native reread and return `true` when it handled the request.

### Native aura containers

`createAuraContainer` registers groups in the supplied order and returns a hidden, disabled display. Each group has a unique `key`, a native `filter` string, a positive `maxFrameCount`, and an `initializeFrame` callback. Use `sort: "BigDefensive"`, `"ExpirationOnly"`, `"UnitFrameDebuff"`, or `"Default"` and `sortDirection: "Normal"` or `"Reverse"` to request a native sort. `"Default"` selects the client's default sort or falls back to `"UnitFrameDebuff"` if the client omits it. Omitted settings use the client's sorting defaults.

Groups and slots accept optional `AuraCandidateFilters`. Spell ID sets and dispel-type sets use keys with values of `true`. `includeDispelTypes` and `excludeDispelTypes` accept `Magic`, `Curse`, `Poison`, `Disease`, `Bleed`, `Enrage`, and the empty string used for some Enrage auras. Set `maxDuration` in seconds. For `isBossAura`, `isRoleAura`, `isPriorityAura`, `isFromPlayerOrPlayerPet`, `isStealable`, and `isNameplateOnly`, `true` requires the attribute and `false` excludes it. Omit the property to allow either value.

Groups share the requested spacing and cell dimensions. `cellWidth` and `cellHeight` default to `size`. `gap` sets horizontal element spacing. `rowGap` sets vertical element spacing, and `lineSpacing` sets native line spacing. Both default to `gap`. `anchor` accepts all nine frame points. Right-side anchors grow left by default and other anchors grow right. Both grow down by default. Use `grow` to select a horizontal and vertical direction, and `lineWidth` to set the maximum line width supported by the client. Use the returned `frame` to set the layer or replace the default point.

Use `bindAuraDispelTexture(button, border, { colors })` during the button initializer. The default style preserves the supplied texture and colors harmful auras. Pass `style: "Icon"` to use the client's dispel icon. For helpful auras use `showWhenHarmful: false`, `showWhenHelpful: true` and an optional `stealableFilter`. The client owns subsequent updates, including for restricted auras.

The helper retries a rejected custom palette with the client's colors. Set `fallbackToDefaultColors: false` when the palette itself restricts what becomes visible. Both helpers return `Result<void>`.

A fixed slot uses the container's unit and lifecycle. Supply its `key`, native `filter`, and `initializeFrame` callback as an `AuraContainerSlot`. Position the slot's button in its initializer. Specify slots in `options.slots` during creation, or attach them with `addSlot(slot)` on a live container. Keys must be unique across groups and slots. If `addSlot` returns a failure, the caller can create a separate overlay. An attempted native registration reserves its key for the life of the container. Use `groups: []` with at least one initial slot to create a display of fixed slots.

```ts
import { createAuraContainer, type FrameParent } from "@kumi/wow"

export function mountImportantAuras(parent: FrameParent) {
    return createAuraContainer(parent, {
        anchor: "TOPLEFT",
        size: 20,
        gap: 3,
        groups: [{
            key: "important",
            filter: "HELPFUL|IMPORTANT",
            maxFrameCount: 1,
            initializeFrame: button => {
                const icon = button.CreateTexture(undefined, "ARTWORK")
                icon.SetAllPoints(button)
                button.SetIcon?.(icon)
            },
        }],
    })
}
```

Pass `initialUnit` to bind a plain unit token before any groups or slots are registered, while the display is hidden and disabled. The default is `"none"`. Call `activate(unit)` with a plain unit token to bind or resume the display. Call `activate(unit, true)` when an occupied slot needs to reread the same token. `disable()` keeps the registered groups and slots for reuse. `retire()` releases them and ends the display’s lifecycle. These operations and `addSlot` return `Result<void>`.

Call `rebind(unit, filters)` to refresh the display with changed filters. Supply an array of `AuraGroupFilter` entries with unique, registered group keys. Omit a group to keep its settings, or omit an entry's `candidateFilters` to clear that group's candidate table. Reuse immutable candidate tables to deduplicate changes by reference. The client accepts or rejects each setting independently. A rejected setting is retried when requested again, and `onGroupChanged(frame, group)` reports the resulting accepted configuration when either setting changes. Clients without the string setter skip both kinds of filter updates.

Rebind hides the frame while applying filters, sets its unit to `"none"` and then to the requested unit, enables the frame, and shows it. Kumi coalesces the next-frame visibility refresh and applies it if the display is still shown. `onActivated` observes a successful rebind. Rebind returns `Result<void>` and requires registration to be complete. It returns a failure while a deferred display is building or after retirement.

Pass `defer(frame, step)` to register one group or initial slot per turn using the host's scheduler. Schedule another turn when `step()` returns `true` and return a cancellation function from `defer`. The display stays hidden during the build and applies the latest activation request when ready. `disable()` clears the pending activation and allows the build to continue. `retire()` cancels the remaining steps and releases registered groups and slots. A build failure during creation returns a failed `Result`. A later build failure retires the display and calls `onBuildFailure(failure)` if provided.

Provide `reread(frame)` to make the activation's aura update through the host. Return `true` after a successful reread. A `false` result or a callback error triggers the unit rebind and visibility refresh fallback. Without this option, activation attempts the client's `UpdateAllAuras` method. Use `onActivated(frame, unit)` to observe a successful native activation, including a pending request applied when the build completes.

Groups and slots can select registered native button templates with `templates`. Use those templates for client-owned regions such as duration bars. `onReusedFrame()` observes repeated initialization calls without accessing the button.

Style aura buttons only during `initializeFrame`. Blizzard owns the buttons, aura values, and container dimensions. Size the parent using dimensions from the application’s layout.

### Aura countdowns

Pass a cooldown and choose `compact`, `minutes`, or `seconds`. An omitted or unrecognized style uses `compact`, which shows `m:ss` from 60 seconds. `minutes` changes to `1m` at 59 seconds. Both switch to hours at 3,600 seconds and days at 86,400 seconds. `seconds` keeps the value in seconds throughout.

Decimal places are floored and clamped to 0–2. Whole seconds round up. One or two decimal places round to the nearest displayed value in the seconds range. The native formatter handles restricted remaining durations. If the rule formatter is unavailable, the client uses its default display. The call succeeds without changing the cooldown on clients that lack a formatter setter. A failed native setter call returns a failed `Result`.

Use `bindAuraDurationText(button, timer, { decimals: 1, warningSeconds: 4 })` during native aura button initialization. The button writes the remaining duration into `timer`. The warning color applies through the threshold. The same countdown styles are available through `format`.

Use `bindAuraStackText(button, count, { showSingle: true, warningThreshold: 3 })` to show a count starting at one and color it from three stacks. Both bindings accept `warningColor` as a normalized RGB tuple. If the client rejects the formatted binding, Kumi retries with native defaults.

### Status-bar fill shading

`createBarShade(bar, fill, options?)` creates a hidden ARTWORK texture that spans from the bar’s top-left corner to the fill’s moving bottom-right corner. The default texture sublevel is 7. Supply `options.mask` to clip the shade to the fill’s shape.

```ts
import { createBarShade, type StatusBar } from "@kumi/wow"

function shadeHealthBar(bar: StatusBar) {
    const fill = bar.GetStatusBarTexture()
    if (!fill) return
    const shade = createBarShade(bar, fill)
    if (shade.ok) shade.value.paint({ shown: true, side: "bottom", opacity: 0.4 })
}
```

`paint` accepts a `shown` flag, an optional edge (`bottom`, `top`, `left` or `right`), and optional RGB and opacity values from 0 to 1. By default, the shade fades from black at 40% opacity at the bottom. Clients without gradient support use a flat tint at half the requested opacity. Use `follow(newFill)` when the bar replaces its texture and `setMask(mask?)` when its shape changes. [Bar shade source](../wow/bar-shade.ts)

### Unit casts

`readUnitCast(unit)` reads the current cast, channel, or empowered channel. It preserves the native duration object and restricted values such as spell names, flags, and timestamps. For empowered casts the duration includes the hold at maximum charge. The fallback end timestamp includes that hold when both values are readable.

Use `getUnitCastDuration(unit, channel, empowered)` to refresh the duration of a cast that is already displayed. `castInterrupter(event, ...payload)` reads the interrupter from an interrupt or applicable stop event. Pass the payload after the unit token. `castNotInterruptible(cast, event)` uses the explicit interruptibility events when present and otherwise returns the snapshot flag.

`createCastClock({ view, bar, text })` drives a native status bar and optional time label. Create one clock per view. `start(cast)` attaches a native timer or uses readable start and end times, returning whether it can display the cast. Call `play()` after updating the view, and `stop()` when the cast ends or gets interrupted. The fill runs in the client when a native duration is available. Only readable fallbacks update every frame, while the duration label updates at tenths.

Set `start(cast, false)` to skip the duration label. Supply `onFinish` to react once when a readable fallback reaches its end. Set `hideOnFinish: false` when the host owns visibility. Native cast completion is still handled by the client's spellcast events.

`paintCastSpell(name, icon, display)` paints a cast name and optional icon using protected native setters. It accepts a `UnitCast` or a fixture with the same display fields, and uses spell ID lookup when supplied display values are unavailable. `paintCastInterruption(text, guid, translate)` formats the interrupter with a localized fallback.

### Color picker

Use `openColorPicker({ value, onChange, onPreview })` with normalized RGB channels from `@kumi/utils`. Use `onPreview` to repaint a swatch as the selection changes. `onChange` receives the selection after 150 ms of inactivity. Confirming the picker or closing it with a pending selection flushes the change immediately. Cancel restores the initial color through both callbacks and discards the pending change.

### Heal prediction

Pass an initialized horizontal health StatusBar and a dedicated frame that covers its bounds. The helper clips predictions to that frame. Pass `mask` to apply a shape before the client attaches each overlay texture.

```ts
import { createHealPrediction } from "@kumi/wow"
import type { Frame, StatusBar } from "@kumi/wow"

export function addPrediction(clip: Frame, health: StatusBar, shieldPattern: string) {
    const prediction = createHealPrediction(clip, health, {
        look: { absorb: { color: [1, 1, 1, 0.55], texture: shieldPattern } },
    })
    if (prediction.ok) prediction.value.Update("player")
    return prediction
}
```

A successful result exposes read-only references to the native `incoming`, `absorb`, `healAbsorb`, and `over` StatusBars and the `overEdge` Texture. If setup fails, the helper hides any bars it allocated.

`Update(unit, false)` reuses the current range for prediction-only events. Call `Update(unit)` when the unit or maximum health changes. Use `SetSample(incoming, absorb, healAbsorb, over?)` for normalized preview amounts and `Clear()` when the unit is removed. Live updates use native smoothing by default. Set `instant: true` to update immediately.

`SetLook(look)` applies colors and optional tiled textures independently to incoming heals, absorbs, and heal absorbs. Pass a texture path or file ID, such as `image.path` from an import. Absorbs share their style with overflow. Missing textures use the client's white texture. `SetShape(mask?)` replaces or removes the mask on the existing overlays.

### Numeric inputs

Pass readable numeric bounds with `minimum <= maximum`. `clampWoWNumber` uses Lua's `tonumber` to parse readable input. Secret values, failed conversions, and NaN use the fallback, which defaults to the minimum. The helper clamps both parsed values and fallbacks to the bounds, including infinities. It preserves fractional values so callers can choose when to round.

```ts
import { clampWoWNumber } from "@kumi/wow"

clampWoWNumber("14.5", 0, 20) // 14.5
clampWoWNumber(undefined, 5, 20) // 5
clampWoWNumber("invalid", 0, 20, 30) // 20
```

For JSX status bars, use `statusBarValue(value)` from `@kumi/wow` to box a secret number before storing it in a ref or passing it into the tree. The WoW renderer unwraps it at the native setters. Use the optional `statusbar(bar, props, scope)` mount callback to configure the native texture or color.

### Unit health text

Call `renderUnitHealthText({ unit, primary, secondary, mode, percentFormat })` with a unit token and two native font strings. The caller chooses where the two regions sit.

| Mode | Primary | Secondary |
| --- | --- | --- |
| `off` | Cleared | Cleared |
| `value` | Abbreviated health | Cleared |
| `percent` | Health percent | Cleared |
| `both` | Abbreviated health | Health percent |

`percentFormat` defaults to `"%.1f%%"`. Percent modes use the client's predicted health and its `ScaleTo100` curve. Numeric and formatted health values pass directly between native APIs. A native draw failure clears the affected region when possible, allows the other region to update, and returns a failed `Result`.

### Console variables

`cvars` uses each variable's name to infer its value type. A read returns `undefined` when the client has no readable value or the value is outside the schema. Writes and registration return `Result<void>`.

```ts
import { cvar, defineCVars } from "@kumi/core"
import { cvars, createWoWCVars } from "@kumi/wow"

const density = cvars.read("graphicsSpellDensity") // 0 | 1 | 2 | undefined
const defaultQueue = cvars.readDefault("SpellQueueWindow") // number | undefined
const changed = cvars.write("graphicsProjectedTextures", true)

const addonCVars = createWoWCVars(defineCVars({
    MyAddon_ShowHints: cvar.boolean,
}))
const registered = addonCVars.register("MyAddon_ShowHints", true)
```

The client's generated API describes CVar values as strings. Kumi maintains a schema for known variables with codecs for booleans, text, numbers, bounded integers, and enumerated choices. Use `rawCVars.list()` and `rawCVars.readInfo(name)` for tools that discover names at runtime. Use `createCVars(wowCVarSchema, transport)` to share the typed contract with a preview or test host. [Core codecs](../src/cvars.ts), [WoW schema](../wow/cvar-schema.ts), [WoW transport](../wow/cvars.ts)

### Macro book

`macroBook.index(name)` finds an existing slot. `read(slot)` returns its name, icon and body. `freeSlots()` reports the account and character counts separately. `create`, `edit`, and `pickup` return a `Result` and guard against combat lockdown.

```ts
import { macroBook } from "@kumi/wow"

const name = "My Macro"
const body = "#showtooltip\n/use Hearthstone"
const slot = macroBook.index(name)
const result = slot === undefined
    ? macroBook.create(name, 134400, body, true)
    : macroBook.edit(slot, name, undefined, body)
```

`create` takes an explicit per-character flag. The host chooses where to put a new macro. [Macro book source](../wow/macro-book.ts)

### HUD fonts and rounded textures

`createFontCache` reuses a native `FontObject` per face, size and outline. Choose a unique name prefix for each cache because WoW registers font names globally. Call `refresh()` after changing the host's font face paths or scale. Mounted text picks up changes on the same native object. `revision()` changes when the configuration changes and can invalidate cached text measurements.

```ts
import { api, createFontCache, createRoundedTextures, type Frame } from "@kumi/wow"

const typography = { file: "Fonts\\FRIZQT__.TTF", scale: 1 }
const fonts = createFontCache({
    namePrefix: "MyAddonHud",
    defaultFace: "body",
    readFaces: () => ({ body: typography.file }),
    readScale: () => typography.scale,
})
const corners = createRoundedTextures({
    directory: () => "Interface\\AddOns\\MyAddon\\Assets\\",
    fallback: () => "Interface\\Buttons\\WHITE8X8",
    radii: [2, 4, 6, 8],
    stretched: api.Enum?.UITextureSliceMode?.Stretched,
})

export function decorateHud(parent: Frame) {
    const label = parent.CreateFontString(undefined, "OVERLAY")
    label.SetFontObject(fonts.get(12, "body", "thin"))
    label.SetPoint("CENTER")
    const background = corners.create(parent, 6)
    background.SetAllPoints(parent)
}

export function setHudTextScale(scale: number) {
    typography.scale = scale
    fonts.refresh()
}
```

Rounded assets are named `Round<radius>`, with `Border` for outlines and `L` or `R` before `Border` for optional one-sided art. Include `Round0` and `Round0Border` for square corners. `create` creates a native texture and `apply` updates art on an existing texture. For missing art, the adapter tries smaller supported radii, then uses the square fallback color texture. A missing outline stays transparent.

Use `const masked = corners.bindStatusBarFill(bar, fill)` to keep the corners anchored to the whole status bar while the client changes the fill's width. Call `const mask = masked.setRadius(6)` when applying a style. Pass that mask to a gradient overlay that shares the bar's clipping. Radius zero returns an unmasked square, and the texture uses rounded art directly when the client cannot slice a mask. [Font cache](../wow/font-cache.ts), [rounded textures](../wow/rounded-texture.ts)

### Textures and animations

```ts
import { api, createFrame } from "@kumi/wow"

const panel = createFrame("Frame", undefined, api.UIParent)
panel.SetSize(32, 32)
const icon = panel.CreateTexture(undefined, "ARTWORK")
icon.SetPoint("CENTER")
icon.SetSize(32, 32)
icon.SetTexture(134400)

const group = panel.CreateAnimationGroup()
const fade = group.CreateAnimation("Alpha")
fade.SetFromAlpha(0)
fade.SetToAlpha(1)
fade.SetDuration(0.2)
group.Play()
```

`Texture` and `MaskTexture` accept a path or a numeric file ID. `Frame.CreateMaskTexture` returns a `MaskTexture` suitable for `Texture.AddMaskTexture`. Font strings and textures have typed anchors, size, and visibility methods. `CreateLine` returns a region with endpoint and visibility methods. `createFrame("PlayerModel")` supports the legacy unit, display ID, and animation methods. `CreateAnimation` returns the matching method set for `Alpha`, `FlipBook`, `Rotation`, `Scale`, and `Translation`. Configure a `FlipBook` with `SetFlipBookRows`, `SetFlipBookColumns`, and `SetFlipBookFrames`. [Frame types](../wow/frames.ts)

## Translation

Configure the resolver in the addon entry and use it in views through `@kumi/translate`. The resolver receives a string key and optional formatting values. With no resolver, Kumi returns the key.

```ts
import { configureTranslation } from "@kumi/translate"
import { api } from "@kumi/wow"

const russian: Readonly<Record<string, string>> = {
  actions: "Действия",
  appearance: "Внешний вид",
}

configureTranslation(key => api.GetLocale() === "ruRU" ? russian[key] ?? key : key)
```

A component calls `const t = useT()` and renders `t("appearance")`. A linked package should share one translation module across its bundles. [Bundle load order](shared-lua-runtime.md)
