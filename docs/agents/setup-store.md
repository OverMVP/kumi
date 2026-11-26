# Setup store contract

This is the implementation contract for the planned `defineStore` and `storeToRefs` APIs. The current public state API is documented in [Form and store values](../form-values.md).

## Define the store in the feature model

A setup store owns reactive state, computed values, watches and actions on that state. Services coordinate WoW events, secure actions, host I/O and the module lifecycle. Views receive the store or selected bindings through one props object. Shared controls receive props and callbacks.

```ts
import { computed, defineStore, ref, watch, type StoreStorage } from "@kumi/state";

export function defineQuickBarStore(storage: StoreStorage<{ slots: number }>) {
    return defineStore("quick-bar", () => {
        const slots = ref(6);
        const selectedSlot = ref(1);
        const canAdd = computed(() => slots.value < 10);

        watch(() => slots.value, count => {
            if (selectedSlot.value > count) selectedSlot.value = count;
        });

        function addSlot() {
            if (slots.value < 10) slots.value += 1;
        }

        return { slots, selectedSlot, canAdd, addSlot };
    }, { persist: { storage, pick: ["slots"] } });
}
```

Outside setup, read and write state as `store.slots` and call actions as `store.addSlot()`. Successful computed values are readonly properties such as `store.canAdd`. Use `storeToRefs(store)` for reactive JSX bindings. Keep the existing standalone `computed` result contract and use the same reactive dependency graph. A setup or read failure must reach the owning runtime with the store ID and the original diagnostic.

## Inject the factory and choose its owner

Bind the **factory** as a module input. Binding stores the function. Setup, persistence reads and watches start on the first successful call for an active owner. The module input is required by services that inject it.

```ts
import { Inject, Injectable, moduleInput, moduleScope, type RuntimeScope } from "@kumi/core";
import type { defineQuickBarStore } from "../model/quick-bar.store";

type QuickBarStoreFactory = ReturnType<typeof defineQuickBarStore>;
export const quickBarStoreInput = moduleInput<QuickBarStoreFactory>("quick-bar/store");

@Injectable()
export class QuickBarService {
    constructor(
        @Inject(quickBarStoreInput) private readonly useStore: QuickBarStoreFactory,
        @Inject(moduleScope) private readonly owner: RuntimeScope,
    ) {}

    openStore() {
        return this.useStore(this.owner);
    }
}
```

In the addon's composition root, call `modules.bind(quickBarStoreInput, defineQuickBarStore(storage))` from `startAddon(..., { prepare })`. The app's `api/` slice can supply `savedVariablesStorage` from `@kumi/wow`. Wait for the TOC-declared SavedVariables global to become available before resolving a store that needs it. Open the store from the feature's activation or when mounting its first consumer. Pass that same instance to the editor and HUD.

- Within one owner, one store ID resolves to one instance, with stable field refs and action identities. Give a genuinely shared store a common owner and pass the same instance to all of its consumers.
- A feature that must stop its watches on disable uses its activation scope. A store owned by the module scope lasts until that scope is disposed.
- A failed setup or hydration must leave the store unopened and cancel partial subscriptions. Report circular initialization with the chain of store IDs.
- The optional third parameter persists only the declared state keys. Restore before notifying watches, including immediate watches. Exclude computed values, actions and transient state. A rejected write leaves the published state unchanged. Preserve `false` and `0` on hydration and handle missing fields from older saved data.
- Pass bindings into JSX. Use a scoped context provider when a subtree genuinely needs a local value. A store passed as a dependency needs no JSX provider.

## Check the implementation

- Verify that defining and binding a factory do not call setup or touch storage. Resolve the same ID twice in one owner and in two different owners.
- Check lazy computed reads, reactive JSX bindings, disposal and a failed setup followed by a retry. Exercise object properties named like store actions on ordinary user types.
- Compile the public entry through the native compiler and run the same checks in Lua 5.1. Check saved data with missing keys, `false` and `0`, then confirm that a rejected save leaves the mounted UI unchanged.
- Enforce mechanical placement and import rules in ESLint. The starter currently rejects host table access, frame helpers and secret guards from views, models and services. Keep the examples in the template as the reference when implementing a new feature.
