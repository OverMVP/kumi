import { createElement, ownedArray, ownedMap, ref, type KumiNode, type Result } from "../../src";
import type { CssBorder } from "../../src/css-v1";
import type { FrameStep } from "../../src/frame-scheduler";
import { jsxList } from "../../src/keyed-list";
import { createRuntime } from "../../src/runtime";
import type { FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function setmetatable<T extends object>(this: void, value: T, meta: { __eq(this: void): boolean }): T;
declare function print(this: void, message: string): void;

type Script = (this: void, frame: Region, ...values: unknown[]) => void;
type Point = { point: string; relative: string; target: Region; x: number; y: number };
type Bounds = { x: number; y: number; width: number; height: number };
type Metrics = { writes: number; layouts: number; created: number };

function fraction(point: string, low: string, high: string) {
    return point.includes(low) ? 0 : point.includes(high) ? 1 : 0.5;
}

class Region {
    readonly children: Region[] = [];
    readonly points = ownedMap<string, Point>();
    private readonly scripts = new Map<string, Script>();
    private readonly hooks = new Map<string, Script[]>();
    private width = 0;
    private height = 0;
    private previousWidth = 0;
    private previousHeight = 0;
    private all?: Region;
    private shown = true;
    private clickEnabled = false;
    private scroll = 0;
    clips = false;
    wheel = false;
    scrollChild?: Region;

    constructor(readonly kind: string, private readonly metrics: Metrics, readonly parent?: Region) {
        parent?.children.push(this);
        metrics.created++;
    }

    private readonly events = new Set<string>();

    GetObjectType() { return this.kind; }
    IsEventRegistered(event: string) { return this.events.has(event); }
    RegisterEvent(event: string) { this.events.add(event); return true; }
    UnregisterEvent(event: string) { return this.events.delete(event); }
    GetParent() { return this.parent; }
    scale = 1;
    scaledRange = false;
    GetEffectiveScale() { return this.scale; }
    IsForbidden() { return false; }
    IsProtected(): LuaMultiReturn<[boolean, boolean]> { return $multi(false, false); }
    HasScript() { return true; }
    GetScript(name: string) { return this.scripts.get(name); }
    SetScript(name: string, script?: Script) {
        this.metrics.writes++;
        if (script === undefined) this.scripts.delete(name);
        else this.scripts.set(name, script);
    }
    HookScript(name: string, script: Script) {
        this.metrics.writes++;
        const hooks = this.hooks.get(name) ?? [];
        hooks.push(script);
        this.hooks.set(name, hooks);
    }
    fire(name: string, ...values: unknown[]) {
        this.scripts.get(name)?.(this, ...values);
        for (const hook of this.hooks.get(name) ?? []) hook(this, ...values);
    }
    IsShown() { return this.shown; }
    IsVisible(): boolean { return this.shown && this.parent?.IsVisible() !== false; }
    SetShown(next: boolean) {
        this.metrics.writes++;
        const previous = this.IsVisible();
        this.shown = next;
        if (this.IsVisible() !== previous) this.notifyVisibility(next);
    }
    private notifyVisibility(shown: boolean) {
        this.fire(shown ? "OnShow" : "OnHide");
        for (const child of this.children) if (child.shown) child.notifyVisibility(shown);
    }
    Hide() { this.SetShown(false); }
    SetClipsChildren(clip: boolean) { this.metrics.writes++; this.clips = clip; }
    SetMouseClickEnabled(enabled: boolean) { this.metrics.writes++; this.clickEnabled = enabled; }
    IsMouseClickEnabled() { return this.clickEnabled; }
    IsMouseOver() { return this.IsVisible(); }
    press() {
        if (!this.clickEnabled || !this.IsVisible()) return;
        this.fire("OnMouseDown", "LeftButton");
        this.fire("OnMouseUp", "LeftButton");
    }

    private axis(horizontal: boolean): [origin: number, size: number] {
        const low = horizontal ? "LEFT" : "BOTTOM";
        const high = horizontal ? "RIGHT" : "TOP";
        let size = horizontal ? this.width : this.height;
        let start: number | undefined;
        let ownStart = 0;
        for (const [, point] of this.points) {
            const [position, length] = point.target.axis(horizontal);
            const value = position + fraction(point.relative, low, high) * length + (horizontal ? point.x : point.y);
            const own = fraction(point.point, low, high);
            if (start === undefined) { start = value; ownStart = own; }
            else if (own !== ownStart) { size = Math.max(0, (value - start) / (own - ownStart)); break; }
        }
        if (this.all !== undefined) return this.all.axis(horizontal);
        return [(start ?? 0) - ownStart * size, size];
    }
    sizeReads = 0;
    unmeasured = false;
    GetHeight() { return this.axis(false)[1]; }
    GetSize(): LuaMultiReturn<[number, number]> {
        this.sizeReads++;
        if (this.unmeasured) error("Parent geometry not available yet");
        return $multi(this.axis(true)[1], this.axis(false)[1]);
    }
    bounds(): Bounds {
        const [x, width] = this.axis(true), [y, height] = this.axis(false);
        return { x, y, width, height };
    }
    private refreshSize() {
        const [width, height] = this.GetSize();
        if (width !== this.previousWidth || height !== this.previousHeight) {
            this.previousWidth = width;
            this.previousHeight = height;
            this.fire("OnSizeChanged", width, height);
            for (const child of this.children) child.refreshSize();
        }
    }
    ClearAllPoints() { this.metrics.writes++; this.points.clear(); this.all = undefined; this.refreshSize(); }
    SetPoint(point: string, target: Region, relative: string, x: number, y: number) {
        this.metrics.writes++;
        this.points.set(point, { point, relative, target, x, y });
        this.refreshSize();
    }
    SetAllPoints(target: Region) { this.metrics.writes++; this.all = target; this.refreshSize(); }
    SetSize(width: number, height: number) { this.metrics.writes++; this.width = width; this.height = height; this.refreshSize(); }
    SetWidth(width: number) { this.SetSize(width, this.height); }
    SetHeight(height: number) { this.SetSize(this.width, height); }
    CreateTexture() { return new Region("Texture", this.metrics, this); }
    CreateMaskTexture() { return new Region("MaskTexture", this.metrics, this); }
    SetColorTexture() { this.metrics.writes++; }
    alpha = 1;
    SetAlpha(value: number) { this.alpha = value; this.metrics.writes++; }
    SetVertexColor() { this.metrics.writes++; }
    SetTexture() { this.metrics.writes++; return true; }
    coords?: number[];
    mode?: string;
    gray?: boolean;
    SetTexCoord(l: number, r: number, t: number, b: number) { this.metrics.writes++; this.coords = [l, r, t, b]; }
    SetBlendMode(mode: string) { this.mode = mode; }
    SetDesaturated(gray: boolean) { this.gray = gray; }
    SetTextureSliceMargins() { this.metrics.writes++; }
    AddMaskTexture() { this.metrics.writes++; }
    RemoveMaskTexture() { this.metrics.writes++; }

    EnableMouseWheel(enabled: boolean) { this.metrics.writes++; this.wheel = enabled; }
    SetScrollChild(child: Region) { this.metrics.writes++; this.scrollChild = child; }
    GetVerticalScroll() { return this.scroll; }
    GetVerticalScrollRange() {
        const extent = Math.max(0, (this.scrollChild?.axis(false)[1] ?? 0) - this.axis(false)[1]);
        return this.scaledRange ? extent * this.scale : extent;
    }
    SetVerticalScroll(offset: number) { this.metrics.writes++; this.scroll = offset; }
}

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name?: string, parent?: Region): Region;
    InCombatLockdown(this: void): boolean;
    GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]>;
    geterrorhandler(this: void): (this: void, reason: unknown) => void;
};

