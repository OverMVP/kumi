import { Fragment, createElement, jsxMap, ref, type CooldownValue, type KumiNode, type NativeCooldown, type Result, type StyleClass } from "../../src";
import { Link, withNavigation } from "../../router";
import { computed, defineStore, readonly, storeToRefs } from "../../state";
import type { FrameDriver, FrameStep } from "../../src/frame-scheduler";
import { createRuntime } from "../../src/runtime";
import type { FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { cooldownDuration } from "../../wow/cooldown-duration";
import { mountNative, mountNativeArtwork } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

type Script = (this: void, region: FixtureRegion, first: number | string, second: number | boolean) => void;
type Point = { point: string; parent: FixtureRegion; relative: string; x: number; y: number };

interface Metrics {
    readonly created: FixtureRegion[];
    layouts: number;
    textReads: number;
    fontReady: boolean;
}

class FixtureRegion {
    private readonly hooks = new Map<string, Script>();
    point?: Point;
    width = 0;
    height = 0;
    writes = 0;
    shown = true;
    rectValid = true;
    alpha = 1;
    text = "";
    private path = "Fixture.ttf";
    private fontSize = 6;
    private flags = "";
    private spacing = 0;
    private wrap = true;
    texture?: string;
    status?: number;
    cooldown?: CooldownValue;
    cooldownClears = 0;
    cooldownWrites = 0;
    duration?: object;
    durationWrites = 0;
    hideNumbers?: boolean;
    drawEdge?: boolean;
    drawSwipe?: boolean;

    constructor(private readonly metrics: Metrics, readonly parent?: FixtureRegion, private readonly protection: boolean | "unknown" = false, private readonly kind = "Frame") {}

    GetObjectType() { return this.kind; }
    GetParent() { return this.parent; }
    IsForbidden() { return false; }
    IsProtected(): LuaMultiReturn<[boolean | undefined, boolean]> {
        return $multi(this.protection === "unknown" ? undefined : this.protection, this.protection === true);
    }
    HasScript() { return true; }
    HookScript(name: string, callback: Script) { this.hooks.set(name, callback); }
    // Mounted views subscribe to display metrics through a shared event frame.
    private readonly events = new Set<string>();
    IsEventRegistered(event: string) { return this.events.has(event); }
    RegisterEvent(event: string) { this.events.add(event); return true; }
    RegisterUnitEvent(event: string) { this.events.add(event); return true; }
    UnregisterEvent(event: string) { return this.events.delete(event); }
    SetScript(name: string, callback?: Script) {
        if (callback === undefined) this.hooks.delete(name);
        else this.hooks.set(name, callback);
    }
    Click() { this.hooks.get("OnClick")?.(this, "LeftButton", false); }
    scale = 1;
    GetEffectiveScale() { return this.scale; }
    notifySize() { this.hooks.get("OnSizeChanged")?.(this, this.width, this.height); }
    GetSize(): LuaMultiReturn<[number, number]> { return $multi(this.width, this.height); }
    ClearAllPoints() {
        this.point = undefined;
        this.writes++;
    }
    SetPoint(point: string, parent: FixtureRegion, relative: string, x: number, y: number) {
        this.point = { point, parent, relative, x, y };
        this.rectValid = true;
        this.writes++;
    }
    SetSize(width: number, height: number) {
        const changed = width !== this.width || height !== this.height;
        this.width = width;
        this.height = height;
        this.writes++;
        if (changed) this.hooks.get("OnSizeChanged")?.(this, width, height);
    }
    SetWidth(width: number) { this.SetSize(width, this.height); }
    SetHeight(height: number) { this.SetSize(this.width, height); }
    IsShown() { return this.shown; }
    IsVisible(): boolean { return this.shown && (this.parent?.IsVisible() ?? true); }
    IsRectValid() { return this.rectValid; }
    SetShown(shown: boolean) {
        if (shown === this.shown) return;
        this.shown = shown;
        this.hooks.get(shown ? "OnShow" : "OnHide")?.(this, 0, false);
    }
    Hide() { this.SetShown(false); }
    SetAlpha(alpha: number) { this.alpha = alpha; }

    CreateFontString() { return new FixtureRegion(this.metrics, this, false, "FontString"); }
    SetText(value: string) { this.text = value; }
    GetText() { return this.text; }
    SetTextHeight(size: number) { this.fontSize = size; }
    GetFont(): LuaMultiReturn<[string | undefined, number | undefined, string]> {
        if (!this.metrics.fontReady) return $multi(undefined, undefined, this.flags);
        return $multi(this.path, this.fontSize, this.flags);
    }
    SetFont(path: string, size: number, flags = "") {
        this.path = path;
        this.fontSize = size;
        this.flags = flags;
    }
    GetSpacing() { return this.spacing; }
    SetSpacing(spacing: number) { this.spacing = spacing; }
    CanWordWrap() { return this.wrap; }
    SetWordWrap(wrap: boolean) { this.wrap = wrap; }
    GetStringWidth() {
        this.metrics.textReads++;
        return this.text.length * 4;
    }
    GetStringHeight() {
        const natural = this.text.length * 4;
        const lines = this.wrap && this.width > 0 ? Math.max(1, Math.ceil(natural / this.width)) : 1;
        return lines * this.fontSize + (lines - 1) * this.spacing;
    }

    CreateTexture() { return new FixtureRegion(this.metrics, this, false, "Texture"); }
    SetTexture(path: string) { this.texture = path; }
    SetTexCoord() {}
    SetStatusBarTexture(path: string) { this.texture = path; }
    SetMinMaxValues() {}
    SetValue(value: number) { this.status = value; }
    EnableMouse() {}
    Clear() {
        this.cooldown = undefined;
        this.cooldownClears++;
    }
    SetCooldownFromDurationObject(duration: object, clearIfZero: boolean) {
        check(clearIfZero, "Duration cooldowns clear when the client reports zero");
        this.duration = duration;
        this.durationWrites++;
    }
    SetHideCountdownNumbers(hide: boolean) { this.hideNumbers = hide; }
    SetDrawEdge(edge: boolean) { this.drawEdge = edge; }
    SetDrawSwipe(swipe: boolean) { this.drawSwipe = swipe; }
    SetCooldown(start: number, duration: number, rate: number) {
        check(typeof start === "number" && duration > 0 && rate > 0, "SetCooldown requires numeric timing");
        this.cooldown = { start, duration, rate };
        this.cooldownWrites++;
    }
}

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name: string | undefined, parent: FixtureRegion): FixtureRegion;
    InCombatLockdown(this: void): boolean;
    GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]>;
};

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

