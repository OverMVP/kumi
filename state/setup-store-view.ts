import type { ReadonlyRef, Ref } from "../src/reactivity";

/** @internal The Lua implementation reads the same tables directly via a metatable. */
export function createSetupStoreView(
    fields: Record<string, unknown>,
    refs: Record<string, ReadonlyRef<unknown>>,
    cells: Record<string, Ref<unknown>>,
): object {
    for (const key of Object.keys(refs)) {
        const source = refs[key];
        const cell = cells[key];
        Object.defineProperty(fields, key, {
            enumerable: true,
            get: () => source.value,
            set: cell === undefined ? undefined : next => { cell.value = next; },
        });
    }
    return fields;
}
