# Reactivity and hooks

Kumi runs a component's setup when it mounts. A binding tracks the values it reads and updates the corresponding native property when they change. Pressing a button can change the label or disable the button without recreating the component.

## Refs and computed values

This button counts clicks locally and uses the starter's existing skin. It does not send an emote or change the saved greeting. Add the file below, then import `WaveButton` from `../ui/WaveButton` in [GreetingOverview.tsx](../templates/addon/src/modules/greeting/widgets/GreetingOverview.tsx) and place `<WaveButton />` next to `<GreetingCard />`.

**`src/modules/greeting/ui/WaveButton.tsx`**

```tsx
import { computed, ref } from "@kumi/state";
import { Button } from "../../../shared/ui/Button";

const LIMIT = 3;

export function WaveButton() {
    const count = ref(0);
    const label = computed(() => "Waves: " + count.value);
    const isAtLimit = computed(() => count.value >= LIMIT);

    function increment() {
        count.value++;
    }

    return <Button label={label} disabled={isAtLimit} onClick={increment} />;
}
```

Rebuild, reload and open Home. Press the new button three times. The label should read **Waves: 3** and the button should disable. A second instance starts at zero. Both buttons share the same limit. For a count that follows the player across views and reloads, move the state to a [store](stores.md).

| Need | Use | Read it as |
| --- | --- | --- |
| A writable local value | `ref(initial)` | `count.value` |
| A value calculated from reactive inputs | `computed(read)` | Read `total.value` in code or pass `total` directly to JSX. |
| An effect tied to a specific change | `watch(source, change)` | The callback runs on change. Set `immediate: true` in the options to run it initially as well. |
| An effect that tracks everything it reads | `watchEffect(effect)` | The initial run collects dependencies. A later run can read a different set. |

Import these helpers from `@kumi/state`. Set up computations and subscriptions inside a component, store or a hook called by one. Kumi releases subscriptions with their owner. Keep writes in actions and event handlers. A computed getter should only derive a value.

Pass a ref directly to `watch(count, change)` to observe its `.value` without a getter closure. For a projection or a changing source, pass a getter such as `watch(() => count.value > 0, change)`. Watching a computed ref now delivers the plain value.

### Reading a computed value

```ts
const health = ref(75);
const maximum = ref(100);
const percent = computed(() => (health.value / maximum.value) * 100);
const critical = computed(() => percent.value < 30);
watch(critical, showWarning);
```

A computed value refreshes on demand. Use `.value` for formulas and pass the ref directly to `watch`. Handle a missing value explicitly when absence is expected, for example when no target is selected.

### Expected failures and unexpected errors

Operations that can be declined return data. Use `Result<T>` for string diagnostics or `Either<Reason, T>` for typed decisions. A service chooses the code. A presentation hook translates it. A native adapter owns client access and restoration.

```ts
import { left, ok, type Either } from "@kumi/core";
import { computed, onErrorCaptured, ref } from "@kumi/state";

type GearError = "combat" | "no-pole";

function selectPole(inCombat: boolean, id?: number): Either<GearError, number> {
    if (inCombat) return left("combat");
    if (id === undefined) return left("no-pole");
    return ok(id);
}

export function useGearNotice() {
    const reason = ref<GearError | undefined>(undefined);
    const failed = ref(false);
    onErrorCaptured(() => {
        failed.value = true;
        // Forward the diagnostic to the module and addon.
    });
    const text = computed(() => {
        if (failed.value) return "Gear information is unavailable.";
        if (reason.value === "combat") return "Try again after combat.";
        return reason.value === "no-pole" ? "No fishing pole found." : "";
    });
    function choose(inCombat: boolean, id?: number) {
        const selected = selectPole(inCombat, id);
        reason.value = selected.ok ? undefined : selected.reason;
        return selected;
    }
    return { text, choose };
}
```

For a native function returning a plain value, `protect(read)` from `@kumi/wow` converts a thrown error into a failure. For a function already returning `Result<T>`, use `protectResult(operation, ...args)` to preserve the original result without nesting. The latter uses Lua pcall, so a thrown error can have less stack detail. Neither helper grants access to secret values or protected actions.

