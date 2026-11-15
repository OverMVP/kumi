# API reference

Use `@kumi/core` for UI descriptions and reactive state. Use `@kumi/wow` for calls in the game and type imports from `@kumi/wow/contract` for shared services and mocks.

## Text, numbers, and formatting

Import these helpers from `@kumi/utils`. They accept ordinary values and require no UI runtime or host. Use `reveal` from `@kumi/wow` before applying them to a restricted native value.

| API | Behavior |
| --- | --- |
| `clamp(value, minimum, maximum)` | Keeps a number within the given bounds. Pass `minimum <= maximum`. |
| `isFiniteNumber(value)` | Narrows an unknown value to a finite number without coercing it. |
| `replaceFirst(text, search, replacement)` | Replaces the first literal match and inserts the replacement verbatim. An empty search prepends it. |
| `formatInteger(value, separator?)` | Groups the digits of a safe integer with a comma or the supplied separator. Other values use ordinary string conversion. |
| `formatDuration(seconds, rounding?)` | Formats `m:ss`. Rounds to the nearest second by default. Use `up` for remaining time or `down` for elapsed time. Negative and non-finite values display as `0:00`. |
| `rgbToHex(color)`, `hexToRGB(value)` | Convert normalized RGB channels to and from six hex digits. `hexToRGB` returns `undefined` for malformed text. |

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

