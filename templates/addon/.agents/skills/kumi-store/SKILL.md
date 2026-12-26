---
name: kumi-store
description: Create or change a Kumi store (defineStore) - state, computed values, actions that call services, saving to SavedVariables, batch updates, events and timers. Use when adding state, settings or saved data to a Kumi addon.
---

# Write a store

Use independent refs for fields that change independently. Group related writes in a batch. Storage with `writeFields` receives concrete field patches once a complete record exists. Replacing a record ref still dirties the whole field. Keep a manually partitioned archive on a dedicated storage key and write one GUID with `writeEntry` through the API layer. Preserve sparse numeric keys and string metadata when migrating.

```ts
// src/modules/loot/model/loot.store.ts
import { batch, computed, defineStore, inject, readonly, ref } from "@kumi/state";
import { useEvent } from "@kumi/wow";
import { LootService } from "../services/loot.service";

export const useLootStore = defineStore("loot", () => {
    const loot = inject(LootService);          // register this store in the module's stores
    const start = ref(loot.money());
    const copper = ref(loot.money());
    const best = ref(0);

    useEvent("PLAYER_MONEY", () => { copper.value = loot.money(); });

    const gained = computed(() => loot.gained(start.value, copper.value));

    function reset(this: void) {
        return batch(() => {                   // one save, rolled back together on failure
            start.value = copper.value;
            best.value = 0;
        });
    }

    return { gained, best: readonly(best), start: readonly(start), reset };
}, { persist: { pick: ["best", "start"] } });
```

For an operation without shared state, capture the service in a model hook called during module UI setup. Return a callback using the captured instance. Keep service imports and direct `inject()` calls out of UI and widgets. File routes use the window module's imports, while module pages, extensions and views use their declaring module.

Steps:

1. Put the store in the owning feature's `model/` and list it in that module's `stores`.
2. Return refs for state, `readonly(ref)` for state with rules, `computed` for derived state, functions for actions.
3. Save fields with `persist: { pick: [...] }`; add `perCharacter: true` for per-character data. The addon's `savedVariables` in `kumi.config.ts` holds them.
4. Actions call services. Never call WoW from a store; add an `api/` function and a service method.
5. Read it anywhere with `useLootStore()`. In JSX use `const { gained } = storeToRefs(useLootStore())`.

Notes:

- In setup, `computed(read).value` is the plain value. Read it directly from another computed. Use `.result` for checked reads, or `computedResult` if the getter already returns a `Result`. Observe a ref with `watch(source, callback)`.
- A ref compares by identity. A list or a record that a computed value rebuilds on every change notifies its readers each time, so give it a content comparison: `computed(read, { equals: structuralEquals })` with `structuralEquals` from `@kumi/wow`, or `deepRef`. Keep native frames and regions in `shallowRef`.
- A store used by several features stays in the feature that owns the data; others import that feature's module.
- `store.$patch({ ... })` writes several writable fields from outside.