Register `onErrorCaptured(handler)` during setup. Reactive updates, watches, scoped next-tick jobs and `scope.report` propagate failures through the owning scopes. A handler receives a Failure with a reason and optional trace. Returning false consumes it. Otherwise it reaches the next handler, then the owning module's named `onError` handler and finally the addon's `onError`. Handlers in one scope run newest first. A failed handler forwards its own error. Disposing the scope discards its handlers.

Capture follows runtime ownership. Inline JSX helpers that share a view scope also share its handlers. Use a child scope for isolated work. Synchronous reads outside scheduled work and explicit setup or mount results remain the caller's responsibility. Return a failure from the operation or call `scope.report` once. A captured error does not roll back previous writes.

**Migrating from 1.6.0.** Replace ordinary `.result` reads with `.value`. For an expected error, let the operation return an explicit result. A getter returning a result can use `computed` and callers can narrow `.value.ok`. Map it to a display value before binding it to a native prop. The old `computedResult` export and checked property are no longer public.

Prefer `computed` for a value derived from other state. When an editable draft needs to reset on a selection change, use a ref and watch the selection.

```ts
const draft = ref("");
watch(selected, item => {
    draft.value = item?.name ?? "";
}, { immediate: true });
```

An immediate watch in a setup store can run after hydration. It cannot supply an eager snapshot to code that runs earlier in setup.

Pass a ref directly when a control displays its current value. Use `storeToRefs` to keep store fields reactive when destructuring.