let checks = 0;
function check(condition: unknown, label: string) {
    checks++;
    if (!condition) error(label);
}

function value<T>(result: Result<T>): T { return result.ok ? result.value : error(result.reason); }
function defined<T>(item: T | undefined, label: string): T { return item === undefined ? error(label) : item; }

function fixture() {
    const metrics: Metrics = { writes: 0, layouts: 0, created: 0 };
    const errors: unknown[] = [];
    const parent = new Region("Frame", metrics);
    parent.SetSize(200, 120);
    const refs = new Map<string, Region>();
    native.CreateFrame = (kind, _name, owner) => new Region(kind, metrics, owner);
    native.InCombatLockdown = () => false;
    native.GetPhysicalScreenSize = () => $multi(1024, 768);
    native.geterrorhandler = () => reason => { errors.push(reason); };
    let next: FrameStep | undefined;
    const labels = ownedArray<string>();
    const runtime = createRuntime(() => () => {}, failure => { errors.push(failure.reason); }, protect, {
        driver: {
            start(step) { next = step; return () => { if (next === step) next = undefined; }; },
            onJob(label) { labels.push(label); if (label === "Native layout") metrics.layouts++; },
        },
    });
    function drain(expectedErrors = 0) {
        for (let frame = 0; frame < 30 && next !== undefined; frame++) {
            const step = next;
            if (step() === undefined && next === step) next = undefined;
        }
        check(next === undefined && errors.length === expectedErrors,
            "The frame budget must settle with the expected diagnostics: " + errors.map(reason => String(reason)).join(", "));
    }
    function capture(name: string) {
        return (region?: object) => {
            if (region === undefined) refs.delete(name);
            else refs.set(name, region as Region);
        };
    }
    function idle(expectedErrors = 0) {
        const { created, writes, layouts } = metrics;
        drain(expectedErrors);
        check(metrics.created === created && metrics.writes === writes && metrics.layouts === layouts,
            "An unchanged view allocates, solves, and writes nothing on idle frames");
    }
    function tick() {
        const step = next;
        if (step && step() === undefined && next === step) next = undefined;
    }
    return { runtime, parent: parent as unknown as FrameParent, metrics, errors, capture, labels, tick,
        get: (name: string) => defined(refs.get(name), "Expected mounted native region: " + name), drain, idle };
}

function rect(frame: Region, parent: Region, x: number, top: number, width: number, height: number, label: string) {
    const outer = parent.bounds();
    const actual = frame.bounds();
    const result = [actual.x - outer.x, outer.y + outer.height - actual.y - actual.height, actual.width, actual.height];
    const expected = [x, top, width, height];
    check(result.every((coordinate, index) => coordinate === expected[index]),
        `${label}, expected ${x},${top},${width},${height}, received ${result.join(",")}`);
}

const border: CssBorder = {
    top: { width: 1, color: "#ffffff" }, right: { width: 2, color: "#ffffff" },
    bottom: { width: 3, color: "#ffffff" }, left: { width: 4, color: "#ffffff" },
};

function fadeRow() {
    const test = fixture();
    const shown = ref(true);
    let seconds = 0;
    (api as unknown as Record<string, unknown>).GetTime = () => seconds;
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 100, height: 20, style: { display: "flex" } },
            createElement("div", { shown, ref: test.capture("warning"), width: 40, height: 20,
                style: { transitions: { visibility: { duration: 1, timing: "linear" } } } }),
            createElement("div", { width: 20, height: 20, ref: test.capture("next") }))));
    const warning = test.get("warning"), sibling = test.get("next");
    test.tick();
    seconds = 1;
    test.drain();
    const placed = sibling.bounds().x;
    shown.value = false;
    test.tick();
    seconds = 1.5;
    test.tick();
    check(warning.IsShown() && warning.alpha === 0.5 && sibling.bounds().x === placed, "Leaving keeps the row in flow");
    shown.value = true;
    test.tick();
    check(warning.alpha === 0.5, "Reversal continues from the painted opacity");
    seconds = 2.5;
    test.drain();
    check(warning.alpha === 1 && warning.IsShown(), "A cancelled exit cannot hide the row");
    shown.value = false;
    test.tick();
    seconds = 3.5;
    test.drain();
    check(!warning.IsShown() && sibling.bounds().x === placed - 40, "Exit releases space after the fade");
    value(mounted.dispose());
    test.idle();
}
fadeRow();

