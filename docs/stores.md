# Sharing state with `defineStore`

A [local counter](../examples/Counter.tsx) starts at zero each time its button mounts. The shared counter in this guide tracks attempts manually. It should keep its value when you leave the page, show the same total in a second view and survive a UI reload. Give the count to a store and keep temporary feedback in the view.

This example extends the [starter addon](getting-started.md). Add the counter to Home here, then build its [settings form](forms.md) in the next guide.

The standalone TSX examples use an explicit `createElement` import for the SDK repository’s JSX factory. The starter uses automatic JSX, so the snippets below omit that import.

## Define a store

Choose a stable ID. Kumi uses it to share one instance across the running addon and as the key for saved data. Calling `defineStore` declares the store. Its setup function runs when the instance opens.

**`src/modules/greeting/model/counter.store.ts`**

```ts
import { batch, computed, defineStore, readonly, ref } from "@kumi/state";

export const COUNTER_DEFAULTS = { alias: "Attempts", showTotal: true };

export const useCounterStore = defineStore(
    "attemptCounter",
    () => {
        const count = ref(0);
        const alias = ref(COUNTER_DEFAULTS.alias);
        const showTotal = ref(COUNTER_DEFAULTS.showTotal);
        const label = computed(() => (showTotal.value ? alias.value + ": " + count.value : alias.value));

        function increment(this: void) {
            return batch(() => {
                count.value += 1;
            });
        }

        return { count: readonly(count), alias, showTotal, label, increment };
    },
    { persist: { pick: ["count", "alias", "showTotal"] } },
);
```

The store exposes three kinds of data.

| Declaration | What the caller gets | How it changes |
| --- | --- | --- |
| `readonly(count)` | `counter.count`, a number | The public type allows reads. Call `counter.increment()` to change it. |
| `alias`, `showTotal` | A string and a boolean | Write a field or use `counter.$patch({ alias: "Pulls", showTotal: true })`. |
| `label` | A derived string | Kumi recomputes it when a dependency changes. Saving the source fields is enough. |

`batch` gives the button a `Result` it can check even for one change. A direct assignment to a persisted ref can throw on a rejected write. For several changes inside an action, put all assignments in the same `batch`.

## Register the store

Keep the existing greeting store. Add the counter to the same module's `stores` list.

**`src/modules/greeting/greeting.module.ts`**

```diff
+import { useCounterStore } from "./model/counter.store";
 import { useGreetingStore } from "./model/greeting.store";
```

**`src/modules/greeting/greeting.module.ts`**

```diff
-    stores: [useGreetingStore],
+    stores: [useGreetingStore, useCounterStore],
```

Registration opens the store after the module's providers and before its views. A registered store can call `inject` during setup. The starter's [greeting store](../templates/addon/src/modules/greeting/model/greeting.store.ts) captures `GreetingService` once and uses it from actions and `PLAYER_MONEY` events. A store without module dependencies can also open on its first call in a running addon.

## Bind the counter to Home

**`src/modules/greeting/ui/AttemptCounter.tsx`**

```tsx
import { ref, storeToRefs } from "@kumi/state";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";
import { Button } from "../../../shared/ui/Button";
import { useCounterStore } from "../model/counter.store";

export function AttemptCounter() {
    const counter = useCounterStore();
    const { label } = storeToRefs(counter);
    const feedback = ref("");

    function add() {
        const result = counter.increment();
        feedback.value = result.ok ? "" : result.reason;
    }

    return (
        <div className={styles.row}>
            <span className={styles.rowLabel} value={label} />
            <Button label="Add attempt" onClick={add} />
            <span className={styles.hint} value={feedback} />
        </div>
    );
}
```

Reading `counter.label` in a click handler gives you the current string. Destructuring `const { label } = counter` during setup would keep that one string. `storeToRefs(counter)` gives the view a live binding. Actions stay on the store.