function defined<T>(item: T | undefined, label: string): T {
    if (item === undefined) error(label);
    return item;
}

function scene(protection: boolean | "unknown" = false, rootProtection: boolean | "unknown" = false) {
    const metrics: Metrics = { created: [], layouts: 0, textReads: 0, fontReady: true };
    const parent = new FixtureRegion(metrics, undefined, protection);
    parent.SetSize(40, 20);
    native.CreateFrame = (kind, name, owner) => {
        const frame = new FixtureRegion(metrics, owner, owner === parent ? rootProtection : false, kind);
        metrics.created.push(frame);
        if (name !== undefined) (native as unknown as Record<string, unknown>)[name] = frame;
        return frame;
    };
    native.InCombatLockdown = () => true;
    native.GetPhysicalScreenSize = () => {
        metrics.layouts++;
        return $multi(1024, 768);
    };

    let now = 0;
    let pending: FrameStep | undefined;
    const driver: FrameDriver = {
        nowMs: () => now,
        start(step) {
            pending = step;
            return () => { if (pending === step) pending = undefined; };
        },
    };
    function tick() {
        now += 16;
        const run = pending;
        if (run === undefined) return;
        const delay = run();
        if (pending === run && delay === undefined) pending = undefined;
    }
    function drain() {
        for (let frame = 0; frame < 12 && pending !== undefined; frame++) tick();
        check(pending === undefined, "The scheduler must go idle");
    }

    const failures: string[] = [];
    const runtime = createRuntime(() => () => {}, failure => { failures.push(failure.reason); }, protect, { driver });
    return { metrics, parent, nativeParent: parent as unknown as FrameParent, runtime, tick, drain, failures,
        queued: () => pending !== undefined };
}

function handles() {
    const refs = new Map<string, FixtureRegion>();
    return {
        capture(name: string) {
            return (region?: object) => {
                if (region === undefined) refs.delete(name);
                else refs.set(name, region as FixtureRegion);
            };
        },
        read: (name: string) => defined(refs.get(name), "Missing handle " + name),
        has: (name: string) => refs.has(name),
    };
}

function rect(region: FixtureRegion, parent: FixtureRegion, x: number, y: number, width: number, height: number) {
    const point = region.point;
    check(point?.point === "TOPLEFT" && point.parent === parent && point.relative === "TOPLEFT"
        && point.x === x && point.y === -y && region.width === width && region.height === height,
    "Unexpected layout rectangle at " + x + ", " + y + " with size " + width + " x " + height);
}