function profileParts() {
    const test = fixture();
    const pending = ref(false);
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 100, height: 40, ref: test.capture("root"), style: {
            display: "flex", before: { position: "absolute", left: 1, top: 3, bottom: 3, width: 2, backgroundColor: "#00ffff" },
            parts: { badge: { className: "summary::part(badge)", width: 20, height: 10,
                stateStyles: [{ when: ["state(pending)"], paint: { opacity: 0.4 } }] } },
        } }, createElement("div", { part: "badge", cssStates: { pending }, ref: test.capture("badge") }))));
    test.drain();
    const root = test.get("root"), badge = test.get("badge");
    check(root.children.length === 2 && root.children[0]?.kind === "Texture", "Decoration adds a texture only");
    rect(root.children[0]!, root, 1, 3, 2, 34, "Decoration uses absolute insets");
    check(badge.bounds().width === 20 && badge.alpha === 1, "The part styles an existing child");
    const layouts = test.metrics.layouts;
    pending.value = true;
    test.drain();
    check(badge.alpha === 0.4 && layouts === test.metrics.layouts, "State paint does not run layout");
    pending.value = false;
    test.drain();
    check(badge.alpha === 1, "The part restores base opacity");
    value(mounted.dispose());
    pending.value = true;
    test.idle();
}
profileParts();

function cssAnchors() {
    const test = fixture();
    const dx = ref("4px"), dy = ref("5px"), pin = ref("center");
    const shared = { className: "badge", anchor: { point: "CENTER" as const, x: 1, y: -2 },
        styleTokens: [
            { path: ["anchor", "point"], token: "--pin" as const, kind: "anchorPoint", fallback: "CENTER", source: "center" },
            { path: ["anchor", "x"], token: "--dx" as const, kind: "signedLength", fallback: 1, source: "1px" },
            { path: ["anchor", "y"], token: "--dy" as const, kind: "anchorY", fallback: -2, source: "2px" },
        ] };
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { ref: test.capture("root"), width: 100, height: 40, style: { display: "flex" } },
            createElement("div", { className: shared, cssVars: { "--dx": dx, "--dy": dy, "--pin": pin }, ref: test.capture("badge"), width: 20, height: 10 }),
            createElement("div", { className: shared, ref: test.capture("other"), width: 20, height: 10 }),
            createElement("div", { className: { className: "fixed", anchor: { point: "RIGHT", x: -3 } },
                ref: test.capture("fixed"), width: 8, height: 8 }),
            createElement("div", { className: shared, anchor: { point: "TOPLEFT" }, width: 8, height: 8, ref: test.capture("explicit") }),
            createElement("div", { width: 9, height: 10, ref: test.capture("flow") }))));
    test.drain();
    const root = test.get("root"), badge = test.get("badge");
    rect(badge, root, 44, 20, 20, 10, "CSS offsets grow right and down");
    rect(test.get("fixed"), root, 89, 16, 8, 8, "Static anchor is outside the flex row");
    rect(test.get("flow"), root, 0, 0, 9, 10, "Anchored controls leave the first flow cell free");
    rect(test.get("explicit"), root, 0, 0, 8, 8, "Explicit JSX anchor overrides CSS");
    const layouts = test.metrics.layouts;
    dx.value = "-8px";
    dy.value = "-3px";
    test.drain();
    rect(badge, root, 32, 12, 20, 10, "Live settings reach the existing frame");
    rect(test.get("other"), root, 41, 17, 20, 10, "A second instance retains its own fallback");
    check(test.get("badge") === badge && test.metrics.layouts === layouts, "Moving the overlay never remounts or solves its row");
    dy.value = "2px";
    test.drain();
    rect(badge, root, 32, 17, 20, 10, "Restoring the fallback restores native Y");
    pin.value = "top-right";
    test.drain();
    rect(badge, root, 72, 2, 20, 10, "A setting changes the reference point");
    check(badge.points.get("CENTER") === undefined, "Changing the point clears the old native anchor");
    value(mounted.dispose());
    const writes = test.metrics.writes;
    dx.value = "6px";
    test.drain();
    check(writes === test.metrics.writes, "No anchor writes after disposal");
}
cssAnchors();

function flexAndBorderBox() {
    const test = fixture();
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 100, height: 40,
            style: { display: "flex", gap: 3, padding: [2, 3, 4, 5], border, alignItems: "flex-start" }, ref: test.capture("root") },
        createElement("div", { width: 8, height: 18, style: { minWidth: 12, maxHeight: 10, margin: [2, 3, 4, -2] }, ref: test.capture("first") }),
        createElement("div", { width: 60, height: 14, style: { position: "absolute", right: 2, bottom: 3 }, ref: test.capture("absolute") }),
        createElement("div", { width: 16, height: 6, anchor: { point: "BOTTOMRIGHT", x: -2, y: 2 },
            style: { position: "absolute", left: 10, top: 40 }, ref: test.capture("manual") }),
        createElement("div", { width: 50, height: 4, style: { maxWidth: 20, minHeight: 6, margin: [1, 0, 0, 4] }, ref: test.capture("second") })),
    ));
    test.drain();
    const root = test.get("root");
    check(root.bounds().width === 100 && root.bounds().height === 40 && test.metrics.layouts === 1,
        "Border and padding preserve the declared flex outer size in one solve");
    rect(test.get("first"), root, 7, 5, 12, 10, "Flex combines left-negative margin with minimum width and maximum height");
    rect(test.get("absolute"), root, 38, 23, 60, 14, "The absolute box uses the flex parent's outer rectangle");
    rect(test.get("manual"), root, 82, 32, 16, 6, "An explicit native anchor retains precedence over CSS position");
    rect(test.get("second"), root, 29, 4, 20, 6, "Flex sibling spacing includes margins, padding and border insets while skipping absolute boxes");
    test.idle();
    value(mounted.dispose());
}

