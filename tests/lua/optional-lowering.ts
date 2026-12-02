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

function listOf(present: boolean): number[] | undefined {
    return present ? [5] : undefined;
}
const beforeIndex = calls;
check(listOf(false)?.[argument(0)] === undefined && calls === beforeIndex, "A missing array skips the optional index");
check(listOf(true)?.[argument(0)] === 5 && calls === beforeIndex + 1, "An optional index evaluates its key once");

let indexed = listOf(true);
function reassignIndexed() {
    indexed = undefined;
    return 0;
}
check(indexed?.[reassignIndexed()] === 5 && indexed === undefined, "An optional index saves its receiver before evaluating the key");

class GetterHolder {
    reads = 0;
    get item(): { count: number } | undefined {
        this.reads++;
        return this.reads === 1 ? { count: 8 } : undefined;
    }
}
const getter = new GetterHolder();
check(getter.item?.count === 8 && getter.reads === 1, "An optional guard reads a getter once");
const unused = new GetterHolder();
check((flagOf(false) ?? unused.item) === false && unused.reads === 0, "A present left value skips a fallback getter");

function preserveBoolean(value: { toString(): string } | undefined) {
    return value ?? "fallback";
}
function selectBoolean(condition: boolean, value: {}) {
    return condition ? undefined : value;
}
check(preserveBoolean(false) === false, "Nullish fallback keeps false in a structural object type");
check(selectBoolean(false, false) === false, "A conditional result keeps false in a structural object type");

type BrandedBoolean = boolean & { readonly brand: "flag" };
function brandedFalse(value: BrandedBoolean | undefined) {
    return value ?? true;
}
check(brandedFalse(false as BrandedBoolean) === false, "Nullish fallback keeps false in a branded boolean");

let callback = (before: number, flag: boolean, after: number) => before + after + (flag ? 10 : 0);
function replaceCallback(): boolean {
    order.push("replace");
    callback = () => -1;
    return false;
}
order.length = 0;
function callWithStagedArgument() {
    return callback(seen("before", 1), flagOf(undefined) ?? replaceCallback(), seen("after", 3));
}
const called = callWithStagedArgument();
check(called === 4 && callback(0, false, 0) === -1 && order.join(",") === "before,replace,after",
    "Staged arguments keep the original callable, scalar false, and left-to-right argument order");

class Receiver {
    constructor(readonly label: string) {}
    describe(before: number, flag: boolean, after: number) {
        return this.label + before + (flag ? "T" : "F") + after;
    }
}
let receiver = new Receiver("old");
function replaceReceiver(): boolean {
    receiver = new Receiver("new");
    return false;
}
function describeWithStagedArgument() {
    const result = receiver.describe(1, flagOf(undefined) ?? replaceReceiver(), 2);
    return result;
}
const resultOfMethod = describeWithStagedArgument();
check(resultOfMethod === "old1F2" && receiver.label === "new", "A staged method call keeps its original receiver");

const spreadSource = { before: 1, after: 2 };
let fieldName = "initial";
function changeFields(): boolean {
    order.push("field");
    spreadSource.before = 7;
    spreadSource.after = 8;
    fieldName = "changed";
    return false;
}
order.length = 0;
function makeOrderedFields(): { before: number; after: number; last: number; initial?: boolean; changed?: boolean } {
    return {
        ...spreadSource,
        [seen("key", fieldName)]: flagOf(undefined) ?? changeFields(),
        last: seen("last", spreadSource.after),
    };
}
const ordered = makeOrderedFields();
check(ordered.before === 1 && ordered.after === 2 && ordered.initial === false && ordered.changed === undefined
    && ordered.last === 8 && order.join(",") === "key,field,last", "Object initialization snapshots spreads and evaluates a computed key before its value");

function forwardTail(flag: boolean, first: number, second: number) { return flag ? 0 : first * 10 + second; }
const tail = [2, 3] as const;
function forwardTailAfterStagedArgument() {
    return forwardTail(flagOf(undefined) ?? replaceCallback(), ...tail);
}
check(forwardTailAfterStagedArgument() === 23, "Staged calls preserve every element of a tail spread");
const beforeLazy = order.length;
check((flagOf(false) && forwardTail(flagOf(undefined) ?? replaceCallback(), ...tail)) === false && order.length === beforeLazy,
    "A short-circuit operand keeps lifted work inside its branch");