function mixedChildren() {
    const test = scene();
    const refs = handles();
    const label = ref("a");
    const padding = ref<readonly [number, number]>([1, 1]);
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { fullWidth: true, height: 12, style: { display: "flex", padding, alignItems: "flex-start" }, ref: refs.capture("root") },
            createElement("div", { width: 4.6, height: 3, style: { width: 8 }, ref: refs.capture("frame") }),
            createElement("image", { src: { path: "Fixture.png", width: 3.8, height: 2 }, ref: refs.capture("image") }),
            createElement("div", { width: 80, height: 2, anchor: { point: "TOPRIGHT", x: -2, y: -3 }, ref: refs.capture("manual") }),
            createElement("statusbar", { width: 5.2, height: 4, min: 0, max: 100, value: 42, style: { flexGrow: 1, opacity: 0 }, ref: refs.capture("bar") }),
            createElement("span", { value: label, ref: refs.capture("text") }),
        ),
    ));
    const root = refs.read("root");
    const frame = refs.read("frame");
    const image = refs.read("image");
    const overlay = refs.read("manual");
    const bar = refs.read("bar");
    const text = refs.read("text");
    check(test.queued() && test.metrics.layouts === 0 && !root.shown && !frame.shown, "Reveal waits for the first queued layout");
    const overlayWrites = overlay.writes;
    test.tick();
    check(root.shown && root.width === 40 && root.height === 12 && test.metrics.layouts === 1,
        "The first frame commits one visible flex root");
    rect(frame, root, 1, 1, 5, 3);
    rect(image, root, 6, 1, 3, 2);
    rect(bar, root, 9, 1, 26, 4);
    rect(text, root, 35, 1, 4, 6);
    check(image.texture === "Fixture.png" && bar.status === 42 && bar.alpha === 0, "Native paint and status values survive flex geometry");
    check(overlay.point?.point === "TOPRIGHT" && overlay.point.parent === root && overlay.point.x === -2
        && overlay.point.y === -3 && overlay.width === 80 && overlay.writes === overlayWrites,
    "An explicit anchor is out of flow and keeps its native coordinates");
    test.drain();
    check(test.metrics.layouts === 1, "Deferred anchor checks do not rerun layout for an idle root");
    test.parent.SetSize(40, 21);
    check(!test.queued(), "An unrelated containing height does not enqueue layout");
    padding.value = [1, 1];
    test.drain();
    check(test.metrics.layouts === 1, "An equivalent resolved layout binding does not queue a layout pass");

    const frameWrites = frame.writes;
    const imageWrites = image.writes;
    const measured = test.metrics.textReads;
    label.value = "ab";
    label.value = "abcd";
    test.parent.SetSize(52, 20);
    test.parent.SetSize(53, 20);
    test.tick();
    test.drain();
    check(test.metrics.layouts === 2, "Text edits and parent resize share one layout job through anchor checks");
    rect(frame, root, 1, 1, 5, 3);
    rect(image, root, 6, 1, 3, 2);
    rect(bar, root, 9, 1, 27, 4);
    rect(text, root, 36, 1, 16, 6);
    check(root.width === 53 && text.text === "abcd" && test.metrics.textReads > measured,
        "Resize uses the newest root width and newest text metrics");
    check(frame.writes === frameWrites && image.writes === imageWrites && overlay.writes === overlayWrites,
        "Unchanged and manually anchored children receive no geometry writes");

    test.parent.SetSize(54, 20);
    check(test.queued() && mounted.dispose().ok, "A mounted root can be disposed with a pending resize");
    test.parent.SetSize(80, 20);
    test.drain();
    check(test.metrics.layouts === 2 && !root.shown && !refs.has("text") && test.failures.length === 0,
        "Disposal cancels layout and disables the retained native resize hook");
}

function reopenWithAnInvalidAnchor() {
    const test = scene();
    const refs = handles();
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { width: 120, style: { display: "flex", flexDirection: "column" }, ref: refs.capture("menu") },
            createElement("button", { unstyled: true, width: 100, height: 24, ref: refs.capture("options") }),
            createElement("button", { unstyled: true, width: 100, height: 24, ref: refs.capture("macros") })), { initialLayout: "sync" }));
    const menu = refs.read("menu");
    const options = refs.read("options");
    const macros = refs.read("macros");
    const optionsWrites = options.writes;
    const macrosWrites = macros.writes;
    macros.rectValid = false;
    menu.SetShown(false);
    test.drain();
    check(!macros.IsRectValid() && macros.writes === macrosWrites, "A hidden row waits without polling or reanchoring");
    menu.SetShown(true);
    test.drain();
    check(macros.IsRectValid() && macros.writes === macrosWrites + 2, "Reopening repairs the stale row at its unchanged position");
    check(options.writes === optionsWrites, "Reopening preserves the healthy row's anchor");
    menu.SetShown(false);
    menu.SetShown(true);
    check(!test.queued(), "Healthy rows need no repair on later openings");
    check(mounted.dispose().ok && test.failures.length === 0, "Dispose the reopened layout");
}