function viewLabel() {
    const test = fixture();
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 50, height: 20, style: { display: "flex" } }, createElement("div", { width: 10, height: 10 })),
    { layoutLabel: "demoHud view 1" }));
    test.drain();
    let named = 0;
    let bare = 0;
    for (const label of test.labels) {
        if (label === "Native layout demoHud view 1") named += 1;
        if (label === "Native layout") bare += 1;
    }
    check(named >= 1 && bare === 0, "A view's layout job carries the view's name: " + String(named) + " named, " + String(bare) + " bare");
    value(mounted.dispose());
}

function gridAndPosition() {
    const test = fixture();
    const left = ref(4);
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 90, height: 48, ref: test.capture("root"),
            style: { display: "grid", gridTemplateColumns: "30px 34px", gridTemplateRows: "20px 14px", columnGap: 4, rowGap: 2,
                padding: [1, 1, 1, 2], justifyItems: "start", alignItems: "start" } },
        createElement("div", { width: 4, height: 19, style: { minWidth: 12, maxHeight: 9, margin: [2, 3, 5, 4] }, ref: test.capture("first") }),
        createElement("div", { ref: test.capture("stretch"), style: { position: "absolute", left, right: 5, top: 6, bottom: 7 } }),
        createElement("div", { width: 29, height: 4, style: { maxWidth: 20, minHeight: 7, margin: [-1, 0, 0, -2] }, ref: test.capture("second") }),
        createElement("div", { width: 11, height: 8, style: { position: "absolute", left: 3, right: 40, top: 2, bottom: 20 }, ref: test.capture("explicit") }),
        createElement("div", { width: 15, height: 4, style: { position: "absolute", right: 9, bottom: 11 }, ref: test.capture("corner") }),
        createElement("div", { width: 30, height: 4, style: { display: "none" }, ref: test.capture("hidden") }),
        createElement("div", { width: 18, height: 11, style: { margin: [1, 0, 0, 0] }, ref: test.capture("third") })),
    ));
    test.drain();
    const root = test.get("root");
    rect(test.get("first"), root, 6, 3, 12, 9, "Grid clamps an explicit preferred size inside its margins");
    rect(test.get("second"), root, 34, 0, 20, 7, "Grid negative top/left margins and min/max shape the second cell");
    rect(test.get("third"), root, 2, 24, 18, 11, "Absolute and display-none nodes do not consume grid cells");
    check(!test.get("hidden").IsShown(), "Static display none hides the mounted native handle");

    const stretch = test.get("stretch");
    rect(stretch, root, 4, 6, 81, 35, "Opposite absolute insets stretch both automatic axes");
    check(stretch.points.get("TOPLEFT")?.target === root && stretch.points.get("BOTTOMRIGHT")?.target === root,
        "Both absolute corners attach to the same containing frame");
    rect(test.get("explicit"), root, 3, 2, 11, 8, "Left and top win when explicit width and height already size the axes");
    rect(test.get("corner"), root, 66, 33, 15, 4, "Right and bottom alone use the matching outward corner");
    const layouts = test.metrics.layouts;
    left.value = -3;
    test.drain();
    rect(stretch, root, -3, 6, 88, 35, "A reactive signed inset updates the absolute box");
    check(test.metrics.layouts === layouts, "Changing an absolute inset queues no additional grid pass");
    test.idle();
    value(mounted.dispose());
}

function responsiveLengths() {
    const test = fixture();
    const width = ref(200);
    const inset = ref("12px");
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { ref: test.capture("root"), width, height: 80, style: { display: "flex" } },
        createElement("div", { ref: test.capture("section"), cssVars: { "--inset": inset },
            style: { width: { math: "max", a: 1, b: { math: "-", a: { math: "%", a: 100 }, b: 12 } },
                styleTokens: [{ token: "--inset", kind: "signedLength", path: ["width", "b", "b"], fallback: 12, source: "12px" }],
            } }),
        createElement("div", { ref: test.capture("rule"), height: 2,
            style: { position: "absolute", width: { math: "-", a: { math: "%", a: 100 }, b: 12 }, left: 6, top: 0 } }),
        createElement("div", { ref: test.capture("badge"), width: 12, height: 14,
            style: { position: "absolute", left: "25%", top: "10%" } }))));
    test.drain();
    const root = test.get("root");
    rect(test.get("section"), root, 0, 0, 188, 80, "Panel uses the prepared expression");
    rect(test.get("badge"), root, 50, 8, 12, 14, "Relative insets use the parent dimensions");
    inset.value = "20px";
    width.value = 300;
    test.drain();
    rect(test.get("section"), root, 0, 0, 280, 80, "Live operand and container width update together");
    rect(test.get("badge"), root, 75, 8, 12, 14, "Only horizontal inset changes");
    rect(test.get("rule"), root, 6, 0, 288, 2, "Width and position resolve from the same parent");
    const reads = root.sizeReads;
    root.fire("OnShow");
    check(root.sizeReads === reads + 1, "Sibling sizes and insets share one native measurement");
    value(mounted.dispose());
    const released = root.sizeReads;
    root.fire("OnShow");
    check(root.sizeReads === released, "Last subscriber releases the parent measurement");
}

