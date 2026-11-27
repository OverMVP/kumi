import { computed, currentScope, watch } from "../src/reactive-scope";
import { ref } from "../src/reactivity";
import type { OwnedReadonlyArray, OwnedRecord } from "../src/owned-collections";
import { createStore } from "./store-bindings";

/** Keep an atomically saved snapshot and expose bindings that only invalidate when their own field changes. */
export function createStoreSnapshot<State extends object>(defaults: Readonly<State>) {
    if (currentScope() === undefined) throw new Error("A store snapshot requires an active setup scope");
    const state = ref<Readonly<State>>(defaults);
    let current = defaults;
    const fieldKeys = Object.keys(defaults) as unknown as OwnedReadonlyArray<keyof State & string>;
    function read<Key extends keyof State>(key: Key): State[Key] {
        return (current as Record<string, unknown>)[key as string] as State[Key];
    }
    const { field, sync } = createStore<State>(read);

    function publish(next: Readonly<State>, keys: OwnedReadonlyArray<keyof State & string>) {
        if (next === current) return;
        const previous = current;
        current = next;
        for (const key of keys) {
            if (previous[key] !== next[key]) sync(key);
        }
    }

    // Setup-store persistence restores the snapshot before starting the immediate watch.
    watch(() => state.value, next => publish(next, fieldKeys), true);

    function select<Key extends keyof State & string>(key: Key) {
        const binding = field(key);
        return computed(() => binding.value);
    }

    function update(values: Partial<State>) {
        const previous = state.value;
        const keys = Object.keys(values) as unknown as OwnedReadonlyArray<keyof State & string>;
        if (!keys.some(key => previous[key] !== values[key])) return;
        const next = { ...previous as OwnedRecord<State>, ...values as OwnedRecord<Partial<State>> };
        state.value = next;
        // The persisted ref rejects before assignment. Publish only after the write succeeds.
        publish(next, keys);
    }

    return { state, select, update };
}