function percentageSizes() {
    const test = scene();
    const refs = handles();
    const fraction = ref<"50%" | "75%">("50%");
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { style: { display: "flex", width: "75%", height: "50%" }, ref: refs.capture("root") },
            createElement("div", { style: { flexBasis: "50%", height: 3 }, ref: refs.capture("item") }),
            createElement("div", { style: { position: "absolute", left: 0, top: 0, width: fraction, maxWidth: "60%", height: "50%" },
                ref: refs.capture("absolute") }),
            createElement("div", { style: { position: "absolute", display: "flex", left: 0, right: 0, top: 0, height: 3, maxWidth: "30%" },
                ref: refs.capture("limited") }),
            createElement("image", { style: { position: "absolute", left: 0, top: 0, width: "75%", maxWidth: "50%" },
                src: { path: "Fixture.png", width: 4, height: 2 }, ref: refs.capture("image") }),
            createElement("texture", { style: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, maxWidth: "50%" },
                src: "Fixture.png", ref: refs.capture("texture") }),
        ),
    ));
    test.drain();
    const root = refs.read("root");
    const absolute = refs.read("absolute");
    const image = refs.read("image");
    const texture = refs.read("texture");
    check(root.width === 30 && root.height === 10 && refs.read("item").width === 15,
        "A flex root and its flex basis resolve percentages against their containing sizes");
    check(absolute.width === 15 && absolute.height === 5 && image.width === 15 && image.height === 7.5,
        "Absolute percentages use the native parent and preserve the image's aspect ratio");
    check(refs.read("limited").width === 9, "A percentage limit caps a box that sizes between two insets");
    check(texture.width === 15 && texture.point?.point === "BOTTOMLEFT", "An inset texture caps only the requested axis without intrinsic dimensions");

    fraction.value = "75%";
    test.parent.SetSize(80, 40);
    test.drain();
    check(root.width === 60 && root.height === 20 && refs.read("item").width === 30,
        "Parent resize updates the root and its in-flow items");
    check(absolute.width === 36 && absolute.height === 10 && image.width === 30 && image.height === 15,
        "Absolute percentages and limits update when the parent or bindings change");
    check(refs.read("limited").width === 18, "Resize updates the percentage limit on an inset box");
    check(texture.width === 30, "Resize updates the cap of an inset texture");
    check(mounted.dispose().ok, "Dispose the percentage layout");
    test.parent.SetSize(100, 60);
    test.drain();
    check(root.width === 60 && absolute.width === 36 && test.failures.length === 0, "Disposal stops percentage size updates");

    const blockView = value(mountNative(test.nativeParent, test.runtime, () => createElement("div", {
        style: { display: "block", maxWidth: "50%", height: 3 }, ref: refs.capture("block"),
    }), { cssFlow: true }));
    test.drain();
    const block = refs.read("block");
    check(block.width === 50 && block.point?.point.endsWith("LEFT") === true,
        "An auto-width block keeps its leading anchor and applies the percentage cap");
    check(blockView.dispose().ok && test.failures.length === 0, "Dispose the limited block layout");
}

function stagedRows() {
    const test = scene();
    const refs = handles();
    const initial: string[] = [];
    for (let i = 0; i < 48; i++) initial.push("item" + String(i));
    const rows = ref(initial);
    let done = false;
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { width: 30, style: { display: "flex", flexDirection: "column" } },
            jsxMap(() => rows.value, id => id, id => createElement("div", { height: 3, ref: refs.capture(id) })),
        ), { completeStagedMount: failure => {
            check(failure === undefined, "Staged row mount failed");
            done = true;
        } }));
    test.tick();
    check(!done && refs.has("item0") && !refs.has("item47"), "A hidden window splits its initial list in source order");
    test.drain();
    check(done && refs.has("item47") && test.failures.length === 0, "A staged list finishes before the window opens");
    const retained = refs.read("item47");
    rows.value = ["item47", "added"];
    test.drain();
    check(refs.read("item47") === retained && !refs.has("item0") && refs.has("added"), "Later live row changes remain atomic");
    check(mounted.dispose().ok && !refs.has("added"), "Staged children release all handles on dispose");
}

