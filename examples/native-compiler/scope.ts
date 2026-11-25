import { createContext } from "../../src/context";
import { protect, protectNative } from "../../wow/protect";
import type { Frame } from "../../wow/frames";
import type { LuaMultiReturn } from "@kumi/wow-generated";

const moduleContext = createContext<number>();
let moduleEntries = 0;
const initialSizes = [420, 120];

export function enterModule() {
    moduleEntries = moduleEntries + 1;
    return moduleContext.run(moduleEntries, moduleContext.use, protect);
}

export function initialLayout() {
    return initialSizes;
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