See [the message fade](best-practices.md#share-descriptions-keep-playback-local) for a watcher tied to one signal. A change to the balance should never replay that animation.

### Comparing values

Ordinary refs use identity. Assigning a fresh array can notify a list even when the items are unchanged. Mutating a nested property in place can leave the same reference and skip an expected update.

- Use `shallowRef` from `@kumi/state` to make identity comparison explicit for native frames, maps and other handles.
- Use `deepRef` from `@kumi/wow` for small snapshots of plain data when the producer routinely rebuilds equivalent arrays or records. It compares assignments. It does not observe edits made inside an existing object.
- For a derived list, pass `{ equals: structuralEquals }` to `computed`. The comparison can avoid a downstream update. The producer still pays to construct its next snapshot.

**`src/modules/party/model/visibleSlots.ts`**

```ts
import { deepRef } from "@kumi/wow";

export function useVisibleSlots() {
    const slots = deepRef(["party1", "party2"]);

    function replace(next: string[]) {
        slots.value = next;
    }

    return { slots, replace };
}
```

Replacing the slots with another `["party1", "party2"]` preserves the old value. Reversing the order changes it. Never reuse and mutate the array currently held by the ref.

`structuralEquals` walks accessible plain tables up to a depth of eight and a total of 2,048 tables. At either limit it conservatively reports change. Native objects with metatables retain identity semantics. Restricted values always count as changed. A custom comparator replaces the default comparison, so use one only for data you can safely compare. The option `equals: false` forces notification on each write or recomputation.

### Deferred work and scope

Kumi installs the active scope while a component, store or owned view runs its setup. A frame job, timer or event handler can fire later when there is no active setup. Creating a `computed` there can produce `Reactive subscriptions require an active scope` on its first read.

For example, prepare the font size once in the parent component. A job that mounts equipment labels later can pass that same ref to every label.

```tsx
function useLevelLabel(scale: ReadonlyRef<number>) {
    const fontSize = computed(() => Math.round(14 * scale.value));
    return function renderLabel(level: ReadonlyRef<string>) {
        return <span value={level} fontSize={fontSize} />;
    };
}
```

If a calculation belongs to one label, declare it inside the render callback passed to `attachView`. That callback runs with the new view's scope. Keep writes in handlers and let Kumi dispose of the bindings with their owner.

## Bindings in JSX

A native prop takes a ref, a computed value or a getter. In a Kumi addon build, a simple scalar expression on a typed binding can read a ref directly.

WaveButton passes `disabled={isAtLimit}` directly. The compiler also recognizes `disabled={count.value >= LIMIT}` as a live binding. Moving the comparison to a plain local variable in setup would take a snapshot. For a simple ref, pass it directly, as in `shown={active}`. Scalar fields on a stable setup store also stay live in these bindings, for example `width={settings.width + 8}`. Ordinary object fields keep their normal evaluation order.

The compiler accepts scalar `opacity`, `shown`, `width`, `height`, `nativeScale`, `fontSize`, `value`, `color`, `src`, `nativeDesaturated`, `disabled`, `checked`, `min` and `max` when the expected type accepts a matching Kumi ref. This includes styled components with a matching `Binding<T>` prop. Use local constant refs or stable parameters, literals, arithmetic, comparisons, boolean operators and conditionals. Plain data objects keep ordinary JavaScript semantics.

Name a projection before JSX, for example `const amount = computed(() => formatMoney(gold.value))`. Bind it with `value={amount}`. Event handlers, keys and plain scalar props retain their own contracts.

A native binding that consumes a simple scalar expression once can use a lightweight getter. Shared computed values keep their cache.

### What an update costs

Kumi uses a dependency graph inspired by Alien Signals. An effect reading the same sources in the same order can reuse its links. A computed value with no live readers can wait until the next read. A stable result can spare downstream subscribers another run.

This describes the graph. Creating a fresh list, formatting a label or allocating a table inside your callback still has a cost. Repeated changes before a scheduled flush can settle together. Keep an explicit event count when every occurrence matters. See [allocation best practices](best-practices.md).

## Reactive JSX checks

`npm run check` reports `KUMI001` for eager reads that can turn changing fields into dependencies of a keyed list. A row's setup can run while the list collects dependencies. Reading a ref there can tie the whole list to that field.

- Keep membership in the list source. Key rows by a stable identifier and bind changing values inside each row.
- Pass a ref through setup. Use `isRef(value)` from `@kumi/state` to recognize it. Checking `"value" in value` can invoke a getter in Lua.
- Use a getter for a field that needs a function call, such as `min={() => settings.minimumFor(id)}`. The row then observes its own limit.

The checker covers direct reads and one synchronous selector body. A clean TypeScript-only check does not exercise these diagnostics.

## Shared sources

The [unit model example](best-practices.md#share-a-model-across-a-group) shows how several consumers can share one source. Pick a factory based on how the reading changes.

| Factory from `@kumi/core` | When to use it |
| --- | --- |
| `createSharedSource(setup, keyOf?)` | A group of refs, subscriptions or a complete model for each key |
| `createSharedComputed(read)` | A cached calculation over existing refs for each key |
| `createFrameSource(options)` | An initial read followed by refreshes scheduled from events |

For example, the following hook takes a service method that returns a readable level for a target or focus unit. Call the hook in a parent setup and pass its return value to the rows. A child calls `const level = acquire("target")` once during setup and binds the returned ref. Use an arrow to preserve the receiver when passing a service method.

**`src/modules/party/model/levels.ts`**

```ts
import { createFrameSource } from "@kumi/core";
import { useEvent } from "@kumi/wow";
import { useUnitOwnerChange } from "kumi/ui";

export function useLevels(read: (this: void, unit: string) => number) {
    return createFrameSource<string, number>({
        label: "roster.level",
        read,
        subscribe(unit, invalidate, reset) {
            useEvent("UNIT_LEVEL", invalidate, { unit });
            useUnitOwnerChange(unit, () => reset(0));
        },
    });
}
```

The first acquisition reads immediately. Several notifications before the pending job runs share one refresh. A change of occupant clears the preceding value to zero before requesting a fresh one. For party slots, handle `GROUP_ROSTER_UPDATE` in the roster owner. `useUnitOwnerChange` covers target and focus changes but does not track party membership. The final consumer releases its key and cancels pending work. Disposing the parent releases all remaining keys.

## Hooks

Import the following hooks from `@kumi/wow`. Call them during component or store setup.

| Hook | What it does |
| --- | --- |
| `useEvent(event, handler)` | Runs `handler` for a WoW event. |
| `useEvents(events, refresh, options?)` | Calls `refresh()` when any event in the list fires. Duplicate names in one list register once. |
| `useNow(seconds, enabled?)` | A ref with the game time, updated every `seconds` while the optional predicate is true. |
| `useCombat()` | A ref that is `true` during combat. |
| `useScreenSize()` | Returns `{ size, refresh }` for `UIParent` width, height and local pixel size. Unreadable dimensions are `undefined`. |
| `useFramePixel(readScale)` | Returns `{ pixel, bind, refresh }`. Pass `bind` as the owned frame's ref and read its reactive scale in `readScale`. |
| `useSlashCommand(["/myaddon"], handler)` | Registers a slash command. |
| `useHotkeys(actions, options)` | Runs shortcuts for a visible frame or listens for player-assigned WoW binding commands. |
| `useKeyCapture(onKey, options)` | Receives every key, mouse button and wheel step on a shown frame as a binding chord, for a quick keybind mode. |
| `onCleanup(fn)` | Runs `fn` when the component or store goes away. |
| `useWindow()` | Opens, closes and navigates the addon window. |
| `usePlugins()` | Lists plugins and turns them on or off. |

For a working example, [the Playtime store](../templates/addon/src/modules/playtime/model/playtime.store.ts) uses `useNow(1)` to display elapsed time and saves the session record on logout. Pass a predicate such as `useNow(0.5, () => restoring.value)` to pause a clock when the activity ends. A paused consumer keeps its last sample. Equal intervals share a ticker until the final active subscriber leaves.

`useCombat()` shares a signal and a pair of event subscriptions for the addon lifetime. Bind it where needed. Page components also have [activation hooks](windows-and-pages.md).

## Keyboard shortcuts

Import `useHotkeys` from `@kumi/wow`. The frame scope returns a ref for an addon-owned JSX frame.

**`src/shared/ui/SettingsPanel.tsx`**

```tsx
import type { UINode } from "@kumi/core";
import { useHotkeys } from "@kumi/wow";

export function SettingsPanel(props: { readonly children: UINode; focusSearch(this: void): void }) {
    const keys = useHotkeys({ "CTRL-F": props.focusSearch }, { scope: "frame" });
    return <div ref={keys}>{props.children}</div>;
}
```

Frame shortcuts run outside combat, while the bound frame is visible and no edit box owns keyboard focus. Kumi picks the foremost visible frame registered with the hook. Use `enabled: () => ...` to suspend a shortcut while another dialog is open. Chords use WoW key names such as `F1`, `ENTER`, and `NUMPADPLUS` with optional `ALT`, `CTRL`, `SHIFT`, and `META`. Held keys run once per press. Keys normally reach the game as well. Set `consume: true` to reserve a matched press and its release for the frame handler. Use the window dismissal stack for Escape.

Use `MOUSEWHEELUP` and `MOUSEWHEELDOWN` in a frame shortcut for local wheel input. Attach the ref to a dedicated, unprotected frame, separate from any scroll view. WoW routes the wheel to the frame under the pointer. Each native event dispatches at most one action, including when its delta spans several steps. A reactive `enabled` predicate turns wheel capture on or off. While enabled the frame receives both directions, including unmatched modifiers. Keyboard focus in an edit box and combat suppress the actions. This does not assign a global binding.

For an addon-wide shortcut with an exclusive key, let the player assign a WoW binding. Register the commands during store setup so they work while the addon window is closed.

**`src/app/useSettingsShortcut.ts`**

```ts
import { useHotkeys, useWindow } from "@kumi/wow";

export function useSettingsShortcut() {
    const window = useWindow();
    useHotkeys(
        {
            OPEN_SETTINGS: () => {
                window.toggle("/settings");
            },
        },
        { scope: "global", dispatcher: "MyAddon_OnBinding" },
    );
}
```

Call `useSettingsShortcut()` once inside the starter's [commands store](../templates/addon/src/app/commands.store.ts). The shortcut toggles the window and selects Settings when opening it.

Place `Bindings.xml` at the project root. Kumi copies it into the built addon for the client to load.

**`Bindings.xml`**

```xml
<Bindings>
    <Binding name="MY_ADDON_OPEN_SETTINGS" category="ADDONS">
        if MyAddon_OnBinding then MyAddon_OnBinding("OPEN_SETTINGS") end
    </Binding>
</Bindings>
```

Use an addon-unique dispatcher name. WoW owns the key assignment and invokes the command, including in combat. Protected actions still use the native secure binding and action APIs. Each hotkey's registration follows its component or store scope.