function nestedPlateScale() {
    for (const relative of [true, false]) {
        const test = scene();
        const refs = handles();
        const width = ref(28);
        const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
            createElement("div", { width: 110, height: 15, style: { display: "flex" },
                nativeRelativeLayout: relative ? true : undefined, ref: refs.capture("plate") },
                createElement("div", { width, height: 14, ref: refs.capture("rank"),
                    style: { position: "absolute", display: "flex", left: 0, top: 0 } },
                    createElement("div", { width: 10, height: 10 }))),
        ));
        test.drain();
        const initial = test.metrics.layouts;
        const rank = refs.read("rank");
        rank.scale = 1.15;
        refs.read("plate").notifySize();
        test.drain();
        check(relative ? test.metrics.layouts === initial : test.metrics.layouts > initial,
            "Scale changes only skip fixed descendants of relative roots");
        width.value = 42;
        test.drain();
        check(test.metrics.layouts > initial && Math.abs(rank.width - 42) < 1, "Authored geometry changes still reflow");
        check(mounted.dispose().ok, "Dispose nested scale test");
    }
}

function absoluteCounter() {
    const test = scene();
    const counter = ref("9%");
    const refs = handles();
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { width: 48, height: 12, style: { display: "flex" } },
            createElement("span", { value: counter, ref: refs.capture("label"),
                style: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0 } })),
    ));
    test.drain();
    const initial = test.metrics.layouts;
    counter.value = "100%";
    test.drain();
    check(test.metrics.layouts === initial && refs.read("label").text === "100%", "Absolute text edits do not solve the parent flow");
    check(mounted.dispose().ok, "Dispose fixed counter");
}

function keyedChildren() {
    const test = scene();
    const refs = handles();
    const first = { id: "first", width: 8 };
    const second = { id: "second", width: 9 };
    const inserted = { id: "inserted", width: 10 };
    const rows = ref([first, second]);
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { width: 30, style: { display: "flex", flexDirection: "column", gap: 1 }, ref: refs.capture("root") },
            jsxMap(() => rows.value, item => item.id, item =>
                Fragment({ children: createElement("div", { width: item.width, height: 3, ref: refs.capture(item.id) }) }),
            ),
        ),
    ));
    test.drain();
    const root = refs.read("root");
    const firstChild = refs.read("first");
    const secondChild = refs.read("second");
    const shell = (region: FixtureRegion) => defined(region.parent, "Missing keyed row shell");
    rect(shell(firstChild), root, 0, 0, 30, 3);
    rect(shell(secondChild), root, 0, 4, 30, 3);

    const layouts = test.metrics.layouts;
    rows.value = [second, inserted, first];
    test.drain();
    const insertedChild = refs.read("inserted");
    check(refs.read("first") === firstChild && refs.read("second") === secondChild && test.metrics.layouts === layouts + 1,
        "Keyed reordering preserves existing handles and commits one new layout");
    rect(shell(secondChild), root, 0, 0, 30, 3);
    rect(shell(insertedChild), root, 0, 4, 30, 3);
    rect(shell(firstChild), root, 0, 8, 30, 3);

    const retiredWrites = shell(secondChild).writes;
    rows.value = [inserted, first];
    test.drain();
    rect(shell(insertedChild), root, 0, 0, 30, 3);
    rect(shell(firstChild), root, 0, 4, 30, 3);
    check(!refs.has("second") && !shell(secondChild).shown && shell(secondChild).writes === retiredWrites && test.failures.length === 0,
        "Removing a keyed row retires its refs without mutating its old geometry");
    check(mounted.dispose().ok, "Dispose keyed root");
    test.drain();
}

function gridChildren() {
    const test = scene();
    const refs = handles();
    const columns = ref("10px 1fr 2fr");
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", {
            width: 40, style: { display: "grid", gridTemplateColumns: columns, columnGap: 2, rowGap: 3 },
            ref: refs.capture("root"),
        },
        createElement("div", { height: 4, ref: refs.capture("first") }),
        createElement("div", {
            height: 6, style: { display: "flex", gap: 1, gridColumn: "span 2" }, ref: refs.capture("nested"),
        },
        createElement("div", { width: 5, height: 3, ref: refs.capture("left") }),
        createElement("div", { width: 4, height: 4, ref: refs.capture("right") })),
        createElement("div", { height: 3, style: { gridColumn: "span 3" }, ref: refs.capture("wide") })),
    ));
    test.drain();
    const root = refs.read("root");
    const nested = refs.read("nested");
    const first = refs.read("first");
    const wide = refs.read("wide");
    check(root.height === 12 && test.metrics.layouts === 1, "Grid keeps auto rows and shares one solve with nested flex");
    rect(first, root, 0, 0, 10, 4);
    rect(nested, root, 12, 0, 28, 6);
    rect(refs.read("left"), nested, 0, 0, 5, 3);
    rect(refs.read("right"), nested, 6, 0, 4, 4);
    rect(wide, root, 0, 9, 40, 3);

    columns.value = "9px repeat(2, 1fr)";
    columns.value = "8px repeat(2, 1fr)";
    test.drain();
    rect(first, root, 0, 0, 8, 4);
    rect(nested, root, 10, 0, 30, 6);
    check(test.metrics.layouts === 2 && refs.read("nested") === nested, "Reactive grid resizes existing handles once");
    columns.value = "repeat(0, 1fr)";
    test.drain();
    rect(nested, root, 10, 0, 30, 6);
    check(test.failures.some(reason => reason.includes("gridTemplateColumns")) && test.metrics.layouts === 2,
        "Invalid reactive tracks report failure and retain the last grid geometry");
    check(mounted.dispose().ok, "Dispose grid root");
}

