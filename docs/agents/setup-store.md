# Setup store contract

`defineStore(id, setup)` and `storeToRefs(store)` support in-memory setup stores. Pass `{ persist: { pick, storage } }` as a third argument to save selected refs with a synchronous `StoreStorage` adapter. See also [Form and store values](../form-values.md).

## Define the store in the feature model

A setup store owns reactive state, computed values, watches and actions on that state. Services coordinate WoW events, secure actions, host I/O and the module lifecycle. Views receive the store or selected bindings through one props object. Shared controls receive props and callbacks.

```ts
import { serviceToken } from "@kumi/core";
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

export type QuickBarStoreFactory = ReturnType<typeof defineQuickBarStore>;
export const QuickBarStore = serviceToken<QuickBarStoreFactory>("quick-bar/store");
```

Outside setup, read and write state as `store.slots` and call actions as `store.addSlot()`. Successful computed values are readonly properties such as `store.canAdd`. Use `storeToRefs(store)` for reactive JSX bindings. Keep the existing standalone `computed` result contract and use the same reactive dependency graph. A setup or read failure must reach the owning runtime with the store ID and the original diagnostic.

## Inject the factory and choose its owner

Register the **factory** as a provider in `@Module` and inject its token. Resolving the provider creates the factory. Setup, persistence reads and watches start on the first successful call for an active owner.

```ts
import { Inject, Injectable, moduleScope, type RuntimeScope } from "@kumi/core";
import { QuickBarStore, type QuickBarStoreFactory } from "../model/quick-bar.store";

@Injectable()
export class QuickBarService {
    constructor(
        @Inject(QuickBarStore) private readonly useStore: QuickBarStoreFactory,
        @Inject(moduleScope) private readonly owner: RuntimeScope,
    ) {}

    openStore() {
        return this.useStore(this.owner);
    }
}
```

In `quick-bar.module.ts`, register a named factory provider. Keep the SavedVariables adapter in `api/storage.ts`.

```ts
import { Module, ModuleType, moduleScope } from "@kumi/core";
import { createQuickBarStorage } from "./api/storage";
import { defineQuickBarStore, QuickBarStore } from "./model/quick-bar.store";
import { QuickBarService } from "./services/quick-bar.service";

function createQuickBarStoreFactory(this: void) {
    return defineQuickBarStore(createQuickBarStorage());
}

const metadata = {
    id: "quick-bar",
    providers: [
        { provide: QuickBarStore, inject: [], useFactory: createQuickBarStoreFactory },
        QuickBarService,
    ],
    exports: { quickBar: QuickBarService },
} as const;

@Module(metadata)
export class QuickBarModule extends ModuleType<typeof metadata> {}
```

Open the store from feature activation or when mounting its first consumer, after the TOC-declared SavedVariables are ready. Pass the same instance to the editor and HUD. Reserve `moduleInput` for dependencies supplied by the host at the composition boundary.

- Within one owner, one store ID resolves to one instance, with stable field refs and action identities. Give a genuinely shared store a common owner and pass the same instance to all of its consumers.
- A feature that must stop its watches on disable uses its activation scope. A store owned by the module scope lasts until that scope is disposed.
- A failed setup or hydration must leave the store unopened and cancel partial subscriptions. Report circular initialization with the chain of store IDs.
- The optional third parameter persists only the declared state keys. Restore before notifying watches, including immediate watches. Exclude computed values, actions and transient state. A rejected write leaves the published state unchanged. Preserve `false` and `0` on hydration and handle missing fields from older saved data.
- Pass bindings into JSX. Use a scoped context provider when a subtree genuinely needs a local value. A store passed as a dependency needs no JSX provider.

## Check the implementation

- Verify that defining a factory and resolving its module provider leave setup and storage untouched. Resolve the same ID twice in one owner and in two different owners.
- Check lazy computed reads, reactive JSX bindings, disposal and a failed setup followed by a retry. Exercise object properties named like store actions on ordinary user types.
- Compile the public entry through the native compiler and run the same checks in Lua 5.1. Check saved data with missing keys, `false` and `0`, then confirm that a rejected save leaves the mounted UI unchanged.
- Enforce mechanical placement and import rules in ESLint. The starter currently rejects host table access, frame helpers and secret guards from views, models and services. Keep the examples in the template as the reference when implementing a new feature.