function transientInsetGeometry() {
    const test = fixture();
    const parent = test.parent as unknown as Region;
    const left = ref<`${number}%`>("5%");
    parent.unmeasured = true;
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { ref: test.capture("badge"), width: 12, height: 14,
            style: { position: "absolute", left, top: { math: "-", a: { math: "%", a: 10 }, b: 2 } } })));
    test.drain();
    const badge = test.get("badge");
    check(badge.points.get("TOPLEFT") === undefined, "Unmeasured percentages wait without guessing an anchor");
    parent.unmeasured = false;
    parent.fire("OnShow");
    test.drain();
    rect(badge, parent, 10, 10, 12, 14, "The first readable measurement places the child");
    parent.unmeasured = true;
    parent.fire("OnSizeChanged");
    left.value = "25%";
    test.drain();
    check(badge.points.get("TOPLEFT")?.x === 10, "A temporary measurement gap keeps the previous points");
    parent.unmeasured = false;
    parent.fire("OnSizeChanged");
    test.drain();
    rect(badge, parent, 50, 10, 12, 14, "A restored parent uses the latest binding");
    test.idle();
    value(mounted.dispose());
    const reads = parent.sizeReads;
    parent.fire("OnShow");
    check(parent.sizeReads === reads, "The recovered observer is released");
    parent.unmeasured = true;
    const invalid = mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 10, height: 10,
            style: { position: "absolute", left: "5%", top: { math: "/", a: 12, b: 0 } } }));
    check(!invalid.ok && invalid.reason === "Invalid CSS absolute inset", "Malformed insets still fail without geometry");
}

function responsiveFields() {
    const test = fixture();
    const width = ref(192);
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { ref: test.capture("root"), width, height: 80, style: {
            display: "flex", flexDirection: "column", containerType: "inline-size", containerName: "editor",
        } },
        createElement("div", { ref: test.capture("fields"), style: {
            display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fit, minmax(60px, 1fr))",
            gridAutoRows: "12px", containerType: "inline-size", containerName: "inner",
            mediaStyles: [{ when: { container: "editor", maxPixels: 124 }, style: { gap: 4 } }],
        } },
        createElement("div", { ref: test.capture("a") }),
        createElement("div", { ref: test.capture("b"), style: { mediaStyles: [
            { when: { container: "editor", maxPixels: 124 }, style: { height: 10 } },
            { when: { container: "missing", minPixels: 1 }, style: { height: 8 } },
        ] } })))));
    test.drain();
    const fields = test.get("fields");
    const b = test.get("b");
    rect(b, fields, 99, 0, 93, 12, "Auto-fit collapses the unused third track");
    width.value = 124;
    test.drain();
    rect(b, fields, 64, 0, 60, 10, "Named query reaches past inner and changes gap at the threshold");
    width.value = 120;
    test.drain();
    rect(b, fields, 0, 16, 120, 10, "Fields wrap below the minimum width");
    width.value = 192;
    test.drain();
    rect(b, fields, 99, 0, 93, 12, "Growing removes both overrides");
    const root = test.get("root");
    value(mounted.dispose());
    const reads = root.sizeReads;
    root.fire("OnShow");
    check(root.sizeReads === reads, "Container releases its size hook");
}

function hudFlow() {
    const test = fixture();
    const width = ref(100);
    const order = ref(1);
    const direction = ref<"row-reverse" | "column-reverse">("row-reverse");
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { ref: test.capture("root"), width, height: 48, style: {
            display: "grid", gridTemplateColumns: "1fr 30px", gridTemplateRows: "24px 24px",
            gridTemplateAreas: { columns: 2, rows: 2, slots: {
                rail: { column: 0, row: 0, span: 1, rowSpan: 2 },
                icon: { column: 1, row: 0, span: 1, rowSpan: 1 },
            } },
        } },
        createElement("div", { ref: test.capture("icon"), style: { gridArea: "icon", width: "60%", aspectRatio: 1 } }),
        createElement("div", { ref: test.capture("rail"), style: {
            display: "flex", flexDirection: direction, gridArea: "rail", gap: 2,
        } },
        createElement("div", { ref: test.capture("a"), style: { height: 10, aspectRatio: 2, order } }),
        createElement("div", { ref: test.capture("b"), width: 15, height: 12 })))));
    test.drain();
    const root = test.get("root");
    const rail = test.get("rail");
    rect(rail, root, 0, 0, 70, 48, "Grid rail spans both rows");
    rect(test.get("icon"), root, 70, 0, 18, 18, "Square sized from grid cell width");
    rect(test.get("b"), rail, 55, 0, 15, 12, "Reverse rail starts at the right");
    rect(test.get("a"), rail, 33, 0, 20, 10, "Order and aspect ratio from height");
    order.value = -1;
    direction.value = "column-reverse";
    width.value = 140;
    test.drain();
    rect(test.get("a"), rail, 0, 38, 20, 10, "Live order change keeps native identity");
    rect(test.get("b"), rail, 0, 24, 15, 12, "Column reverse runs upwards");
    rect(test.get("icon"), root, 110, 0, 18, 18, "Area follows resize");
    value(mounted.dispose());
}

function trackerGrid() {
    const test = fixture();
    const columns = ref("repeat(3, minmax(0, 1fr))");
    const width = ref(64);
    const cell = (name: string) => createElement("div", {
        ref: test.capture(name), style: { width: "100%", height: "100%" },
    });
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", {
            ref: test.capture("root"), width, height: 42, cssVars: { "--columns": columns, "--row": "20px" },
            style: {
                display: "grid", gap: 2, gridTemplateColumns: "1fr", gridAutoRows: "1px",
                gridTemplateColumnsPlan: { source: "1fr", tracks: [{ kind: "fraction", factor: 1 }] },
                gridAutoRowsPlan: { source: "1px", tracks: [{ kind: "fixed", size: 1 }] },
                styleTokens: [
                    { path: ["gridTemplateColumns"], token: "--columns", kind: "gridTracks", fallback: "1fr", source: "1fr" },
                    { path: ["gridAutoRows"], token: "--row", kind: "gridTracks", fallback: "1px", source: "1px" },
                ],
            },
        }, cell("a"), cell("b"), cell("c"), cell("d"))));
    test.drain();
    const root = test.get("root");
    rect(test.get("c"), root, 44, 0, 20, 20, "Third icon fills the final column");
    rect(test.get("d"), root, 0, 22, 20, 20, "Incomplete final row retains icon size");
    columns.value = "repeat(2, minmax(0, 1fr))";
    width.value = 42;
    test.drain();
    rect(test.get("c"), root, 0, 22, 20, 20, "Live columns move the third icon");
    rect(test.get("d"), root, 22, 22, 20, 20, "Fourth icon follows the new template");
    value(mounted.dispose());
}

