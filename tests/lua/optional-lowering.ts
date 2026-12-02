// Optional access and nullish fallback on simple paths lower to `and`/`or` instead of closures; their results and
// evaluation order must match the closure form.
declare function error(this: void, message: string): never;

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

class Counter {
    constructor(readonly value: number) {}
    read() { return this.value; }
}

interface Holder {
    item?: { readonly count: number };
    counter?: Counter;
    callback?: (this: void, amount: number) => number;
    method?: (this: void) => boolean;
}

let calls = 0;
function argument(value: number) {
    calls++;
    return value;
}

const empty: Holder = {};
const full: Holder = {
    item: { count: 3 }, counter: new Counter(7), callback: amount => amount * 2, method: () => false,
};

check(empty.item?.count === undefined && full.item?.count === 3, "Optional property on a field path");
check(empty.callback?.(argument(1)) === undefined && calls === 0, "A missing optional callback evaluates no arguments");
check(full.callback?.(argument(4)) === 8 && calls === 1, "An optional callback evaluates its arguments once");
check(empty.counter?.read() === undefined && full.counter?.read() === 7, "An optional receiver keeps its method's self");
check(full.method?.() === false, "A false result from an optional call is preserved");

const fallback = { count: 1 };
check((empty.item ?? fallback) === fallback && (full.item ?? fallback) === full.item, "Nullish fallback for table values");
let flag: boolean | undefined = false;
check((flag ?? true) === false, "Nullish fallback keeps a false boolean");
flag = undefined;
check((flag ?? true) === true, "Nullish fallback replaces a missing boolean");
const list: number[] | undefined = [5];
check((list ?? [])[0] === 5, "Nullish fallback for arrays");

interface Nested { inner?: { deep?: { label: string }; list: number[] } }
const nested: Nested = { inner: { deep: { label: "x" }, list: [4, 5] } };
const hollow: Nested = { inner: { list: [] } };
const missing: Nested = {};
check(nested.inner?.deep?.label === "x" && hollow.inner?.deep?.label === undefined && missing.inner?.deep?.label === undefined,
    "An optional chain checks each optional step");
check(nested.inner?.list[1] === 5 && missing.inner?.list[0] === undefined, "An optional chain keeps array indexes");

function pick(flag: boolean, value: number | undefined) {
    return flag ? value : 7;
}
check(pick(true, undefined) === undefined && pick(true, 3) === 3 && pick(false, 3) === 7,
    "A ternary with a truthy else branch keeps an empty then branch");

interface Jobs { frameJobs: { queue(this: void, value: number): number } }
let queued = 0;
function jobsOf(present: boolean): Jobs | undefined {
    return present ? { frameJobs: { queue: value => { queued += value; return queued; } } } : undefined;
}
const jobs = jobsOf(true);
const noJobs = jobsOf(false);
check(jobs?.frameJobs.queue(argument(2)) === 2 && noJobs?.frameJobs.queue(argument(9)) === undefined && calls === 2,
    "A chain ending in a call evaluates it once and skips it with its arguments when the receiver is missing");
const counterHolder: { counter?: Counter } = { counter: new Counter(4) };
check(counterHolder.counter?.read() === 4, "A method call in a chain keeps its receiver");

// Object spreads chain helper calls: source order, later keys win, a missing nullable spread adds nothing.
const order: string[] = [];
function seen<T>(label: string, value: T): T {
    order.push(label);
    return value;
}
const baseFields: { a: number; b: number } = seen("init", { a: 1, b: 2 });
order.length = 0;
const extra: { c?: number } | undefined = undefined as { c?: number } | undefined;
const early: { a?: number } = { a: seen("a", 0) };
const merged = { ...early, z: seen("z", 9), ...seen("base", baseFields), b: seen("b", 5), ...extra, d: seen("d", 4) };
check(merged.a === 1 && merged.b === 5 && merged.d === 4 && merged.z === 9 && order.join(",") === "a,z,base,b,d",
    "An object spread keeps evaluation order and lets later parts win");

function placeOf(present: boolean): { x: number } | undefined {
    return present ? { x: 3 } : undefined;
}
function readX(present: boolean) {
    const value = placeOf(present)?.x;
    return value;
}
check(readX(true) === 3 && readX(false) === undefined, "A statement-level chain on a call result evaluates it once");

check(placeOf(true)?.x === 3 && placeOf(false)?.x === undefined, "Optional access on a call result evaluates the call once");
let toggles = 0;
function flagOf(value: boolean | undefined) {
    toggles++;
    return value;
}
check((flagOf(false) ?? true) === false && (flagOf(undefined) ?? true) === true && toggles === 2, "A nullish fallback with a literal keeps false");
