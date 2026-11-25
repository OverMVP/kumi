import { createContext } from "../../src/context";
import { protect, protectNative } from "../../wow/protect";
import type { Frame } from "../../wow/frames";
import type { LuaMultiReturn } from "@kumi/wow-generated";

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