function fontRetry() {
    const test = scene();
    const refs = handles();
    const label = ref("unready");
    test.metrics.fontReady = false;
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { width: 28, height: 14, style: { display: "flex", alignItems: "flex-start" }, ref: refs.capture("root") },
            createElement("span", { value: label, ref: refs.capture("text") }),
        ),
    ));
    test.drain();
    const text = refs.read("text");
    check(test.metrics.layouts === 2 && test.metrics.textReads === 0 && text.width === 0.01,
        "Unavailable font yields the minimum native width and only one retry per revision");
    test.metrics.fontReady = true;
    label.value = "new";
    test.drain();
    rect(text, refs.read("root"), 0, 0, 12, 6);
    check(test.metrics.layouts === 3 && test.metrics.textReads > 0 && test.failures.length === 0,
        "A changed text/font revision replaces the fallback");
    check(mounted.dispose().ok, "Dispose text root");
}

function protectedBoundaries() {
    for (const protection of [true, "unknown"] as const) {
        const test = scene(false, protection);
        const result = mountNative(test.nativeParent, test.runtime, () =>
            createElement("div", { style: { display: "flex" }, width: 20, height: 12 },
                createElement("div", { width: 8, height: 8 }),
            ),
        );
        check(!result.ok && result.reason.includes("unprotected") && test.metrics.layouts === 0 && !test.queued()
            && test.metrics.created.every(item => item.writes === 0),
        "A protected or unreadable layout region fails before queuing layout or writing native geometry");
    }

    const test = scene(true);
    native.InCombatLockdown = () => false;
    const writes = test.parent.writes;
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { style: { display: "flex" }, fullWidth: true, height: 12 },
            createElement("div", { width: 8, height: 8 }),
        ), { unanchoredRoot: true }));
    test.drain();
    check(test.metrics.layouts === 1 && test.metrics.created[0].width === 40 && test.parent.writes === writes,
        `Outside combat an unanchored layout can read a protected ancestor (layouts ${test.metrics.layouts}, root width ${test.metrics.created[0].width}, ancestor geometry writes ${test.parent.writes - writes})`);
    check(mounted.dispose().ok, "Dispose the layout under a protected ancestor");
}

function optionalCooldowns() {
    const test = scene();
    const timing = ref<CooldownValue | undefined>(undefined);
    const useTimers = defineStore("native-timers", () => ({
        readonlyTimer: readonly(timing),
        computedTimer: computed(() => timing.value),
    }));
    const owner = test.runtime.scope();
    const { readonlyTimer, computedTimer } = storeToRefs(useTimers(owner));
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { width: 40, height: 12 },
            createElement("cooldown", { value: timing, width: 8, height: 8 }),
            createElement("cooldown", { value: readonlyTimer, width: 8, height: 8 }),
            createElement("cooldown", { value: computedTimer, width: 8, height: 8 }),
        ),
    ));
    const dials = test.metrics.created.filter(frame => frame.GetObjectType() === "Cooldown");
    check(dials.length === 3 && dials.every(dial => dial.cooldownClears === 1 && dial.cooldownWrites === 0),
        "An empty ref clears each dial on mount");

    timing.value = { start: 12, duration: 16, rate: 1 };
    test.drain();
    check(dials.every(dial => dial.cooldown?.start === 12 && dial.cooldownWrites === 1),
        "Waiting dials subscribe to subsequent timing");
    timing.value = { start: 12, duration: 16, rate: 1 };
    test.drain();
    check(dials.every(dial => dial.cooldownWrites === 1), "Equivalent timing does not restart a dial");

    timing.value = undefined;
    test.drain();
    check(dials.every(dial => dial.cooldown === undefined && dial.cooldownClears === 2),
        "Clearing timing clears visible cooldowns");
    check(mounted.dispose().ok && owner.dispose().ok && test.failures.length === 0, "Dispose cooldown bindings");
}