function gridLines() {
    const test = fixture();
    const columns = ref("30px 60px");
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { ref: test.capture("root"), width: 100, height: 80, style: {
            display: "grid", columnGap: 4, rowGap: 2, alignContent: "center",
            gridTemplateColumns: columns, gridAutoRows: "20px 10px",
            gridTemplateColumnsPlan: { source: "30px 60px", tracks: [{ kind: "fixed", size: 30 }, { kind: "fixed", size: 60 }] },
        } },
        createElement("div", { ref: test.capture("a") }),
        createElement("div", { ref: test.capture("b"), style: { gridRow: "1 / 3", gridColumn: "1" } }),
        createElement("div", { ref: test.capture("c"), width: 10, height: 6, style: { justifySelf: "end", alignSelf: "center" } }))));
    test.drain();
    const root = test.get("root");
    rect(test.get("a"), root, 34, 24, 60, 20, "Explicit later item reserves both rows");
    rect(test.get("b"), root, 0, 24, 30, 32, "Row span includes the gutter");
    rect(test.get("c"), root, 84, 48, 10, 6, "Independent alignment inside the grid area");
    columns.value = "20px 1fr";
    test.drain();
    rect(test.get("a"), root, 24, 24, 76, 20, "A live template supersedes the static plan");
    columns.value = "30px 60px";
    test.drain();
    rect(test.get("a"), root, 34, 24, 60, 20, "Restoring the original template reuses its plan");
    value(mounted.dispose());
}

function clippingAndManualContent() {
    const test = fixture();
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 80, height: 32, style: { overflow: "hidden", border, padding: [2, 3, 4, 5] }, ref: test.capture("root") },
        createElement("div", { width: 20, height: 12, anchor: { point: "TOPLEFT", x: 1, y: -2 }, ref: test.capture("child") })),
    ));
    test.drain();
    const root = test.get("root");
    const child = test.get("child");
    const content = defined(child.parent, "Expected a native content frame in the bordered manual box");
    check(root.clips && !content.clips && content.parent === root && root.bounds().width === 80 && root.bounds().height === 32,
        "Native clipping belongs to the outer box and preserves the manual frame's size");
    rect(content, root, 9, 3, 66, 22, "Manual content insets both native corners by CSS padding and border widths");
    rect(child, root, 10, 5, 20, 12, "A child manual anchor is relative to the inset content frame");
    test.idle();
    value(mounted.dispose());
}

function scrolling() {
    const test = fixture();
    const overflow = ref("scroll");
    const second = ref(35);
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 70, height: 28, ref: test.capture("root"), cssVars: { "--overflow": overflow },
            style: { display: "flex", flexDirection: "column", overflow: "scroll", border, padding: 1, gap: 2,
                styleTokens: [{ path: ["overflow"], token: "--overflow", kind: "enum", fallback: "scroll", source: "scroll", values: ["scroll", "hidden"] }] } },
        createElement("div", { height: 20, ref: test.capture("first") }),
        createElement("div", { height: second, ref: test.capture("second") })),
    { layoutLabel: "addon window" }));
    test.drain();
    check(test.labels.includes("Native layout addon window scroll content") && !test.labels.includes("Native layout"),
        "Scroll content layout reports its owner separately from the outer window");
    const root = test.get("root");
    const a = test.get("first");
    const b = test.get("second");
    const content = defined(a.parent, "Expected a native scroll child");
    const scroll = defined(content.parent, "Expected a native scroll viewport");
    check(scroll.kind === "ScrollFrame" && scroll.scrollChild === content && scroll.wheel && !root.clips && b.parent === content,
        "CSS scrolling has a native viewport and a separate content flow root");
    rect(scroll, root, 5, 2, 62, 22, "The scrolling viewport uses the visible inset outer box");
    check(content.bounds().height === 57 && scroll.GetVerticalScrollRange() === 35,
        "The scroll child grows to content height while the viewport stays fixed");
    check(b.points.get("TOPLEFT")?.target === content && b.points.get("TOPLEFT")?.y === -22,
        "The second child is laid out in scroll-content coordinates");
    scroll.fire("OnMouseWheel", -1);
    check(scroll.GetVerticalScroll() === 30, "Native wheel advances the CSS scroll viewport");
    scroll.fire("OnMouseWheel", -1);
    check(scroll.GetVerticalScroll() === 35, "Native wheel clamps to current scroll range");
    scroll.scale = 0.8;
    scroll.fire("OnMouseWheel", -2);
    check(scroll.GetVerticalScroll() === 35, "A scaled viewport reporting local pixels keeps its native range");
    scroll.scaledRange = true;
    scroll.fire("OnMouseWheel", 1);
    check(scroll.GetVerticalScroll() === 5, "The return trip starts at the last logical row");
    scroll.fire("OnMouseWheel", -2);
    check(scroll.GetVerticalScroll() === 35, "The wheel can reach the last row in a scaled-down window");
    scroll.scale = 1.25;
    scroll.fire("OnMouseWheel", -2);
    check(scroll.GetVerticalScroll() === 35, "Scaling up never creates a blank tail");
    scroll.scale = 1;
    scroll.scaledRange = false;
    second.value = 45;
    test.drain();
    check(scroll.scrollChild === content && scroll.GetVerticalScrollRange() === 45 && root.bounds().height === 28,
        "Child resize updates scroll range without replacing the viewport or resizing the outer frame");
    overflow.value = "hidden";
    test.drain(1);
    check(String(test.errors[0]).includes("overflow is fixed") && scroll.scrollChild === content && root.clips === false,
        "An overflow topology change reports a failure and keeps the mounted viewport");
    test.idle(1);
    value(mounted.dispose());
}

