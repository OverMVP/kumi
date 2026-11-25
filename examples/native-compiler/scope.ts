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
