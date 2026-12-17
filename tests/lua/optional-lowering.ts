// Optional access and nullish fallback on simple paths lower to `and`/`or` instead of closures; their results and
// evaluation order must match the closure form.
declare function error(this: void, message: string): never;
declare function select(this: void, index: "#", ...values: unknown[]): number;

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

let compared = 1;
const changing: { read?: (this: void, label: string) => number } = {
    read: label => {
        order.push(label);
        compared = 4;
        return 1;
    },
};

function compareBeforeOptionalCall() {
    return compared === changing.read?.("compare");
}
function compareWhenEnabled(enabled: boolean) {
    return enabled && changing.read?.("and") === 1;
}
function compareWhenDisabled(enabled: boolean) {
    return enabled || changing.read?.("or") === 1;
}
function chooseOptionalCall(flag: boolean) {
    return flag ? changing.read?.("then") : changing.read?.("else");
}
order.length = 0;
check(compareBeforeOptionalCall() && compared === 4, "An eager binary operator snapshots its left operand before the right setup");
check(compareWhenEnabled(false) === false && compareWhenDisabled(true) && order.join(",") === "compare",
    "Lazy boolean operators skip setup in the unused operand");
check(compareWhenEnabled(true) && compareWhenDisabled(false) && chooseOptionalCall(false) === 1
    && order.join(",") === "compare,and,or,else", "Only the selected ternary branch runs its optional call");

const loopGuard: { visit?: (this: void, value: number) => boolean } = {
    visit: value => {
        order.push("check" + value);
        return value < 3;
    },
};
function withLoopGuards() {
    let index = 0;
    while (loopGuard.visit?.(index) === true) {
        index++;
        if (index === 1) continue;
        order.push("while" + index);
    }
    let next = 0;
    do {
        next++;
        if (next === 1) continue;
        order.push("repeat" + next);
    } while (loopGuard.visit?.(next) === true);
    for (let step = 0; loopGuard.visit?.(step) === true; step++) {
        if (step === 1) continue;
        if (step === 2) break;
        order.push("for" + step);
    }
}
order.length = 0;
withLoopGuards();
check(order.join(",") === "check0,check1,while2,check2,while3,check3,check1,repeat2,check2,repeat3,check3,check0,for0,check1,check2",
    "Lifted loop conditions run at the original check point across continue and break");

const spreadItems: [number, number] = [2, 3];
function replaceSpreadItem() {
    spreadItems[0] = 9;
    return 7;
}
function spreadWithBetweenValue() {
    return [...spreadItems, replaceSpreadItem(), ...spreadItems];
}
check(spreadWithBetweenValue().join(",") === "2,3,7,9,3", "An interior spread copies before the next operand mutates its source");

let updateTarget = { amount: 2 };
const previousTarget = updateTarget;
function replaceUpdateTarget(): "amount" {
    updateTarget = { amount: 99 };
    return "amount";
}
function postIncrement() {
    return updateTarget[replaceUpdateTarget()]++;
}
check(postIncrement() === 2 && previousTarget.amount === 3 && updateTarget.amount === 99,
    "An indexed postfix update uses the original receiver and returns the old value");

let assigned: boolean | undefined = false;
let assignments = 0;
function initialAssignment() {
    assignments++;
    return true;
}
function assignWhenMissing() {
    return assigned ??= initialAssignment();
}
check(assignWhenMissing() === false && assignments === 0, "A lifted nullish assignment preserves a present false");
assigned = undefined;
check(assignWhenMissing() && assignments === 1 && assigned === true, "A lifted nullish assignment returns the value it wrote");

let keyReads = 0;
function countedKey() {
    keyReads++;
    return "key";
}
function optionalIndexInStatement(target: Record<string, number> | undefined) {
    return select("#", target?.[countedKey()]);
}
function optionalIndexInExpression(target: Record<string, number> | undefined) {
    return `${select("#", target?.[countedKey()])}`;
}
check(optionalIndexInStatement(undefined) === 1 && optionalIndexInExpression(undefined) === "1" && keyReads === 0,
    "An absent optional index contributes one scalar nil even in a tail argument");
check(optionalIndexInStatement({ key: 9 }) === 1 && optionalIndexInExpression({ key: 9 }) === "1" && keyReads === 2,
    "A present optional index evaluates its key exactly once");

function localMutationInStatement() {
    let value = 1;
    return value + value++;
}
function localMutationInExpression() {
    let value = 1;
    return `${value + value++}`;
}
check(localMutationInStatement() === 2 && localMutationInExpression() === "2",
    "An expression snapshots a local before a nested update, including without statement lowering");

function receiverMutationInExpression() {
    let record = { field: 1 };
    let key: "field" | undefined;
    function replaceRecord(): "field" {
        record = { field: 9 };
        return "field";
    }
    return `${record[key ??= replaceRecord()]}`;
}
function readBefore(record: Record<string, number>) {
    return record.before ?? 0;
}
function fieldKeyMutationInExpression() {
    let key = "before";
    let field: number | undefined;
    function renameField() {
        key = "after";
        return 7;
    }
    return `${readBefore({ [key]: field ??= renameField() })}`;
}
check(receiverMutationInExpression() === "1" && fieldKeyMutationInExpression() === "7",
    "An expression snapshots an indexed receiver and a computed field name before nested setup");

let branches = 0;
function chooseBranch(value: boolean | undefined) {
    branches++;
    return value;
}
function choosePair(flag: boolean, value?: boolean) {
    return [flag ? value : undefined, flag ? false : chooseBranch(value), flag ? chooseBranch(value) : true] as const;
}
const yes = choosePair(true, false);
const no = choosePair(false);
check(yes[0] === false && yes[1] === false && yes[2] === false && no[0] === undefined
    && no[1] === undefined && no[2] === true && branches === 2, "Scalar selections preserve false, nil and lazy calls");
function failBranch(): boolean { error("unused branch ran"); }
check(select("#", calls > 0 ? false : failBranch()) === 1, "A skipped call stays lazy and the result is scalar");
