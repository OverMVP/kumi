import { derived } from "../../src/reactivity";
import { computed as scopeComputed, createElement, ref, type Result } from "../../src";
import type { FrameStep } from "../../src/frame-scheduler";
import { createRuntime } from "../../src/runtime";
import type { FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

// A HUD workload shaped like a set of action bars: anchored buttons with an icon, a fill, two labels, and bindings
// that change together. It reports retained memory, garbage, and the frames an update needs to reach native writes.

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function collectgarbage(this: void, action: "collect" | "stop" | "restart" | "count"): number;
declare function setmetatable<T extends object>(this: void, table: T, meta: object): T;
declare const os: { clock(this: void): number };
declare const string: { format(this: void, pattern: string, value: number): string };

const buttons = 150;
const noop = () => undefined;

interface Counters { regions: number; writes: number }

type Region = Record<string, unknown>;

// One shared method table: per-region state lives in fields, so the mock adds little to the measured memory.
let activeCounters: Counters = { regions: 0, writes: 0 };
const write = () => { activeCounters.writes++; };
const methods: Record<string, unknown> = {
    GetObjectType: (self: Region) => self.kind,
    GetParent: (self: Region) => self.parent,
    IsForbidden: () => false,
    IsProtected: (): LuaMultiReturn<[boolean, boolean]> => $multi(false, false),
    HasScript: () => true,
    HookScript: noop,
    SetScript: noop,
    GetEffectiveScale: () => 1,
    GetScale: () => 1,
    GetAlpha: () => 1,
    GetWidth: (self: Region) => self.width,
    GetHeight: (self: Region) => self.height,
    GetSize: (self: Region): LuaMultiReturn<[number, number]> => $multi(self.width as number, self.height as number),
    IsRectValid: () => true,
    IsShown: (self: Region) => self.shown,
    IsVisible: (self: Region) => self.shown,
    SetShown: (self: Region, value: boolean) => { self.shown = value; write(); },
    Show: (self: Region) => { self.shown = true; write(); },
    Hide: (self: Region) => { self.shown = false; write(); },
    SetSize: (self: Region, w: number, h: number) => { self.width = w; self.height = h; write(); },
    SetWidth: (self: Region, w: number) => { self.width = w; write(); },
    SetHeight: (self: Region, h: number) => { self.height = h; write(); },
    GetStringWidth: () => 10,
    GetStringHeight: () => 10,
    GetFont: (): LuaMultiReturn<[string, number, string]> => $multi("Fixture.ttf", 10, ""),
    IsMouseEnabled: () => false,
    CreateTexture: (owner: Region) => region(activeCounters, "Texture", owner),
    CreateFontString: (owner: Region) => region(activeCounters, "FontString", owner),
    CreateMaskTexture: (owner: Region) => region(activeCounters, "MaskTexture", owner),
};
// Every other native call is a counted write.
const regionMeta = { __index: (_: Region, key: string) => methods[key] ?? write };

function region(counters: Counters, kind: string, parent?: Region): Region {
    activeCounters = counters;
    counters.regions++;
    return setmetatable({ kind, parent, shown: true, width: 36, height: 36 } as Region, regionMeta);
}

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name?: string, parent?: Region): Region;
    InCombatLockdown(this: void): boolean;
    GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]>;
    UIParent: Region;
};

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}


function kib(amount: number) { return string.format("%.0f", amount); }

function check(condition: unknown, message: string) {
    if (!condition) error(message);
}

const counters: Counters = { regions: 0, writes: 0 };
const parent = region(counters, "Frame");
native.UIParent = parent;
native.CreateFrame = (kind, _name, owner) => region(counters, kind, owner);
native.InCombatLockdown = () => false;
native.GetPhysicalScreenSize = () => $multi(1920, 1080);
let pending: FrameStep | undefined;
const runtime = createRuntime(() => () => {}, failure => { error(failure.reason); }, protect, {
    driver: { nowMs: () => 0, start(step) { pending = step; return () => { pending = undefined; }; } },
});
function drain() { while (pending !== undefined) { const step = pending; if (step() === undefined && pending === step) pending = undefined; } }

let loadedMask: unknown, mountedMask: unknown, maskPath = "", attached = 0, detached = 0;
methods.SetTexture = (self: Region, path: string, horizontal: string, vertical: string) => {
    if (self.kind === "MaskTexture") {
        check(horizontal === "CLAMPTOBLACKADDITIVE" && vertical === horizontal, "Clamp mask edges");
        loadedMask = self;
        maskPath = path;
    }
    return true;
};
methods.AddMaskTexture = (_: Region, mask: Region) => { attached++; check(mask === loadedMask, "Attach loaded mask"); };
methods.RemoveMaskTexture = (_: Region, mask: Region) => { detached++; check(mask === loadedMask, "Detach owned mask"); };
const icon = ref("A");
const size = ref(20);
let textureRegion: Region | undefined;
const element = createElement("texture", {
    maskPath: () => size.value > 24 ? "large" : "small", maskRef: mask => { mountedMask = mask; },
    src: () => "Icon" + icon.value, width: () => size.value, height: derived(() => size.value), anchor: { point: "CENTER" },
    ref: (texture: unknown) => { textureRegion = texture as Region; },
});
check(typeof (element.props as { src: unknown }).src === "object", "A getter prop becomes a getter ref");
const view = value(mountNative(parent as unknown as FrameParent, runtime, () => createElement("div",
    { anchor: { point: "CENTER" }, width: 10, height: 10 }, element)));
drain();
check(textureRegion !== undefined && textureRegion.width === 20, "A getter binds the native size");
const initialMask = mountedMask;
check(attached === 1 && initialMask !== undefined && maskPath === "small", "Initial mask delivered");
size.value = 32;
drain();
check(textureRegion!.width === 32 && textureRegion!.height === 32, "A getter binding follows its source");
icon.value = "B";
drain();
check(attached === 1 && loadedMask === initialMask && maskPath === "large", "Resize updates one mask in place");
view.dispose();
size.value = 18;
drain();
check(detached === 1 && mountedMask === undefined && maskPath === "large", "Dispose removes mask and binding");
delete methods.SetTexture;
delete methods.AddMaskTexture;
delete methods.RemoveMaskTexture;

const n = 1000;
const scope = runtime.scope();
const keep: unknown[] = [];
collectgarbage("collect");
let before = collectgarbage("count");
for (let index = 0; index < n; index++) keep.push(scope.computed(() => size.value + 1));
const computedBytes = (collectgarbage("count") - before) * 1024 / n;
collectgarbage("collect");
before = collectgarbage("count");
for (let index = 0; index < n; index++) keep.push(derived(() => size.value + 1));
const derivedBytes = (collectgarbage("count") - before) * 1024 / n;
print("getter-bindings computed_bytes=" + kib(computedBytes) + " derived_bytes=" + kib(derivedBytes));
check(derivedBytes < computedBytes / 2, "A getter ref costs a fraction of a computed");
check(scopeComputed !== undefined, "computed stays available");