function reactiveDisplay() {
    const test = fixture();
    const display = ref("flex");
    let node: KumiNode | undefined;
    let refs = 0;
    let clicks = 0;
    const mounted = value(mountNative(test.parent, test.runtime, () =>
        createElement("div", { width: 70, height: 28, style: { display: "flex", gap: 4 }, ref: test.capture("root") },
        createElement("div", { width: 20, height: 10, ref: test.capture("switch"),
            nodeRef: next => { node = next; if (next !== undefined) refs++; }, onClick: () => { clicks++; },
            cssVars: { "--display": display }, style: { display: "flex",
                styleTokens: [{ path: ["display"], token: "--display", kind: "enum", fallback: "flex", source: "flex", values: ["flex", "none"] }] } }),
        createElement("div", { width: 15, height: 6, ref: test.capture("sibling") })),
    ));
    test.drain();
    const root = test.get("root");
    const handle = test.get("switch");
    const logical = defined(node, "Expected logical ref for a CSS display token");
    const peer = test.get("sibling");
    const allocated = test.metrics.created;
    handle.press();
    rect(peer, root, 24, 0, 15, 6, "A visible token box contributes layout and gap");
    check(clicks === 1 && logical.isShown() === true, "Visible box receives native input");
    display.value = "none";
    test.drain();
    handle.press();
    rect(peer, root, 0, 0, 15, 6, "Display none removes the box and its gap from flow");
    check(clicks === 1 && !handle.IsShown() && logical.isShown() === false && node === logical && refs === 1,
        "The hidden display token preserves the logical/native target while removing it from input");
    display.value = "flex";
    test.drain();
    handle.press();
    rect(peer, root, 24, 0, 15, 6, "Restoring display returns the same box to flow");
    check(clicks === 2 && test.get("switch") === handle && test.metrics.created === allocated && refs === 1,
        "Restoring display reuses the original frame, node and input scripts");
    test.idle();
    value(mounted.dispose());
}

function keyedAbsoluteAndOverflow() {
    const test = fixture();
    const overlay = createElement("div", {
        key: "staticOverlay", width: 16, height: 5, style: { position: "absolute", right: 3, top: 4 },
        ref: test.capture("overlay"),
    });
    const rows = ref<readonly typeof overlay[]>([overlay]);
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {
        width: 70, height: 30, style: { display: "flex", gap: 4 }, ref: test.capture("root"),
    }, jsxList(() => rows.value), createElement("div", {
        width: 10, height: 5, ref: test.capture("peer"),
    }))));
    test.drain();
    const root = test.get("root");
    const original = test.get("overlay");
    rect(original, root, 51, 4, 16, 5, "An absolute keyed row anchors to the containing box");
    rect(test.get("peer"), root, 0, 0, 10, 5, "An absolute keyed row contributes neither a track nor a gap");
    rows.value = [{ ...overlay, props: { ...overlay.props, style: { ...overlay.props.style, overflow: "hidden" } } }];
    test.drain(1);
    check(String(test.errors[0]).includes("overflow is fixed") && test.get("overlay") === original,
        "A retained key keeps its old native branch when overflow changes");
    value(mounted.dispose());
}

function radiusWithoutCssPaint() {
    const test = fixture();
    const allocated = test.metrics.created;
    const mounted = value(mountNative(test.parent, test.runtime,
        () => createElement("div", { width: 24, height: 12, style: { borderRadius: 4 } })));
    check(test.metrics.created === allocated + 1, "A radius by itself needs neither a CSS surface nor a registered mask");
    value(mounted.dispose());
}

function fittedImages() {
    const test = fixture();
    const width = ref(100);
    const src = { path: "Art", width: 200, height: 100, uMax: 0.75, vMax: 0.5 };
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {
        width, height: 100, ref: test.capture("root"), style: { display: "grid", gridTemplateColumns: "1fr", gridTemplateRows: "1fr" },
    }, createElement("image", {
        src, style: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, objectFit: "cover",
            objectPosition: [1, 0.53], mirror: "x", blendMode: "ADD", grayscale: true }, ref: test.capture("cover"),
    }), createElement("image", {
        src, style: { objectFit: "contain", objectPosition: [0.5, 1], minWidth: 0 }, ref: test.capture("fit"),
    }))));
    test.drain();
    const root = test.get("root");
    const cover = test.get("cover");
    check(cover.coords?.join(",") === "0.75,0.375,0,0.5" && cover.mode === "ADD" && cover.gray === true,
        "Mirrored crop keeps right-aligned visible pixels inside the padded asset");
    rect(test.get("fit"), root, 0, 50, 100, 50, "Contain aligns to the bottom of the grid cell");
    const allocated = test.metrics.created;
    width.value = 200;
    test.drain();
    check(cover.coords?.join(",") === "0.75,0,0,0.5" && test.metrics.created === allocated, "Cover follows resized parent without extra regions");
    rect(test.get("fit"), root, 0, 0, 200, 100, "Contain uses all available height after resize");
    value(mounted.dispose());
}

