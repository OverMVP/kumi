import { createContext } from "../../src/context";
import type { OwnedRecord } from "../../src/owned-collections";
import { createFrame, createdWithSecureStateHandler, smoothStatusBarValue, type Frame, type StatusBar } from "../../wow/frames";
import { rawField, setRawField, weakKeys } from "../../wow/lua-table";
import { luaString } from "../../wow/lua-string";
import { api, isSecret, reveal } from "../../wow/native";
import { protect, protectNative } from "../../wow/protect";
import type { LuaMultiReturn } from "@kumi/wow-generated";

export { colorContrast, hexToRGB, isRGB, rgbaToHex } from "../../utils/colors";

const moduleContext = createContext<number>();
let moduleEntries = 0;
const initialSizes = [420, 120];
const textPattern = luaString.char(37) + "a+";
const alignments = ["center", "stretch"] as const;
const optionEntries = Object.entries({ alignment: ["start", ...alignments] as const });
const presetFlags = new Set([false, true, false]);
const staticStyle = { visible: false, width: 420 };
export const { visible: initialVisibility, width: initialWidth } = staticStyle;

export function enterModule() {
    moduleEntries = moduleEntries + 1;
    return moduleContext.run(moduleEntries, moduleContext.use, protect);
}

export function initialLayout() {
    return initialSizes;
}

export function staticOptions() {
    return optionEntries;
}

export function seededFlags() {
    return { count: presetFlags.size, disabled: presetFlags.has(false) };
}

export function assembleOptions(first: (this: void) => string, fill: (this: void) => readonly [string, boolean], last: (this: void) => string) {
    return [first(), ...fill(), last()];
}

export function readRest(first: string, ...values: (boolean | undefined)[]) {
    return { first, before: values[0], missing: values[1], after: values[2], present: Object.keys(values).length };
}

export function nilAndFalse(selected: boolean) {
    const empty = null, flag = selected ? false : empty;
    return { empty, flag, chosen: flag ?? true };
}

export function mutuallyRecursive(value: number) {
    const result = even(value);
    function even(next: number): boolean {
        return next === 0 || odd(next - 1);
    }
    function odd(next: number): boolean {
        return next !== 0 && even(next - 1);
    }
    return result;
}

export function destructuredDefaults({ ready = false, secondary = ready }: { ready?: boolean; secondary?: boolean } = {}, same = secondary) {
    return { ready, secondary, same };
}

interface CallOwner { readonly label: string }
type ReceiverCallback = (this: CallOwner, amount: number) => string;

export function withReceiver(make: (this: void) => ReceiverCallback, owner: (this: void) => CallOwner, value: (this: void) => number) {
    return make().call(owner(), value());
}

export function customCall(service: { call(this: CallOwner, suffix: string): string; label: string }) {
    return service.call("!");
}

type HostArgs = (boolean | undefined)[];
type HostArity = (this: void, prefix: string, ...args: HostArgs) => number;

export function directArgs(callback: HostArity, ...args: HostArgs) {
    return callback("direct", ...args);
}

export function capturedArgs(callback: HostArity, ...args: HostArgs) {
    return () => callback("captured", ...args);
}

export function denseArgs(callback: HostArity) {
    const args = [false, true] as const;
    return callback("dense", ...args);
}

export function readTuple(read: (this: void) => readonly [boolean, number, boolean?]) {
    const [before, , after = before] = read();
    return { before, after };
}

export function readPattern(value: string) {
    const [, last] = luaString.find(value, "-", 1, true);
    const [, replacements] = luaString.gsub(value, "x", "y");
    let tokens = "";
    for (const word of luaString.gmatch(value, textPattern)) tokens += word;
    return { last, replacements, tokens };
}

export function frameRegistry() {
    const secured = createFrame("Frame", "Wizard", undefined, "BackdropTemplate, SecureHandlerStateTemplate", 7);
    const plain = createFrame("Frame");
    return { secured: createdWithSecureStateHandler(secured), plain: createdWithSecureStateHandler(plain) };
}

export function statusValue(bar: Pick<StatusBar, "SetValue">, value: number) {
    smoothStatusBarValue(bar, value);
}

export function createScope() {
    const context = createContext<string>();
    const run = <Value>(value: string, render: (this: void) => Value) => context.run(value, render, protect);
    return { run, current: context.use };
}

export function size(frame: Pick<Frame, "GetSize">) {
    const [width, height] = frame.GetSize();
    return { width, height };
}

export function readProtected(read: (this: void) => LuaMultiReturn<[boolean, string | undefined, number, string | undefined]>) {
    const [success, visible, title, size, trailing] = protectNative(read);
    return { success, visible, title, size, trailing };
}

export function readLabel(options?: { label?: string | false }) {
    return options?.label ?? "Missing";
}

export function readOnce(left: (this: void) => boolean | undefined, right: (this: void) => boolean) {
    return left() ?? right();
}

export function shouldShow(visible: boolean | undefined, check: (this: void) => boolean) {
    return !visible || check();
}

export function readFields(source?: { label?: string; visible: boolean }) {
    if (!source) return undefined;
    const { label: caption, visible } = source;
    return { caption, visible };
}

