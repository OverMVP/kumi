import { ref, type ReadonlyRef, type Ref } from "../src/reactivity";

export function createStore<State extends object>(read: <K extends keyof State>(this: void, key: K) => State[K]) {
    const fields = new Map<keyof State, Ref<State[keyof State]>>();

    function field<K extends keyof State>(key: K): ReadonlyRef<State[K]> {
        let value = fields.get(key);
        if (!value) {
            value = ref(read(key));
            fields.set(key, value);
        }
        return value as ReadonlyRef<State[K]>;
    }

    function sync(key?: keyof State) {
        if (key !== undefined) {
            const value = fields.get(key);
            if (value) value.value = read(key);
            return;
        }
        for (const [field, value] of fields) value.value = read(field);
    }

    return { field, sync };
}