`@kumi/ui` exposes `Button`, `Input`, `Switch`, `Slider`, and `Select` for native views. Use the `Switch` `checked` prop or the `Slider` and `Select.Root` `value` prop with a ref and an `onChange` handler. See [native controls](components.md#compose-native-controls) for composition and layout.

The following table describes the settings schema exports of `@kumi/core`.

| API | Purpose |
| --- | --- |
| `createElement(Component, props, ...children)` | JSX factory. Calls the component and returns its `UIElement`. |
| `Page`, `Tab`, `Section` | Describe a page, its tabs, and grouped content. Applications compose these into their own settings UI. |
| `Row`, `Grid`, `Panel` | Describe a row, a grid with 1–10 columns, or a section with the `Panel` alias. |
| `Toggle`, `Slider`, `Input` | Bind a boolean, number, or string setting. |
| `Segmented`, `Carousel` | Select a string key from labeled choices. Carousel entries can also carry a thumbnail and description. |
| `Select.Root`, `.Trigger`, `.Content`, `.Item` | Describe a selector with a placeholder and choices. Pass `items` directly for a simple list. |
| `ColorPicker` | Describe an RGB field. The renderer resolves the color source. |
| `Note`, `Position`, `NativeSlot` | Add text, a position-settings entry, or a named slot for a host-owned control. |
| `Transition` | Wrap a child with entry and exit motion. Set `enter`, `exit`, `duration`, offsets, and a named easing or `timing(progress)` callback. |
| `fieldsFor<Settings>()` | Get field components that validate field keys against a settings type. |

```tsx
import * as UI from "@kumi/core"

type Settings = { enabled: boolean; scale: number; direction: string }
const { Toggle, Slider, Select } = UI.fieldsFor<Settings>()

export function Controls() {
    return (
        <UI.Section key="display" title="Display">
            <UI.Grid columns={2}>
                <Toggle field="enabled" label="Enabled" default={true} />
                <Slider field="scale" label="Scale" default={100} min={50} max={150} unit="%"
                    requires={{ field: "enabled", text: "Enable the panel first" }} />
            </UI.Grid>
            <Select.Root field="direction" label="Direction" default="left">
                <Select.Trigger placeholder="Select a direction" />
                <Select.Content>
                    <Select.Item value="left" label="Left" />
                    <Select.Item value="right" label="Right" />
                </Select.Content>
            </Select.Root>
        </UI.Section>
    )
}
```

The host evaluates `requires` against a boolean field by default. Pass `equals` to require a specific value, for example `requires={{ field: "mode", equals: "custom", text: "Choose Custom first" }}`. Typed controls validate the comparison against the field type. Element factories describe settings and layout through `kind`, `props`, and `children`. [Complete prop types](../src/elements.ts), [JSX declarations](../src/jsx.d.ts)

## State and lifetimes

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

```ts
import { createRuntime, createStore, wait } from "@kumi/core"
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

The runtime batches watcher updates and applies them through the frame scheduler. A routine is a list of immediate actions and `wait(seconds)` steps. Reuse its `start()` and `cancel()` functions when the same routine can be triggered repeatedly. Scope disposal cancels the active delay and pending watcher updates. [Reactivity](../src/reactivity.ts), [runtime](../src/runtime.ts), [scheduler](../src/scheduler.ts), [store](../src/store.ts)

A computed that reads itself through a dependency chain returns a failure with the cycle path. A later change to a tracked input can break a conditional cycle and let the computation run again. A failed job is reported independently of other queued work.

### Frame jobs and native updates

Use one runtime per addon. Reactive bindings already use its frame queue. In a native JSX view, pass the ref itself to a property such as `value`, `shown`, or `disabled`. The mounted property updates when its resolved value changes.

```tsx
import * as UI from "@kumi/core"
import { clock, frameDriver, mountNative, protect } from "@kumi/wow"
import type { FrameParent } from "@kumi/wow"

const runtime = UI.createRuntime(clock, undefined, protect, { driver: frameDriver })
const text = UI.ref("Ready")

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

`createForm(defaults, validate?, protect?)` provides typed fields, reactive error and dirty state, and `submit(save)`. The save callback can return a failure. Use `fromSchema(schema)` to validate with a synchronous `safeParse` implementation in a compatible host. `ok`, `fail`, `chain`, `map`, `fold`, and `pipe` are exported from `@kumi/core`. `pipe` supports up to five typed steps. [Components and forms](components.md)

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

`kumi-pack routes` generates imports for `page.tsx` and `layout.tsx` files. `collectRoutes({ pages, layouts })` returns a `Result` containing the route map. Pages receive `RouteContext<Services>`. Layouts receive `{ context, children }`. `renderRoute` evaluates the page and applies those layouts in both hosts. [Full route example](routing.md), [router source](../src/router.ts)

## Module dependencies

Declare `imports`, `providers`, and `exports` with `defineModule`. A container created by `createModuleContainer` resolves public exports once per module ID and passes them to consumers through `context.services`. Bind typed environment inputs with `moduleInput` and `container.bind`. `container.resolve` returns a `Result`. `ModuleContext<Services>` also types the route context. [Module examples](modules.md), [module source](../src/module.ts)

## WoW adapter

| API | Purpose |
| --- | --- |
| `api` | Typed Blizzard globals and namespaces from the selected client build. |
| `reveal(value)` | Return a readable value or `undefined` when it is secret. The client still enforces its restrictions. |
| `isSecret(value)` | Check whether a value is restricted. Use it when `undefined` already has a meaning in the API. |
| `protect(callback)` | Run a native callback through Lua `pcall` and return a `Result`. |
| `createFrame(kind, name?, parent?, template?, id?)` | Create a frame with types for the selected frame's methods and script callbacks. |
| `createAuraContainer(parent, options)` | Configure a native aura display with groups and fixed slots. Returns its frame and lifecycle methods in a `Result`. |
| `bindAuraDispelTexture(button, texture, options?)` | Register a native dispel tint or icon. The client selects the visual from the aura type. |
| `configureAuraMouse(button, mode)` | Set aura hover mode to `shown`, `combat`, or `hidden` and let clicks pass through. |
| `BackdropFrame<Kind>` | A frame with the `BackdropTemplate` mixin. Pass the literal `"BackdropTemplate"` to `createFrame` to infer this type. |
| `BackdropInfo` | Background file, border file, tiling, size and insets for `SetBackdrop`. |
| `FrameMap["GameTooltip"]` | Native tooltip with `IsOwned(owner)` and optional `SetItemByID(itemId)` for clients that supply it. |
| `asTexture(region)` | Read a `Texture` from a mixed native region list. Returns `undefined` for absent, secret, forbidden, or non-texture regions. |
| `canAccessRegion(region)` | Narrow an optional or secret region to a readable region that the client reports as non-forbidden. |
| `setFrameEventListening(frame, event, enabled)` | Change one native subscription when its current state is readable. Returns a `Result`. |
| `findSlashCommand(command)` | Find a registered slash handler by its command or alias. Returns the handler or `undefined`. The handler takes the text after the command. |
| `createEvents(subscribe)` | Adapt a host's event service. `.on(scope, event, handler, options?)` uses the generated payload type, returns `Result<Cancel>`, and unsubscribes on scope disposal. |
| `mountNative(parent, runtime, render)` | Mount a native JSX frame tree and bind its reactive props. Returns a `Result` containing the root frame and `dispose`. |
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

`StatusBar.SetValue` and `SetMinMaxValues` accept numeric secret values as native inputs. Pass the values through directly. Treat the number received by `OnValueChanged` as potentially secret.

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
                icon.SetAllPoints()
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

Textures accept a path or a numeric file ID. Font strings and textures have typed anchors, size, and visibility methods. `CreateLine` returns a region with endpoint and visibility methods. `createFrame("PlayerModel")` supports the legacy unit, display ID, and animation methods. `CreateAnimation` returns the matching method set for `Alpha`, `Scale`, and `Translation`. [Frame types](../wow/frames.ts)
