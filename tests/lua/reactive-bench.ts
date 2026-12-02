import { createElement, ref, type Result } from "../../src";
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
    GetParent: (self: Region) => self.owner === false ? undefined : self.owner,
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
    IsAnchoringRestricted: () => false,
    GetNumPoints: () => 1,
    CreateTexture: (owner: Region) => region(activeCounters, "Texture", owner),
    CreateFontString: (owner: Region) => region(activeCounters, "FontString", owner),
    CreateMaskTexture: (owner: Region) => region(activeCounters, "MaskTexture", owner),
};
// Every other native call is a counted write.
const regionMeta = { __index: (_: Region, key: string) => methods[key] ?? write };

function region(counters: Counters, kind: string, parent?: Region): Region {
    activeCounters = counters;
    counters.regions++;
    // A missing field would fall through to the write stub, so a root region stores false as its owner.
    return setmetatable({ kind, owner: parent ?? false, shown: true, width: 36, height: 36 } as Region, regionMeta);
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

function kib(amount: number) { return string.format("%.1f", amount); }

function run(label: string, limits?: { maxJobs?: number }) {
    const counters: Counters = { regions: 0, writes: 0 };
    const parent = region(counters, "Frame");
    native.UIParent = parent;
    native.CreateFrame = (kind, _name, owner) => region(counters, kind, owner);
    native.InCombatLockdown = () => false;
    native.GetPhysicalScreenSize = () => $multi(1920, 1080);

    let pending: FrameStep | undefined;
    const failures: string[] = [];
    const runtime = createRuntime(() => () => {}, failure => { failures.push(failure.reason); }, protect, {
        ...limits,
        driver: {
            nowMs: () => os.clock() * 1000,
            start(step) {
                pending = step;
                return () => { if (pending === step) pending = undefined; };
            },
        },
    });
    function drain(): number {
        let frames = 0;
        while (pending !== undefined && frames < 5000) {
            const step = pending;
            frames++;
            if (step() === undefined && pending === step) pending = undefined;
        }
        if (failures.length > 0) error(failures.join("\n"));
        return frames;
    }

    const icons = Array.from({ length: buttons }, (_, index) => ref("Interface\\Icons\\Spell" + String(index)));
    const keys = Array.from({ length: buttons }, (_, index) => ref("K" + String(index)));
    const counts = Array.from({ length: buttons }, () => ref(""));
    const usable = Array.from({ length: buttons }, () => ref(true));
    const size = ref(36);
    const visible = ref(true);

    collectgarbage("collect");
    const base = collectgarbage("count");
    collectgarbage("stop");
    const start = os.clock();
    const view = value(mountNative(parent as unknown as FrameParent, runtime, () => createElement("div",
        { anchor: { point: "BOTTOM" }, width: 600, height: 120, shown: visible },
        ...Array.from({ length: buttons }, (_, index) => createElement("div",
            { anchor: { point: "TOPLEFT", x: (index % 12) * 40, y: -Math.floor(index / 12) * 40 }, width: size, height: size },
            createElement("texture", { src: icons[index], anchor: { point: "CENTER" }, width: size, height: size,
                shown: usable[index] }),
            createElement("texture", { src: "Interface\\Buttons\\WHITE8X8", anchor: { point: "CENTER" }, width: size, height: size }),
            createElement("text", { value: keys[index], anchor: { point: "TOPRIGHT" }, width: 30, height: 12 }),
            createElement("text", { value: counts[index], anchor: { point: "BOTTOMRIGHT" }, width: 30, height: 12 }),
        )))));
    const mountFrames = drain();
    const mountMs = (os.clock() - start) * 1000;
    const mountGarbage = collectgarbage("count") - base;
    collectgarbage("restart");
    collectgarbage("collect");
    const retained = collectgarbage("count") - base;

    function update(name: string, change: (this: void) => void) {
        collectgarbage("collect");
        const before = collectgarbage("count");
        const writes = counters.writes;
        collectgarbage("stop");
        const begin = os.clock();
        change();
        const frames = drain();
        const ms = (os.clock() - begin) * 1000;
        const garbage = collectgarbage("count") - before;
        collectgarbage("restart");
        print("reactive-bench " + label + " " + name + " frames=" + String(frames) + " ms=" + kib(ms)
            + " garbage_kib=" + kib(garbage) + " writes=" + String(counters.writes - writes));
    }

    print("reactive-bench " + label + " mount buttons=" + String(buttons) + " regions=" + String(counters.regions)
        + " frames=" + String(mountFrames) + " ms=" + kib(mountMs) + " garbage_kib=" + kib(mountGarbage)
        + " retained_kib=" + kib(retained) + " retained_per_button_b=" + kib(retained * 1024 / buttons));
    update("all-icons", () => { for (let index = 0; index < buttons; index++) icons[index].value = "Interface\\Icons\\Next" + String(index); });
    update("all-usable", () => { for (const state of usable) state.value = !state.value; });
    update("one-count", () => { counts[7].value = "3"; });
    update("shared-size", () => { size.value = 40; });
    update("unchanged-write", () => { for (let index = 0; index < buttons; index++) keys[index].value = "K" + String(index); });
    view.dispose();
    drain();
}

run("default");
run("max256", { maxJobs: 256 });