function nativeCooldowns() {
    const test = scene();
    const first = { kind: "duration" };
    const timing = ref<CooldownValue | NativeCooldown | undefined>(cooldownDuration(first as never));
    const countdown = ref(false);
    const mounted = value(mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { width: 12, height: 12 },
            createElement("cooldown", { value: timing, countdown, edge: true, swipe: false, width: 8, height: 8 }))));
    const dial = test.metrics.created.filter(frame => frame.GetObjectType() === "Cooldown")[0];
    check(dial.duration === first && dial.durationWrites === 1 && dial.cooldownWrites === 0,
        "A boxed duration reaches the native cooldown without numeric timing");
    check(dial.hideNumbers === true && dial.drawEdge === true && dial.drawSwipe === false, "Countdown, edge and swipe props reach the native cooldown");
    countdown.value = true;
    test.drain();
    check(dial.hideNumbers === false, "The countdown binding shows the client's numbers");
    const box = timing.value;
    timing.value = box;
    test.drain();
    check(dial.durationWrites === 1, "The same box does not restart the cooldown");
    timing.value = cooldownDuration(first as never);
    test.drain();
    check(dial.durationWrites === 2, "A new box from a client event restarts the cooldown");
    timing.value = { start: 5, duration: 10, rate: 1 };
    test.drain();
    check(dial.cooldown?.start === 5 && dial.cooldownWrites === 1, "Numeric timing can follow a boxed duration");
    timing.value = cooldownDuration(first as never);
    test.drain();
    check(dial.durationWrites === 3, "A boxed duration can follow numeric timing");
    timing.value = undefined;
    test.drain();
    check(dial.cooldownClears === 1, "Clearing the duration clears the cooldown");
    check(mounted.dispose().ok && test.failures.length === 0, "Dispose duration cooldowns");
}

function deferredCooldownBindings() {
    const test = scene();
    const timing = ref<CooldownValue | undefined>(undefined);
    const render = () => createElement("div", { width: 12, height: 12 },
        createElement("cooldown", { value: timing, deferMount: true, width: 8, height: 8 }));
    const dials = () => test.metrics.created.filter(frame => frame.GetObjectType() === "Cooldown");
    const deferred = value(mountNative(test.nativeParent, test.runtime, render));
    check(dials().length === 0 && deferred.dispose().ok, "A waiting cooldown can be disposed before it creates a frame");
    timing.value = { start: 5, duration: 10, rate: 1 };
    test.drain();
    check(dials().length === 0, "Disposed cooldown does not mount on a later update");

    timing.value = undefined;
    const manual = value(mountNative(test.nativeParent, test.runtime, render, { bindings: "manual" }));
    const dial = defined(dials()[0], "Manual bindings create the frame on mount");
    const flush = defined(manual.flushBindings, "Manual view exposes a commit");
    timing.value = { start: 5, duration: 10, rate: 1 };
    test.drain();
    check(dial.cooldownWrites === 0, "Manual cooldown waits for an explicit commit");
    check(flush().ok && dial.cooldownWrites === 1, "Manual commit updates the cooldown");
    check(manual.dispose().ok && test.failures.length === 0, "Dispose manual cooldown bindings");
}

function nativeArtwork() {
    const test = scene();
    const refs = handles();
    const width = ref(26);
    const text = () => createElement("text", { value: "2", width, ref: refs.capture("count"),
        style: { position: "absolute", right: 3, bottom: 4, height: 12 } });
    const snapshot = value(mountNativeArtwork(test.nativeParent, test.runtime, () => createElement(Fragment, {},
        createElement("image", { src: { path: "Fixture.tga" }, ref: refs.capture("icon"),
            style: { position: "absolute", left: 1, right: 2, top: 3, bottom: 4 } }), text())));
    const icon = refs.read("icon");
    const count = refs.read("count");
    check(icon.point?.point === "BOTTOMRIGHT" && icon.point.parent === test.parent && icon.point.x === -2 && icon.point.y === 4,
        "Literal aura artwork anchors both insets to the native parent");
    check(count.width === 26 && count.height === 12 && count.text === "2" && count.point?.point === "BOTTOMRIGHT",
        "A bound width is resolved for the initial aura art without changing anchor placement");
    width.value = 34;
    test.drain();
    check(count.width === 26, "Aura art snapshots only the initial width");
    check(snapshot.dispose().ok && !refs.has("icon") && !refs.has("count") && icon.shown && count.shown,
        "Dispose clears aura artwork refs while its native owner keeps the art");

    const live = value(mountNative(test.nativeParent, test.runtime, text, { regionsOnly: "native-owned" }));
    width.value = 38;
    test.drain();
    check(refs.read("count").width === 38 && live.dispose().ok, "Regular borrowed artwork retains live bindings");

    let node: KumiNode<"frame"> | undefined;
    const queried = value(mountNativeArtwork(test.nativeParent, test.runtime, () => createElement("div", {
        nodeRef: next => { node = next; }, style: { position: "absolute", left: 0, top: 0 },
    }, text())));
    check(node?.firstChild?.kind === "text" && node.firstChild.native !== undefined,
        "A node ref preserves the logical tree for native artwork");
    check(queried.dispose().ok && node === undefined && test.failures.length === 0, "Dispose the logical artwork tree");

    const failed = mountNativeArtwork(test.nativeParent, test.runtime, () => createElement(Fragment, {},
        createElement("image", { src: { path: "Fixture.tga" }, ref: refs.capture("icon"), width: 10, height: 10 }),
        createElement("text", { value: () => error("Unreadable aura label") })));
    check(!failed.ok && failed.reason.includes("Unreadable aura label") && !refs.has("icon"),
        "A throwing snapshot binding fails through the host boundary and clears earlier refs");
}

