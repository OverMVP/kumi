# Stores

A store holds a piece of your addon's state and the actions that change it. Kumi stores work like Vue's Pinia setup stores.

## Define a store

```ts
import { computed, defineStore, readonly, ref } from "@kumi/state";

export const useCounter = defineStore("counter", () => {
    const clicks = ref(0);
    const doubled = computed(() => clicks.value * 2);

    function click(this: void) {
        clicks.value += 1;
    }

    return { clicks: readonly(clicks), doubled, click };
});
```

The setup function runs once. Return:

- **refs** (`ref(...)`) for state others may change, or `readonly(ref)` for state only the store's actions change. A ref compares by identity: [Comparing values](reactivity-and-hooks.md#comparing-values) covers lists and records that a source rebuilds on every change, and `shallowRef` for native objects;
- **computed values** for state derived from other state;
- **functions** as actions.

## Use a store

Call the store's function anywhere in the addon, in a component, another store or a widget:

```ts
const counter = useCounter();
counter.click();
print(counter.clicks);    // a plain number when you read it
```

`useCounter()` returns **the same store for the whole addon**, in every module, plugin and part loaded on demand.

For JSX, take the fields as refs so the view updates when they change:

```tsx
const { clicks, doubled } = storeToRefs(counter);
return <span value={computed(() => String(clicks.value) + " / " + String(doubled.value))} />;
```

## Read-only fields

`readonly(ref)` lets everyone read a field but only the store's own actions change it. Writing it from outside is an error. Use it for any field that has rules, so the rules cannot be skipped.

## Call services from actions

A store listed in a module's `stores` can get the module's services with `inject`:

```ts
export const useGreetingStore = defineStore("greeting", () => {
    const greetings = inject(GreetingService);
    const player = ref(greetings.player());
    const message = computed(() => greetings.message(player.value));
    return { player: readonly(player), message };
});
```

```ts
const metadata = { id: "greeting", providers: [GreetingService], stores: [useGreetingStore], exports: {} } as const;
```

Kumi opens these stores when the module starts, after its services. `inject` works only during setup.

## Save state between sessions

Pass `persist` with the fields to save:

```ts
export const useSettings = defineStore("settings", () => {
    const scale = ref(100);
    const enabled = ref(true);
    return { scale: readonly(scale), enabled: readonly(enabled) };
}, { persist: { pick: ["scale", "enabled"] } });
```

Kumi saves the fields in the SavedVariables named by `addon.savedVariables` in `kumi.config.ts`, under the store's ID. Before anyone reads the store, the saved values are already restored. Each change is saved right away; WoW writes the file at logout or `/reload`.

- Add `perCharacter: true` to save in `addon.savedVariablesPerCharacter` instead.
- Text, numbers, booleans, lists and records can be saved.
- A field saved with another type, or missing in older saved data, keeps its default.

## Incremental saves

`StoreStorage.writeFields(changes)` is optional. Kumi uses it for a subset of concrete fields after loading a complete record or successfully writing the first complete snapshot. A storage adapter that only implements `write` continues to receive full snapshots. Both setup stores and `createStateStore` support field patches. A setup-store batch stages the changed fields together and rolls back their refs if the write fails.

`savedVariablesStorage` exposes two direct operations for data owned by the caller.

| Operation | Scope of a write |
| --- | --- |
| `storage.writeFields({ selected, rank })` | Validate and copy the supplied fields before committing them together. Other fields retain their identity. |
| `storage.writeEntry("records", guid, archive)` | Copy one entry of a string-keyed dictionary. Passing `undefined` removes that entry. |

Use a distinct storage key for a manually managed [character archive](../examples/archive.ts). A direct write bypasses the state and rollback of any live store using that key. Two separate calls commit independently. When a dictionary is assigned to a store ref, the entire field is dirty. Choose `writeEntry` for explicitly partitioned data.

Lists, sparse slot maps and mixed legacy tables preserve their original Lua keys during hydration and saving. Numeric key `30` and string key `"30"` remain distinct. Empty lists and empty records both serialize as Lua tables. A missing value cannot be represented in a Lua field patch. Use a concrete replacement value or explicit entry removal.

## Change several fields at once

`batch` saves each changed store once.

```ts
function move(this: void, x: number, y: number): Result<void> {
    return batch(() => {
        positionX.value = x;
        positionY.value = y;
    });
}
```

`store.$patch({ a: 1, b: 2 })` does the same for writable fields from outside the store.

Use `batchResult` for a callback that returns a `Result`. A returned failure aborts pending persisted writes, including writes made by an enclosing batch. If a storage adapter fails during commit, Kumi restores that store and the stores still waiting to commit. Stores that already committed keep their changes.

```ts
import { batchResult } from "@kumi/state";

function applyPreset(this: void, preset: Preset): Result<void> {
    return batchResult(() => {
        profile.value = preset.profile;
        return applyLayout(preset.layout);
    });
}
```

## React to the game

A store can subscribe to WoW events while it is open:

```ts
useEvent("PLAYER_MONEY", () => { copper.value = greetings.money(); });
```

See [Reactivity and hooks](reactivity-and-hooks.md) for `useEvent`, `useNow`, `useCombat` and `useSlashCommand`.

## Where to keep a store

A store belongs to the feature that owns its data, in that feature's `model/` folder. When several features need the same data, give the data its own feature and import that feature's module. See [Project structure](project-structure.md#where-do-shared-stores-go).

## One detail about computed values

Inside a setup function, `computed(...).value` holds a `Result`, because a computation can fail. Outside the store, its fields are plain values. When two computed values need the same calculation, share a plain function:

```ts
const elapsed = () => clock.elapsed(start, now.value);
const session = computed(elapsed);
const best = computed(() => Math.max(longest.value, elapsed()));
```