export function updateNumber(read: (this: void) => { revision: number }) {
    const old = read().revision++;
    const current = --read().revision;
    let local = current;
    return { old, current, local: ++local };
}

class Binding {
    private stored = this.initial;
    reads = 0;
    readonly read = () => this.value;

    constructor(private readonly initial: boolean, stopped?: boolean) {
        if (stopped) return;
        this.stored = false;
    }

    get value(): boolean {
        this.reads = this.reads + 1;
        return this.stored;
    }

    set value(visible: boolean) {
        this.stored = visible;
    }

    toggle() {
        this.value = !this.value;
    }
}

export function writeValue(ref: { value: boolean }, visible: boolean) {
    ref.value = visible;
    return ref.value;
}

export function accessorClass() {
    const first = new Binding(true, true);
    const second = new Binding(true);
    const initial = first.read();
    const other = second.read();
    first.toggle();
    const changed = writeValue(second, true);
    return { initial, other, toggled: first.value, changed, firstReads: first.reads, secondReads: second.reads };
}

export function windowBudget(limit: number, inputs: { readonly work: number }) {
    let remaining = Math.max(0, Math.floor(limit));
    let completed = 0;
    while (remaining > 0) {
        if (completed >= inputs.work) break;
        remaining--;
        completed++;
    }
    return { remaining, completed, remainder: -(completed + 1) % 4, unlimited: Number.isFinite(Infinity) };
}

export function numericExtremes(value: number) {
    return { min: Math.min(1, value), max: Math.max(1, value), finite: Number.isFinite(value) };
}

export function customMath(Math: { max: (this: void, first: number, second: number) => number }) {
    return Math.max(1, 2);
}

interface Trigger {
    fire(this: void, value: number): boolean;
}

export function trigger(accept: (this: void, value: number) => boolean): Trigger {
    return { fire(value) { return accept(value); } };
}

export function fireIfPresent(fire: Trigger["fire"] | undefined, next: (this: void) => number) {
    return fire?.(next()) ?? true;
}

export function fireOnTrigger(trigger: Trigger | undefined, next: (this: void) => number) {
    return trigger?.fire(next()) ?? true;
}

export function postIfPresent(target: { post?(this: object, value: number): boolean } | undefined, next: (this: void) => number) {
    return target?.post?.(next()) ?? true;
}

export function visibleIfPresent(source: (this: void) => { visible: boolean } | undefined) {
    return source()?.visible ?? true;
}

export function writeLane(read: (this: void) => Record<"normal", boolean>, key: (this: void) => "normal", value: (this: void) => boolean) {
    read()[key()] = value();
    return read()["normal"];
}

export function updateLane(source: (this: void) => { a: number; b: number }, value: (this: void) => number) {
    const target = source();
    target.a = (target.b += value());
    return target.a;
}

export function scanLanes() {
    let total = 0;
    for (let lane = 0; lane < 5; lane++) {
        if (lane === 1) continue;
        if (lane === 4) break;
        let attempts = 0;
        while (attempts < 2) {
            attempts++;
            if (attempts === 1) continue;
            total += lane;
        }
    }
    return total;
}

export function copyFlags() {
    const defaults = { value: false, count: 1 };
    const first = { ...defaults, visible: false };
    const second = { ...first, count: 2 };
    return { defaults, first, second };
}

export function optionalFlags(read: (this: void) => OwnedRecord<{ visible: boolean }> | undefined) {
    return { visible: true, ...read(), width: 420 };
}

function addStyle(data: { visible: boolean }, extra?: { width: number }) {
    return { ...data, ...extra, angle: Math.PI / 2 - Math.atan2(0, 1) };
}

export function authoredFlags() {
    return { simple: addStyle({ visible: false }), width: addStyle({ visible: true }, { width: 420 }) };
}

export function readHostValue(value: unknown) {
    return { secret: isSecret(value), readable: reveal(value), time: api.GetTime() };
}

export function registryValue(key: object, value: boolean) {
    const registry = weakKeys({});
    setRawField(registry, key, value);
    return rawField<boolean>(registry, key);
}

export function cachedFlag(read: (this: void) => { flag?: boolean }, fallback: (this: void) => boolean) {
    return read().flag ??= fallback();
}

export function selectCase(read: (this: void) => object | false | undefined, candidate: (this: void) => object) {
    switch (read()) {
        case false: return "false";
        default: return "other";
        case candidate(): return "identity";
        case undefined: return "nil";
    }
}

export function capturedRecord(read: (this: void) => { enabled: boolean }) {
    const enabled = () => model.enabled;
    const copy = () => ({ value });
    const model = read();
    const { value } = { value: model.enabled };
    return { enabled: enabled(), copied: copy().value };
}

export function hasFrame(value?: { shown: boolean } & { mounted: boolean }) {
    return value ? true : false;
}

type OptionalNode = { read?(this: object, active: boolean): { done: boolean } | undefined };

export function readNested(source: (this: void) => { nodes?: Partial<Record<string, OptionalNode>> } | undefined,
    slot: (this: void) => string, active: (this: void) => boolean): boolean | undefined {
    return source()?.nodes?.[slot()]?.read?.(active())?.done;
}
