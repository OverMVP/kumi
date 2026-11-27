import { createElement, createMediaHooks, ref, type ReadonlyRef, type Result } from "../../src";
import type { FrameStep } from "../../src/frame-scheduler";
import { createRuntime } from "../../src/runtime";
import { createEvents } from "../../wow/events";
import type { FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function equal(actual: unknown, expected: unknown, message: string) {
    if (actual !== expected) error(message + ": expected " + String(expected) + ", got " + String(actual));
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

class Frame {
    width = 250;
    height = 40;
    alpha = 1;
    alphaWrites = 0;
    hookInstalls = 0;
    shown = true;
    private resized?: (this: void, frame: Frame, width: number, height: number) => void;

    constructor(private readonly parent?: Frame) {}

    GetObjectType() { return "Frame"; }
    GetParent() { return this.parent; }
    IsForbidden() { return false; }
    IsProtected(): LuaMultiReturn<[boolean, boolean]> { return $multi(false, false); }
    IsShown() { return this.shown; }
    Show() { this.shown = true; }
    Hide() { this.shown = false; }
    SetShown(shown: boolean) { this.shown = shown; }
    GetWidth() { return this.width; }
    GetEffectiveScale() { return 1; }
    GetSize(): LuaMultiReturn<[number, number]> { return $multi(this.width, this.height); }
    SetAlpha(alpha: number) { this.alpha = alpha; this.alphaWrites++; }
    SetAllPoints() {}
    SetPoint() {}
    ClearAllPoints() {}
    HasScript(name: string) { return name === "OnSizeChanged"; }
    HookScript(_name: string, handler: (this: void, frame: Frame, width: number, height: number) => void) {
        this.hookInstalls++;
        this.resized = handler;
    }
    // Mounted views subscribe to display metrics through a shared event frame.
    private readonly events = new Set<string>();
    IsEventRegistered(event: string) { return this.events.has(event); }
    RegisterEvent(event: string) { this.events.add(event); return true; }
    RegisterUnitEvent(event: string) { this.events.add(event); return true; }
    UnregisterEvent(event: string) { return this.events.delete(event); }
    SetScript() {}
    SetSize(width: number, height: number) {
        if (this.width === width && this.height === height) return;
        this.width = width;
        this.height = height;
        this.resized?.(this, width, height);
    }
}

const uiParent = new Frame();
const native = api as unknown as {
    CreateFrame(this: void, kind: string, name?: string, parent?: Frame): Frame;
    InCombatLockdown(this: void): boolean;
    GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]>;
    UIParent: Frame;
};
native.CreateFrame = (_kind, _name, parent) => new Frame(parent);
native.InCombatLockdown = () => false;
native.GetPhysicalScreenSize = () => $multi(1024, 768);
native.UIParent = uiParent;

let pending: FrameStep | undefined;
let nowMs = 0;
const runtime = createRuntime(() => () => {}, failure => { error(failure.reason); }, protect, {
    driver: {
        nowMs: () => nowMs,
        start(step) { pending = step; return () => { if (pending === step) pending = undefined; }; },
    },
});

function drain() {
    for (let frame = 0; frame < 32 && pending !== undefined; frame++) {
        nowMs += 16;
        const step = pending;
        if (step() === undefined && pending === step) pending = undefined;
    }
    equal(pending, undefined, "media binding settled without an idle job");
}

const scale = new Set<() => void>();
const events = createEvents((_scope, event, handler) => {
    equal(event, "UI_SCALE_CHANGED", "observe only UI scale changes");
    const notify = () => handler(event, ...[] as never);
    scale.add(notify);
    return () => { scale.delete(notify); };
});
const breakpoints = { base: 0, compact: 530, narrow: 760 } as const;
const reducedMotion = ref(false);
const mediaOpacity = ref("0.75");
const media = { breakpoints, reducedMotion, events };
const hooks = createMediaHooks(breakpoints);
const reducedReads: ReadonlyRef<boolean>[] = [];
const minReads: ReadonlyRef<boolean>[] = [];
const maxReads: ReadonlyRef<boolean>[] = [];
const tiers: ReadonlyRef<keyof typeof breakpoints>[] = [];

function Consumer() {
    minReads.push(hooks.useMediaQuery({ minWidth: "compact" }));
    maxReads.push(hooks.useMediaQuery({ maxWidth: "compact" }));
    reducedReads.push(hooks.useMediaQuery({ reducedMotion: true }));
    tiers.push(hooks.useBreakpoint());
    return createElement("div", { cssVars: { "--media-opacity": mediaOpacity }, style: { opacity: 1, mediaStyles: [
        { when: { minWidth: "compact" }, style: { opacity: 0.75,
            styleTokens: [{ path: ["opacity"], token: "--media-opacity", kind: "opacity", fallback: 0.75, source: "0.75" }] } },
        { when: { reducedMotion: true }, style: { opacity: 0.5 } },
    ] } });
}

const parent = uiParent as unknown as FrameParent;
const first = value(mountNative(parent, runtime, () => createElement(Consumer, {}), { media }));
const second = value(mountNative(parent, runtime, () => createElement(Consumer, {}), { media }));
const frame = first.frame as unknown as Frame;
drain();
equal(uiParent.hookInstalls, 1, "scopes share one native hook");
equal(scale.size, 1, "scopes share one active container observer");
equal(tiers[0].value, "base", "base tier at small sizes");
equal(maxReads[0].value, true, "max width before the bound");
uiParent.SetSize(530, 40);
drain();
equal(minReads[0].value, true, "min width includes the bound");
equal(maxReads[0].value, true, "max width includes the bound");
equal(tiers[0].value, "compact", "threshold belongs to its tier");
equal(frame.alpha, 0.75, "CSS uses the same width as the hook");
mediaOpacity.value = "0.6";
drain();
equal(frame.alpha, 0.6, "a compiled media token retains its live dependency");
mediaOpacity.value = "0.75";
drain();
equal(frame.alpha, 0.75, "a media token can return to its compiled source");

const writes = frame.alphaWrites;
uiParent.SetSize(531, 40);
drain();
equal(maxReads[0].value, false, "max width turns off beyond the bound");
equal(frame.alphaWrites, writes, "an unchanged CSS condition does not repaint");
uiParent.width = 800;
for (const notify of scale) notify();
drain();
equal(tiers[0].value, "narrow", "UI scale invalidation remeasures width in layout units");
reducedMotion.value = true;
drain();
equal(reducedReads[0].value, true, "reduce-motion hook reacts to the host setting");
equal(frame.alpha, 0.5, "reduce-motion media style reacts to the same setting");

let inner: Frame | undefined;
const nested = value(mountNative(parent, runtime, () => createElement("div", { style: { display: "flex", width: 420 },
    ref: host => { inner = host as unknown as Frame; } }, createElement(Consumer, {})), { media }));
drain();
equal(inner?.GetWidth(), 420, "fixture mounts a 420-unit native container");
equal(tiers[2].value, "base", "descendant hook measures its nearest layout container");
equal(tiers[1].value, "narrow", "fallback still measures UIParent");
equal(scale.size, 2, "separate containers own separate observers");
nested.dispose();
first.dispose();
equal(scale.size, 1, "the fallback observer survives until its last consumer");
second.dispose();
equal(scale.size, 0, "all observers are released");
for (let round = 0; round < 3; round++) {
    const view = value(mountNative(parent, runtime, () => createElement(Consumer, {}), { media }));
    equal(scale.size, 1, "remount activates one observer");
    view.dispose();
    equal(scale.size, 0, "remount is released");
}
equal(uiParent.hookInstalls, 1, "remount reuses the native hook dispatcher");
drain();
print("native-media-query hooks, boundaries, scope cleanup and scale OK");