function namedButtons() {
    const test = scene();
    const named = (name: string) => mountNative(test.nativeParent, test.runtime, () =>
        createElement("div", { width: 20, height: 20 }, createElement("button", { value: "", unstyled: true, name, width: 8, height: 8 })));
    (native as unknown as Record<string, unknown>).ForeignButton = {};
    const first = named("KumiFixtureButton");
    check(first.ok && (native as unknown as Record<string, unknown>).KumiFixtureButton !== undefined, "A named button takes its global name");
    check(first.ok && first.value.dispose().ok, "Dispose the named button");
    const again = named("KumiFixtureButton");
    check(again.ok, "A remount may take its own name again");
    check(again.ok && again.value.dispose().ok, "Dispose the remounted button");
    check(!named("ForeignButton").ok, "A button cannot take a global that another addon owns");
    check(!named("1Invalid").ok, "A button name must be a Lua identifier");
}

function sidebarLinks() {
    const test = scene();
    const refs = handles();
    const path = ref("/settings");
    const pages = ref(["/settings", "/profiles"]);
    const button: StyleClass = { className: "button", display: "flex", width: "fit-content", height: 20 };
    const row: StyleClass = { className: "row", width: "100%", padding: [0, 8] };
    const selected: StyleClass = { className: "selected", height: 24 };
    const mounted = value(mountNative(test.nativeParent, test.runtime, () => value(withNavigation({
        path,
        navigate: next => { path.value = next; },
    }, () => createElement("div", { width: 120, style: { display: "flex", flexDirection: "column" } },
        jsxMap(() => pages.value, page => page, page => createElement(Link, {
            to: page,
            className: page === "/settings" ? [button, row] : active => active ? [button, row, selected] : [button, row],
        }, createElement("span", { value: "Profiles and presets", ref: page === "/settings" ? refs.capture("label") : undefined }))),
    ), protect))));
    const visibleButtons = () => test.metrics.created.filter(frame => frame.GetObjectType() === "Button" && frame.shown);
    test.drain();
    const before = visibleButtons();
    check(before.length === 2 && before.every(frame => frame.width === 120), "Navigation rows stretch over a fit-content base class");
    check(refs.read("label").width === 80 && refs.read("label").point?.x === 8,
        "The sidebar label stays in flow at its natural width");

    before[1].Click();
    test.drain();
    const after = visibleButtons();
    check(path.value === "/profiles", "A link in a keyed row navigates on click");
    check(after.length === 2 && after[0] === before[0],
        `Changing a link class preserves the other row (visible ${after.length}, old shown ${before[1].shown}, failures ${test.failures.join(", ")})`);
    check(after[1].height === 24, "The active link class updates native layout");
    pages.value = [...pages.value, "/help"];
    test.drain();
    check(visibleButtons().length === 3 && visibleButtons().every(frame => frame.width === 120) && test.failures.length === 0,
        "Dynamically added links inherit the router context and row width");
    check(mounted.dispose().ok, "Dispose the navigation rows");
}

mixedChildren();
reopenWithAnInvalidAnchor();
percentageSizes();
stagedRows();
nestedPlateScale();
absoluteCounter();
keyedChildren();
gridChildren();
fontRetry();
protectedBoundaries();
optionalCooldowns();
nativeCooldowns();
deferredCooldownBindings();
nativeArtwork();
namedButtons();
sidebarLinks();

print("Native flex and grid geometry, reactive rows, protection and disposal passed");
