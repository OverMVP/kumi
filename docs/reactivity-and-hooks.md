# Reactivity and hooks

## Refs and computed values

```ts
import { computed, ref, watch } from "@kumi/state";

const count = ref(0);                         // a value that can change
const label = computed(() => count.value + " items");   // follows count
count.value = 5;                              // label updates
```

- `ref(value)` holds a value. Read and write it through `.value`. A new value that is not identical to the old one notifies the readers, see [Comparing values](#comparing-values).
- `computed(() => ...)` recalculates when a ref it read changes. Its `.value` is a `Result`: check `.ok` before using `.value.value`, or pass the computed value straight to JSX, which handles it. `computed(read, { name, equals })` takes a comparison of its own.
- In a native binding, `<div width={computed(() => size.value)} />` can forward `size` directly when it is a stable Kumi ref with a compatible scalar type. This also applies to an untyped local constant with just that binding as its only use. Shared computations and custom comparators keep their own reactive nodes. Prefer `<div width={size} />` when you already have the ref.
- `followRef(() => ...)` holds the current value of a getter as a plain ref, without the `Result` of a computed value. It takes `{ equals }`, see [Comparing values](#comparing-values).
- `watch(() => source, next => { ... })` runs code after the source changes.
- `watchEffect(() => { ... })` reruns when a value it reads changes. A computed that keeps its value can skip the downstream run.

Use `runUntracked(read, protect)` from `@kumi/core` for an incidental read inside a reactive callback. For example, `runUntracked(() => settings.scale, scope.protect)` returns a `Result` without subscribing the caller to scale changes. Tracking resumes when the callback exits.

### Comparing values

A ref compares a new value with the old one by identity. Writing a new array or record with the same content still notifies every reader. `shallowRef(value)` is the explicit name for that: use it where identity is the point, such as a native frame, a region, a map, or any value a reader should see replaced even when it looks the same.

When a source rebuilds a list or a record on every change and the content rarely changes, compare the content instead:

```ts
import { computed, shallowRef } from "@kumi/state";
import { deepRef, structuralEquals } from "@kumi/wow";

const frame = shallowRef<Frame | undefined>(undefined);    // identity
const ids = deepRef([1, 2, 3]);                            // ids.value = [1, 2, 3] changes nothing
const rows = computed(() => build(), { equals: structuralEquals });
const names = followRef(() => build(), { equals: structuralEquals });  // a plain value, not a Result
```

`followRef(read, options?)` suits a control that binds a plain value, such as `<Toggle value={followRef(() => bar().enabled)} />`, or a list that a keyed `.map` reads. The ref reads the getter once without tracking and then follows it with an effect owned by the current scope, so a component that creates it inside a keyed `.map` does not subscribe that map to the getter's sources. Without an active scope it keeps the first value. A computed value is cheaper to hold (about 480 B against about 720 B in the Lua benchmark) and a bare getter cheaper still (about 170 B), but the getter keeps no cache and the computed value hands out a `Result`.

`structuralEquals` compares arrays and plain records by their items. Anything else is compared by identity: a native frame, a map, a class instance, a function, and a secret value, which always counts as changed. A table with a metatable is never walked, so a frame inside a record stays a frame. A comparison reads at most 2048 tables to a depth of eight, and a larger or deeper value counts as changed, so a reader runs once more than it needed to. It never reads inside an opaque or restricted value.

This matters for a reactive keyed `.map`. The map runs again whenever its source notifies. A row whose root holds a `ref` or `nodeRef` is mounted again each time, because a new callback never equals the old one, so a source that rebuilds its array on every change rebuilds every row with it. Compare the source by content, or derive a primitive key first.

The setup of every component built inside the map runs inside it too, so a ref that a component reads while it is set up becomes a dependency of the whole map. `"value" in x` and `x.value !== undefined` read the ref in Lua, because a ref's value is a getter. Use `isRef(x)` to tell a ref from an array or a record: it recognizes refs, computed values and their views without reading them.

A comparison you pass to a computed value replaces the comparison of its scope. In a view the scope's comparison is `secretSafeEquals`, which counts a secret value as changed, so write yours the same way. `structuralEquals` does.

`computed(read, { equals: false })` makes every recomputation a change, as `equals: false` does for a ref.

### Bindings in JSX

A native prop takes a ref, a computed value or a getter. In a Kumi addon build, a simple scalar expression on a typed binding can read a ref directly.

```tsx
const active = ref(true);
const size = ref(24);
const panel = <div opacity={active.value ? 1 : 0.5} width={size} />;
const icon = <texture shown={active.value} src={123} />;
```

`shown={active.value}` forwards the ref when its type fits. The conditional becomes a lazy getter without a separate cache. Only the branch that runs supplies dependencies. Disposal releases the binding. Reading a ref into a local number during setup still takes a snapshot.

The compiler accepts scalar `opacity`, `shown`, `width`, `height`, `nativeScale`, `fontSize`, `value`, `color`, `src`, `nativeDesaturated`, `disabled`, `checked`, `min` and `max` when the expected type accepts a matching Kumi ref. This includes styled components with a matching `Binding<T>` prop. Use local constant refs or stable parameters, literals, arithmetic, comparisons, boolean operators and conditionals. Plain data objects keep ordinary JavaScript semantics.

Use an explicit getter for calls, nested property paths, mutable sources or spread attributes. For example, write `value={() => formatMoney(gold.value)}` on a native label. Pass `derived(() => formatMoney(gold.value))` to a component expecting a binding. Event handlers, keys and plain scalar props retain their own contracts.

The compiler turns an inline `computed(() => ...)` in a JSX attribute into a getter ref (`derived`) when the attribute also takes the plain value, so existing code gets the saving without changes. A computed kept in a variable stays a computed: its cache is shared by every reader. Use `derived(() => ...)` to pass a getter where a component expects a ref.

Kumi runs watchers together in one reactive flush per frame, after the events of that frame and before it is drawn. Several changes in a row cause one update, and a chain of updates, such as a watcher that writes another ref, finishes in the same flush. A watcher that read no ref during its first run can never run again, so Kumi releases it right away.

Every update path is free of temporary tables: changing a ref that drives a binding allocates nothing in Lua, so the garbage collector has no work from ordinary UI updates.
Computed values retain their successful result while its payload compares equal. An explicit `equals: false` on a ref still forces its subscribers to update. WoW runtimes treat opaque native payloads as changed without comparing them.

A computed value that no watcher or binding reads is not notified of writes. When code reads it, it checks whether any of its refs changed since the last read, and recomputes only then. A computed that loses its last watcher returns to this mode, so a store getter costs nothing on writes while no view shows it. Recomputing a value that turns out equal allocates nothing.

## Reactive JSX checks

`kumi check` reports `KUMI001` on eager ref reads in JSX. It also checks the setup of components reached from reactive keyed rows, including direct reads of reactive store fields and local parameterless selectors. Keep the list source reactive and bind the individual field inside each row.

```tsx
function Setting({ id }: { readonly id: string }) {
    const minimum = computed(() => settings.minimumFor(id));
    return <input type="range" label="Height" min={minimum} max={48} value={height} />;
}

return <>{visibleRows().map(id => <Setting key={id} id={id} />)}</>;
```

Use the item's identity as the key. A field value or slider limit can change while its control stays mounted. The check inspects direct reads and one synchronous selector body. Regular TypeScript diagnostics are available on their own with `kumi check --types-only`.

## Shared sources

Define a source once in a store or parent setup. Acquire it once per consumer during setup. Read the returned ref inside bindings. Calling the acquisition function inside a getter would add a lease on every read.

```ts
const useLevel = createFrameSource<string, number>({
    label: "roster.level",
    work: { priority: "normal" },
    read: unit => service.level(unit),
    subscribe(unit, invalidate, reset) {
        useEvent("UNIT_LEVEL", invalidate, { unit });
        useUnitOwnerChange(unit, () => reset(0));
    },
});
// Called in two different view setups under this store
const level = useLevel("party1");
```

The first acquisition reads immediately. Event bursts queue a single job under the owner's scheduling policy. Reset clears stale data immediately, then schedules a read. The last release cancels pending work, disposes listeners and evicts the key. Disposing the owner retires all keys even if a consumer lives longer.

Use `createSharedComputed(key => read(key))` for a lazy computation over existing refs. Its value is a Result. Use `createSharedSource(setup, keyOf)` for a group of readings and derived values, optionally calling `useFrameSource(input, options)` inside setup. Equal keys must describe the same input for the entire lease. For an aura, include polarity, unit and spell in the key. Keep each widget's stack threshold, timer visibility, refs and native regions in that widget. Only pass readable values to comparisons and keys.

## Hooks

Call hooks during the setup of a component or a store. They stop when the component unmounts or the store closes.

| Hook | What it does |
| --- | --- |
| `useEvent(event, handler)` | Runs `handler` for a WoW event. |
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

```ts
export const useClock = defineStore("clock", () => {
    const now = useNow(1);
    const inCombat = useCombat();
    useEvent("PLAYER_LEVEL_UP", level => { print("Level " + String(level)); });
    return { now, inCombat };
});
```

Page components have two more hooks, `onActivated` and `onDeactivated`. See [Windows and pages](windows-and-pages.md).

Pass a reactive predicate to `useNow` when time only matters during an activity. A disabled caller keeps its last sample. Equal intervals share a native ticker, which is cancelled once its final subscriber leaves.

```ts
const now = useNow(0.5, () => restoring.value);
```

For an elapsed clock, `formatClock` from `@kumi/utils` displays `00:42`, `59:59` or `1:00:00`. It truncates fractional seconds without changing the rounding or total-minutes behavior of `formatDuration`.

`useCombat()` shares a signal and one pair of combat event subscriptions for the addon lifetime. Use a binding or watcher for a local combat response.

## Keyboard shortcuts

Import `useHotkeys` from `@kumi/wow`. The frame scope returns a ref for an addon-owned JSX frame.

```tsx
function SettingsPanel(props: { readonly children: UINode; focusSearch(this: void): void }) {
    const keys = useHotkeys({ "CTRL-F": props.focusSearch }, { scope: "frame" });
    return <div ref={keys}>{props.children}</div>;
}
```

Frame shortcuts run outside combat, while the bound frame is visible and no edit box owns keyboard focus. Kumi picks the foremost visible frame registered with the hook. Use `enabled: () => ...` to suspend a shortcut while another dialog is open. Chords use WoW key names such as `F1`, `ENTER`, and `NUMPADPLUS` with optional `ALT`, `CTRL`, `SHIFT`, and `META`. Held keys run once per press. Keys normally reach the game as well. Set `consume: true` to reserve a matched press and its release for the frame handler. Use the window dismissal stack for Escape.

For an addon-wide shortcut with an exclusive key, let the player assign a WoW binding. Register the commands during store setup so they work while the addon window is closed.

```ts
const window = useWindow();
useHotkeys({ OPEN_SETTINGS: () => { window.toggle(); } }, {
    scope: "global",
    dispatcher: "MyAddon_OnBinding",
});
```

Place `Bindings.xml` at the project root. Kumi copies it into the built addon for the client to load.

```xml
<Bindings>
    <Binding name="MY_ADDON_OPEN_SETTINGS" category="ADDONS">
        if MyAddon_OnBinding then MyAddon_OnBinding("OPEN_SETTINGS") end
    </Binding>
</Bindings>
```

Use an addon-unique dispatcher name. WoW owns the key assignment and invokes the command, including in combat. Protected actions still use the native secure binding and action APIs. Each hotkey's registration follows its component or store scope.
