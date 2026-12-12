import { ref, type SignalRef } from "../src/reactivity";
import { isSecret, revealTable } from "./native";

declare function getmetatable(this: void, value: unknown): unknown;

/** Tables compared per call, and how deep the comparison goes. Past either limit the answer is "changed". */
const maxNodes = 2048;
const maxDepth = 8;
let remaining = 0;

/** Only an accessible table without a metatable is data. A frame, a class instance, a map and a secret table are not. */
function isData(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && revealTable(value) !== undefined && getmetatable(value) === undefined;
}

function same(left: unknown, right: unknown, depth: number): boolean {
    // A secret operand always counts as changed, as `secretSafeEquals` decides.
    if (isSecret(left) || isSecret(right)) return false;
    if (left === right) return true;
    if (depth === 0 || !isData(left) || !isData(right)) return false;
    remaining -= 1;
    if (remaining < 0) return false;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    for (const key of keys as readonly string[]) {
        if (!same(left[key], right[key], depth - 1)) return false;
    }
    return true;
}

/**
 * Compare two values by content, for use as the `equals` of a ref, a watcher or a computed value, or through
 * `deepRef`. Arrays and plain records are compared item by item. Anything else, such as a native frame, a map, a class
 * instance, a function or a secret value, is compared by identity, so a native object is never walked and a secret is
 * never read. A comparison reads at most 2048 tables to a depth of eight, and a larger or deeper value counts as
 * changed: a reader then runs once more than it needed to, which is the safe answer. A number that is not a number
 * (`NaN`) is never equal to itself, as with `===`.
 */
export function structuralEquals(this: void, previous: unknown, next: unknown): boolean {
    remaining = maxNodes;
    return same(previous, next, maxDepth);
}

/**
 * A ref that keeps its value when a new one has the same content. Use it for plain data that a source rebuilds on
 * every change, such as a list of ids or a record of settings, so a keyed list or a binding does not run again for
 * nothing. A value that is not plain data falls back to identity, as in a ref. `ref` compares by identity and
 * `shallowRef` says so by name.
 */
export function deepRef<T>(this: void, value: T): SignalRef<T> {
    return ref(value, { equals: structuralEquals });
}
