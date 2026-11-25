import { ownedArray, ownedMap, ownedSet, type OwnedMap, type OwnedSet } from "../../src/owned-collections";

export function readMap(visit: (this: void, key: string, value: boolean | undefined) => void) {
    const values = new Map<string, boolean | undefined>();
    values.set("first", false);
    values.set("second", undefined);
    values.set("first", false);
    for (const [key, value] of values) visit(key, value);
    return { first: values.get("first"), second: values.has("second"), size: values.size };
}

export function observeMutations(visit: (this: void, key: string) => void) {
    const observers = new Set<string>();
    observers.add("first");
    observers.add("deleted");
    for (const observer of observers) {
        visit(observer);
        if (observer === "first") {
            observers.delete("deleted");
            observers.add("old tail");
        }
        if (observer === "old tail") {
            observers.clear();
            observers.add("new head");
        }
    }
    return observers.size;
}

export function mapSpecialKeys(nan: number) {
    const values = new Map<number | undefined, boolean>();
    values.set(undefined, false);
    values.set(nan, true);
    return { nilPresent: values.has(undefined), nilValue: values.get(undefined), nanValue: values.get(nan) };
}
function updateOwned(map: OwnedMap<string, number>, set: OwnedSet<string>) {
    map.set("seen", 13);
    set.add("seen");
}

export function readOwned() {
    const map = ownedMap<string, number>();
    const set = ownedSet<string>();
    updateOwned(map, set);
    return { value: map.get("seen"), contains: set.has("seen") };
}

export function denseLayout(visit: (this: void, value: string) => void) {
    const slots = ownedArray<string>();
    const length = slots.push("first");
    slots.push("second");
    slots[0] = "changed";
    for (const slot of slots) visit(slot);
    const removed = slots.pop();
    const first = slots[0];
    slots.length = 0;
    return { length, removed, first, final: slots.length };
}

export function denseSlice(offset: number) {
    const values = [false, true, false];
    return { selected: values.slice(offset, -1), full: values.slice(), last: values.indexOf(false, -1) };
}

export function weakLookup() {
    const values = new WeakMap<object, boolean | undefined>();
    return {
        set: (key: object, value: boolean | undefined) => values.set(key, value),
        has: (key: object) => values.has(key),
        get: (key: object) => values.get(key),
        delete: (key: object) => values.delete(key),
    };
}