Inside setup, read `label.value` directly or check `label.result` for a failure. Both `counter.label` and `storeToRefs(counter).label.value` expose the string. See [reactivity and hooks](reactivity-and-hooks.md).

Add the import and insert the counter above the greeting card.

**`src/modules/greeting/widgets/GreetingOverview.tsx`**

```diff
+import { AttemptCounter } from "../ui/AttemptCounter";
 import { GreetingCard } from "../ui/GreetingCard";
```

**`src/modules/greeting/widgets/GreetingOverview.tsx`**

```diff
         <div className={styles.overview}>
+            <AttemptCounter />
```

Open Home and click **Add attempt** twice. The label should read **Attempts: 2**. A second `<AttemptCounter />` would show the same number. Each view has its own feedback ref, so only the button that attempted a failed write reports it.

## Save state between sessions

The starter already configures `addon.savedVariables` in [kumi.config.ts](configuration.md). With the global name `MyAddonDB`, the counter writes to `MyAddonDB.attemptCounter`. Kumi updates that table on a successful commit. WoW writes the file at logout or `/reload`.

- Run `/reload` and open Home. The counter should still show **Attempts: 2**.
- To share the count only within the current session, omit the `persist` option.
- To keep separate totals per character, configure `addon.savedVariablesPerCharacter` and add `perCharacter: true` alongside `pick`. Changing the storage location does not migrate existing data.

Setup supplies defaults. Kumi then restores the selected refs before starting the store's deferred watchers and returning the instance. A missing field or a field of an incompatible type keeps its default. For example, an older record with only `count` and `alias` opens with `showTotal` enabled. Validate domain rules such as a nonempty name separately.

## Handle a failed write

### Read-only fields

Use `readonly(count)` to expose a ref through a read-only public type. An action can always write the original ref. The compiler erases direct calls to the SDK helper. Both `storeToRefs(counter).count` and the action share the same cell, including during hydration. Reading a field does not allocate a wrapper.

This is a static contract. TypeScript rejects direct assignment, replacement of a ref in the bindings table and patches containing visible keys outside the writable set. Lua has no read-only marker for these cells. Keep patches typed and avoid casts or untyped tables that hide keys. Computed fields still have no writable cell.

`$patch` groups writable fields into one batch and returns a `Result`. Check `result.ok` before reporting success. On failure, read `result.reason`. The [counter form](forms.md) passes that result back to the control that initiated the edit.

- A rejected write restores the store's pending persisted fields. Local refs, nonpersisted fields and external effects such as emotes are outside that rollback.
- Use `batchResult` when the callback itself returns a `Result`. Returning a failure aborts pending persisted writes, including those in an enclosing batch.
- If several stores commit in sequence and one fails, earlier successful commits stand. The failing store and the stores still waiting roll back. Keep fields that must commit together in one store.

## Incremental saves

After a complete record has been loaded or written, Kumi can save just the changed fields through `writeFields`. An adapter with only `write` receives full snapshots. Replacing a dictionary ref changes the whole field. For a large account-wide archive, make each character a separate entry instead.

[**`examples/archive.ts`**](../examples/archive.ts) uses `savedVariablesStorage` from `@kumi/wow` with its own key, `bags`. Match its global to your addon configuration. The archive owns that key exclusively. Direct writes bypass the state of a running store.

| Operation | Effect |
| --- | --- |
| `bags.readEntry("records", guid)` | Read a detached copy of one entry. A missing entry returns a successful result with `undefined`. The call leaves the other entries untouched. |
| `saveCharacter(guid, archive)` | Replace one character's entry through `writeEntry("records", guid, archive)`. Other characters keep their data. |
| `saveCharacter(guid, undefined)` | Remove that character's entry. |
| `bags.writeFields({ selected: guid })` | Validate and copy the supplied top-level fields together. Leave the other fields intact. |

Each call commits independently. Check its result before acting on the new data. For more on ownership, see [where to keep shared stores](project-structure.md#where-do-shared-stores-go).
