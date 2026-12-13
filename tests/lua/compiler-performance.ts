import { ownedArray, type OwnedArray, type OwnedRecord } from "../../src/owned-collections";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare function signature(this: void, ...args: unknown[]): string;
declare function succeeds(this: void, action: (this: void) => void): boolean;

loadstring(`
    function signature(...)
        local values = {}
        for index = 1, select("#", ...) do values[index] = tostring(select(index, ...)) end
        return select("#", ...) .. ":" .. table.concat(values, ",")
    end
    function succeeds(action)
        local okay = pcall(action)
        return okay
    end
`)();

function check(condition: boolean, message: string) {
    if (!condition) error(message);
}

function format(value: string | number | boolean) {
    return String(value);
}

function coalesceNumber(value: number | undefined, fallback: (this: void) => number) {
    return format(value ?? fallback());
}

function coalesceText(value: string | undefined, fallback: (this: void) => string) {
    return format(value ?? fallback());
}

function coalesceBoolean(value: boolean | undefined) {
    return format(value ?? true);
}

let evaluations = 0;
check(coalesceNumber(0, () => { evaluations++; return 7; }) === "0", "zero is a value");
check(coalesceText("", () => { evaluations++; return "missing"; }) === "", "empty text is a value");
check(coalesceBoolean(false) === "false", "false is a value");
check(coalesceNumber(undefined, () => { evaluations++; return 7; }) === "7" && evaluations === 1, "fallback is lazy");

interface Receiver {
    count: number;
    read?(this: Receiver, input: number): number;
}

function read(receiver: Receiver | undefined, argument: (this: void) => number) {
    return receiver?.read?.(argument());
}

function change(receiver: Receiver | undefined, argument: (this: void) => number) {
    const result = receiver?.read?.(argument());
    receiver?.read?.(argument());
    return result;
}

const target: Receiver = {
    count: 2,
    read(this: Receiver, input: number) { return this.count + input; },
};
const argument = () => { evaluations++; return 5; };
check(read(undefined, argument) === undefined && change({ count: 0 }, argument) === undefined && evaluations === 1,
    "missing receiver and callback skip arguments");
check(read(target, argument) === 7 && change(target, argument) === 7 && evaluations === 4,
    "optional return, local and discard preserve receiver");

function tail(...args: unknown[]) {
    return signature(...args);
}

function nested(...args: unknown[]) {
    return format(signature("prefix", ...args));
}

function nonTail(...args: unknown[]) {
    return signature(...args, "suffix");
}

function delayed(...args: unknown[]) {
    return () => signature(...args);
}

/** @noalloc */
function inLoop(...args: unknown[]) {
    let result = "";
    for (let i = 0; i < 2; i++) {
        if (i === 0) signature(...args);
        else {
            const value = signature(...args);
            result = value;
        }
    }
    return result;
}

function guarded(...args: unknown[]) {
    try {
        return signature(...args);
    } catch {
        return "caught";
    }
}

function pushAll(target: OwnedArray<number>, ...args: number[]) {
    return target.push(...args as OwnedArray<number>);
}

interface IndexedReceiver {
    readonly prefix: string;
    read?(this: IndexedReceiver, ...args: unknown[]): string;
    spare?(this: IndexedReceiver, ...args: unknown[]): string;
}

function indexedCall(receiver: IndexedReceiver, key: "read" | "spare", ...args: unknown[]) {
    return receiver[key]!(...args);
}

check(tail() === "0:" && tail("player", undefined, 2, undefined) === "4:player,nil,2,nil",
    "direct rest keeps number of arguments and nil holes");
check(nested(undefined) === "2:prefix,nil", "nested direct calls preserve forwarded arguments");
check(inLoop(undefined, 2, undefined) === "3:nil,2,nil" && guarded(undefined, 2, undefined) === "3:nil,2,nil",
    "Statement forwarding preserves nils in loops and packs across protected function boundaries");
check(nonTail(undefined, 2) === "3:nil,2,suffix" && delayed(undefined)() === "1:nil",
    "non-tail and escaping rest preserve their local storage");
const targetArray = ownedArray<number>();
targetArray.push(1);
check(pushAll(targetArray, 2, 3) === 3 && targetArray[2] === 3, "lowered array calls can keep packed rest");
const indexed: IndexedReceiver = {
    prefix: "bound",
    read(this: IndexedReceiver, ...args: unknown[]) { return signature(this.prefix, ...args); },
};
check(indexedCall(indexed, "read", undefined) === "2:bound,nil", "indexed receivers retain packed rest inside generated functions");

function clone(source: OwnedRecord<{ field: number }>) {
    return { ...source };
}

function mixed(source: OwnedRecord<{ field: number }>) {
    function override() { source.field = 3; return 2; }
    return { ...source, other: override() };
}

const source = { field: 1 } as OwnedRecord<{ field: number }>;
const copy = clone(source);
copy.field = 4;
check(source.field === 1 && copy.field === 4, "a single spread returns a fresh record");
const ordered = mixed(source);
check(ordered.field === 1 && ordered.other === 2 && source.field === 3, "spread copies before evaluating the next field");

function pushAfterArgumentEffects() {
    const original = ownedArray<{ count: number }>();
    const replacement = ownedArray<{ count: number }>();
    let active = original;
    function changeReceiver() {
        original.push({ count: 1 });
        active = replacement;
        return 2;
    }
    const length = active.push({ count: changeReceiver() });
    check(length === 2 && original[0].count === 1 && original[1].count === 2 && replacement.length === 0,
        "A push saves the receiver before its argument but reads length after the argument");
}
pushAfterArgumentEffects();

const flags = ownedArray<boolean>();
flags.push(false);
check(flags.length === 1 && flags[0] === false, "A direct append keeps false as an element");
const empty = ownedArray<number>();
check(succeeds(() => { empty.push(empty[2]!); }) === false && empty.length === 0,
    "An unchecked array read still uses the nil guard");

function appendBeforeCapturedInitializer() {
    const values = ownedArray<number>();
    const completed = succeeds(append);
    const value = 7;
    function append() { values.push(value); }
    check(completed === false && values.length === 0, "A captured const can still be nil during an earlier call");
}
appendBeforeCapturedInitializer();

class ExampleClass {
    static read(this: void) { return 1; }
}
function isRecord(value: { read(this: void): number }) {
    return typeof value === "object";
}
function inspectKnownValues() {
    const plain: unknown = { field: 1 };
    const disguised = ExampleClass as unknown as string;
    return typeof plain === "object" && "object" === typeof plain
        && "object" !== typeof 2 && typeof new LuaTable() === "object" && typeof disguised !== "object";
}
check(inspectKnownValues() && !isRecord(ExampleClass) && isRecord({ read: () => 3 }),
    "Object tests recognize known plain values while retaining dynamic class discrimination");