function absoluteImagesWithOneStretchedAxis() {
    const test = fixture();
    const width = ref(200);
    const height = ref(120);
    const src = { path: "Image" };
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {
        width, height, ref: test.capture("root"),
    }, createElement("image", {
        src, style: { position: "absolute", right: 4, top: 6, bottom: 8, width: 3, height: "auto" },
        ref: test.capture("vertical"),
    }), createElement("image", {
        src, style: { position: "absolute", left: 5, right: 7, bottom: 4, width: "auto", height: 2 },
        ref: test.capture("horizontal"),
    }), createElement("image", {
        src, style: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }, ref: test.capture("fill"),
    }), createElement("image", {
        src: { path: "Icon", width: 6, height: 12 }, width: 3,
        style: { position: "absolute", left: 9, top: 5, height: "auto" }, ref: test.capture("intrinsic"),
    }), createElement("image", {
        src: { path: "Icon", width: 6, height: 12 }, ref: test.capture("square"),
        style: { position: "absolute", left: 4, top: 7, width: "10%", height: "auto", aspectRatio: 1 },
    }))));
    test.drain();
    const root = test.get("root");
    const vertical = test.get("vertical");
    const horizontal = test.get("horizontal");
    rect(vertical, root, 193, 6, 3, 106, "Vertical image uses both insets and a fixed width");
    rect(horizontal, root, 5, 114, 188, 2, "Horizontal image uses both insets and a fixed height");
    rect(test.get("fill"), root, 0, 0, 200, 120, "An absolute image can still fill both axes");
    rect(test.get("intrinsic"), root, 9, 5, 3, 6, "An intrinsic aspect ratio still determines auto height");
    rect(test.get("square"), root, 4, 7, 20, 20, "Explicit ratio overrides the image's natural ratio");
    const allocated = test.metrics.created;
    width.value = 240;
    height.value = 160;
    test.drain();
    rect(vertical, root, 233, 6, 3, 146, "Vertical image follows the resized parent");
    rect(test.get("square"), root, 4, 7, 24, 24, "Aspect ratio follows the resized parent");
    rect(horizontal, root, 5, 154, 228, 2, "Horizontal image follows the resized parent");
    check(test.metrics.created === allocated, "Resizing an inset image keeps its native region");
    test.idle();
    value(mounted.dispose());
    check(!vertical.IsVisible() && !horizontal.IsVisible(), "Disposing the parent hides its stretched images");
}

function nativeSizePairs() {
    const test = fixture();
    const square = ref(18);
    const independentWidth = ref(11);
    const independentHeight = ref(15);
    const equal = { __eq: () => true };
    const customWidth = setmetatable({ value: 14 }, equal);
    const customHeight = setmetatable({ value: 22 }, equal);
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", { ref: test.capture("root") },
        createElement("div", { anchor: { point: "TOPLEFT" }, width: square, height: square, ref: test.capture("square") }),
        createElement("div", { anchor: { point: "TOPLEFT" }, width: 23, height: 9, ref: test.capture("fixed") }),
        createElement("div", { anchor: { point: "TOPLEFT" }, width: independentWidth, height: independentHeight, ref: test.capture("independent") }),
        createElement("div", { anchor: { point: "TOPLEFT" }, width: customWidth, height: customHeight, ref: test.capture("custom") }),
    )));
    test.drain();
    const frame = test.get("square");
    const root = test.get("root");
    rect(frame, root, 0, 0, 18, 18, "The same dimension binding sizes both axes at mount");
    rect(test.get("fixed"), root, 0, 0, 23, 9, "Two authored static dimensions preserve a non-square size");
    rect(test.get("custom"), root, 0, 0, 14, 22, "Lua equality metamethods cannot merge distinct dimension bindings");
    const observed: string[] = [];
    frame.HookScript("OnSizeChanged", (_, width, height) => { observed.push([width, height].join(",")); });
    square.value = 25;
    independentHeight.value = 20;
    test.drain();
    check(observed.join(";") === "25,25", "A shared binding publishes both axes in one native size change");
    rect(test.get("independent"), root, 0, 0, 11, 20, "Independent dimension bindings keep the unchanged axis");
    test.idle();
    value(mounted.dispose());
}

function directKeyedButtons() {
    const test = fixture();
    const keys = ref(["a", "b"]);
    const firstRef = test.capture("a");
    const secondRef = test.capture("b");
    const allocated = test.metrics.created;
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {
        width: 60, height: 20, style: { display: "flex", gap: 3 }, ref: test.capture("root"),
    }, jsxList(() => keys.value.map(key => createElement("button", {
        key, value: "", unstyled: true, directKeyedLayout: true, width: 10, height: 8, ref: key === "a" ? firstRef : secondRef,
    }))))));
    test.drain();
    const root = test.get("root");
    const first = test.get("a");
    const second = test.get("b");
    check(test.metrics.created === allocated + 3 && first.parent === root && second.parent === root,
        "Two direct keyed buttons allocate only their two frames and the root");
    rect(first, root, 0, 0, 10, 8, "The first button is an immediate flex item");
    rect(second, root, 13, 0, 10, 8, "The flex gap is applied once between direct buttons");
    keys.value = ["b", "a"];
    test.drain();
    check(test.get("a") === first && test.get("b") === second && test.metrics.created === allocated + 3,
        "Reordering retains both buttons and refs");
    rect(first, root, 13, 0, 10, 8, "The kept button moves to its new position");
    keys.value = ["a"];
    test.drain();
    check(!second.IsShown() && test.get("a") === first, "A removed direct row hides and the retained sibling keeps its native frame");
    value(mounted.dispose());
    check(!first.IsShown(), "A disposed direct row hides its native frame");
}

flexAndBorderBox();
viewLabel();
gridAndPosition();
responsiveFields();
gridLines();
trackerGrid();
hudFlow();
responsiveLengths();
transientInsetGeometry();
nativeSizePairs();
directKeyedButtons();
clippingAndManualContent();
scrolling();
reactiveDisplay();
keyedAbsoluteAndOverflow();
radiusWithoutCssPaint();
absoluteImagesWithOneStretchedAxis();
fittedImages();

print("CSS native layout: " + String(checks) + " checks passed");
