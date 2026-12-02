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
