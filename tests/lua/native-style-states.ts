import { createElement, Portal, ref, Transition, type FocusTarget, type NativeStyle, type Result } from "../../src";
import type { FrameStep } from "../../src/frame-scheduler";
import { createRuntime } from "../../src/runtime";
import type { Button, Frame, FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare const $multi: (<Values extends unknown[]>(this: void, ...values: Values) => LuaMultiReturn<Values>) & {
    readonly __tstlExtension: "MultiFunction";
};

type Channels = readonly [number, number, number, number];
type Script = (this: void, frame: Region, ...args: unknown[]) => void;
type Writes = { layout: number; paint: number };

function check(condition: unknown, message: string): asserts condition {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

class Region {
    readonly children: Region[] = [];
    readonly scripts = new Map<string, Script>();
    readonly hooks = new Map<string, Script[]>();
    scriptWrites = 0;
    protected = false;
    shown = true;
    enabled = true;
    mouseOver = false;
    click = false;
    motion = false;
    propagate = false;
    checked = false;
    focused = false;
    alpha = 1;
    color: Channels = [1, 1, 1, 1];
    label?: Region;
    anchor?: Region;
    mask?: Region;
    texture?: string;
    atlas?: string;
    entered = "";
    textHeight = 12;

    constructor(readonly kind: string, private readonly writes: Writes, readonly parent?: Region, readonly level?: number) {
        parent?.children.push(this);
    }

    IsForbidden() { return false; }
    IsProtected(): LuaMultiReturn<[boolean, boolean]> { return $multi(this.protected, this.protected); }
    private readonly events = new Set<string>();

    GetObjectType() { return this.kind; }
    GetEffectiveScale() { return 1; }
    IsEventRegistered(event: string) { return this.events.has(event); }
    RegisterEvent(event: string) { this.events.add(event); return true; }
    UnregisterEvent(event: string) { return this.events.delete(event); }
    IsShown() { return this.shown; }
    IsVisible(): boolean { return this.shown && this.parent?.IsVisible() !== false; }
    IsMouseOver() { return this.mouseOver; }
    SetPoint() { this.layoutWrite(); }
    ClearAllPoints() { this.layoutWrite(); }
    SetWidth() { this.layoutWrite(); }
    SetHeight() { this.layoutWrite(); }
    SetSize() { this.layoutWrite(); }
    SetAllPoints(anchor: Region) { this.layoutWrite(); this.anchor = anchor; }
    SetShown(shown: boolean) {
        if (shown === this.shown) return;
        this.shown = shown;
        this.fire(shown ? "OnShow" : "OnHide");
    }
    Show() { this.SetShown(true); }
    Hide() { this.SetShown(false); }
    SetAlpha(alpha: number) { this.writes.paint++; this.alpha = alpha; }
    SetColorTexture(r: number, g: number, b: number, a: number) { this.writes.paint++; this.color = [r, g, b, a]; }
    SetTextColor(r: number, g: number, b: number, a: number) { this.SetColorTexture(r, g, b, a); }
    SetVertexColor(r: number, g: number, b: number, a: number) { this.SetColorTexture(r, g, b, a); }
    SetStatusBarColor(r: number, g: number, b: number, a: number) { this.SetColorTexture(r, g, b, a); }
    GetTextColor(): LuaMultiReturn<[number, number, number, number]> {
        return $multi(this.color[0], this.color[1], this.color[2], this.color[3]);
    }
    GetVertexColor(): LuaMultiReturn<[number, number, number, number]> { return this.GetTextColor(); }
    GetStatusBarColor(): LuaMultiReturn<[number, number, number, number]> { return this.GetTextColor(); }
    SetTexture(path?: string) { this.writes.paint++; this.texture = path; this.atlas = undefined; return true; }
    SetAtlas(atlas: string) { this.writes.paint++; this.atlas = atlas; this.texture = undefined; }
    SetTexCoord() {}
    SetStatusBarTexture() {}
    SetMinMaxValues() {}
    SetValue() {}
    SetText(text: string) { this.entered = text; }
    GetText() { return this.entered; }
    SetTextHeight(size: number) { this.textHeight = size; }
    SetWordWrap() {}
    SetNonSpaceWrap() {}
    SetMaxLines() {}
    GetUnboundedStringWidthForText(value: string) { return value.length; }
    GetFontString() { return this.label; }
    GetChecked() { return this.checked; }
    SetChecked(checked: boolean) { this.checked = checked; }
    IsEnabled() { return this.enabled; }
    SetEnabled(enabled: boolean) { this.secureWrite(); this.enabled = enabled; }
    SetAutoFocus() {}
    HasFocus() { return this.focused; }
    SetFocus() { if (this.enabled) { this.focused = true; this.fire("OnEditFocusGained"); } }
    ClearFocus() { if (this.focused) { this.focused = false; this.fire("OnEditFocusLost"); } }
    IsMouseClickEnabled() { return this.click; }
    SetMouseClickEnabled(click: boolean) { this.secureWrite(); this.click = click; }
    IsMouseMotionEnabled() { return this.motion; }
    SetMouseMotionEnabled(motion: boolean) { this.secureWrite(); this.motion = motion; }
    CanPropagateMouseClicks() { return this.propagate; }
    SetPropagateMouseClicks(propagate: boolean) { this.secureWrite(); this.propagate = propagate; }

    CreateTexture(_name?: string, _layer?: string, _template?: string, level?: number) {
        this.layoutWrite();
        return new Region("Texture", this.writes, this, level);
    }
    CreateMaskTexture() {
        this.layoutWrite();
        return new Region("MaskTexture", this.writes, this);
    }
    AddMaskTexture(mask: Region) { this.layoutWrite(); this.mask = mask; }
    RemoveMaskTexture(mask: Region) {
        check(this.mask === mask, "The released mask belongs to the texture");
        this.layoutWrite();
        this.mask = undefined;
    }
    CreateFontString() { return new Region("FontString", this.writes, this); }
    HasScript() { return this.kind !== "Texture" && this.kind !== "FontString"; }
    GetScript(name: string) { return this.scripts.get(name); }
    SetScript(name: string, script?: Script) {
        check(this.HasScript() && !this.protected, "Kumi may not install or replace a script on this native handle");
        this.scriptWrites++;
        if (script === undefined) this.scripts.delete(name);
        else this.scripts.set(name, script);
    }
    HookScript(name: string, script: Script) {
        this.secureWrite();
        check(this.HasScript(), "Only frames have native script hooks");
        const hooks = this.hooks.get(name) ?? [];
        hooks.push(script);
        this.hooks.set(name, hooks);
    }
    fire(name: string, ...args: unknown[]) {
        this.GetScript(name)?.(this, ...args);
        for (const hook of this.hooks.get(name) ?? []) hook(this, ...args);
    }

    private secureWrite() { check(!this.protected || !native.InCombatLockdown(), "The protected handle rejects input changes during combat"); }
    private layoutWrite() { this.secureWrite(); this.writes.layout++; }
}

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name?: string, owner?: Region): Region;
    GetTime(this: void): number;
    GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]>;
    InCombatLockdown(this: void): boolean;
    issecretvalue(this: void, value: unknown): boolean;
    geterrorhandler(this: void): (this: void, reason: unknown) => void;
};

function fixture() {
    const writes: Writes = { layout: 0, paint: 0 };
    const root = new Region("Frame", writes);
    const errors: unknown[] = [];
    let time = 0;
    let lockdown = false;
    let pending: FrameStep | undefined;
    native.CreateFrame = (kind, _name, owner) => {
        const frame = new Region(kind, writes, owner);
        if (kind === "Button") frame.label = frame.CreateFontString();
        return frame;
    };
    native.GetTime = () => time;
    native.GetPhysicalScreenSize = () => $multi(1024, 768);
    native.InCombatLockdown = () => lockdown;
    native.issecretvalue = () => false;
    native.geterrorhandler = () => reason => { errors.push(reason); };
    const runtime = createRuntime(() => () => {}, failure => { errors.push(failure.reason); }, protect, {
        driver: { nowMs: () => time * 1000, start(step) {
            pending = step;
            return () => { if (pending === step) pending = undefined; };
        } },
    });
    function tick(seconds: number) {
        time += seconds;
        const step = pending;
        if (step !== undefined && step() === undefined && pending === step) pending = undefined;
        check(errors.length === 0, "Native state work failed: " + errors.map(reason => String(reason)).join(","));
    }
    function drain() {
        for (let frame = 0; frame < 24 && pending !== undefined; frame++) tick(0.05);
        check(pending === undefined, "The paint budget should settle");
    }
    function repaint(change: (this: void) => void) {
        const layout = writes.layout;
        change();
        drain();
        check(writes.layout === layout, "Changing paint must not trigger any native size or anchor writes");
    }
    return { root, runtime, writes, tick, drain, repaint, pending: () => pending !== undefined,
        parent: root as unknown as FrameParent, combat: (on: boolean) => { lockdown = on; } };
}

function hover(frame: Region, on: boolean) {
    frame.mouseOver = on;
    frame.fire(on ? "OnEnter" : "OnLeave", true);
}

function background(frame: Region, level = -8) {
    const layer = frame.children.find(child => child.level === level);
    check(layer !== undefined && layer.kind === "Texture", "The native paint layer should be mounted once");
    return layer;
}

function color(region: Region, r: number, g: number, b: number, a = 1) {
    return Math.abs(region.color[0] - r) < 0.0001 && Math.abs(region.color[1] - g) < 0.0001
        && Math.abs(region.color[2] - b) < 0.0001 && Math.abs(region.color[3] - a) < 0.0001;
}

function hoverWithoutClickCapture() {
    const test = fixture();
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {
        width: 64, height: 32, opacity: 0.8,
        style: { backgroundColor: "#0000FF", stateStyles: [
            { when: ["hover"], paint: { backgroundColor: "#FF0000", opacity: 0, backgroundImage: { path: "Assets/Hover.blp" } } },
        ] },
    }, createElement("span", { value: "Label", color: "#FFFFFF", style: { stateStyles: [
        { when: ["hover"], paint: { color: "#00FF00" } },
    ] } }))));
    const frame = mounted.frame as unknown as Region;
    const fill = background(frame);
    const image = background(frame, -7);
    const text = frame.children.find(child => child.kind === "FontString");
    check(text !== undefined, "The text is mounted as a native FontString");
    const hit = frame.children.find(child => child.kind === "Frame" && child.anchor === text);
    check(hit !== undefined && frame.motion && hit.motion && !frame.click && !hit.click
        && frame.GetScript("OnMouseDown") === undefined && hit.GetScript("OnMouseDown") === undefined,
    "Style-only hover on a frame and text hit target enables motion without capturing clicks");
    check(color(fill, 0, 0, 1) && !image.shown && color(text, 1, 1, 1), "An unhovered frame and text have their base paint");
    test.repaint(() => { hover(frame, true); hover(hit, true); });
    check(color(fill, 1, 0, 0) && image.shown && image.texture === "Assets\\Hover.blp" && color(text, 0, 1, 0)
        && frame.alpha === 0, "Hover paints fill, text, texture path and explicit zero opacity");
    const writes = test.writes.paint;
    test.repaint(() => { hover(frame, true); hover(hit, true); });
    check(test.writes.paint === writes, "A repeated enter state does not repaint");
    test.repaint(() => { hover(frame, false); hover(hit, false); });
    check(color(fill, 0, 0, 1) && !image.shown && color(text, 1, 1, 1) && Number(frame.alpha) === 0.8
        && background(frame) === fill && background(frame, -7) === image, "Leave restores base paint and hides the reused optional texture");
    mounted.dispose();
}

const controlStyle: NativeStyle = {
    backgroundColor: "#000000",
    stateStyles: [
        { when: ["disabled", "hover"], paint: { backgroundColor: "#FFFF00" } },
        { when: ["disabled"], paint: { backgroundColor: "#FFFFFF" } },
        { when: ["checked"], paint: { backgroundColor: "#00FF00" } },
        { when: ["hover"], paint: { backgroundColor: "#FF0000" } },
        { when: ["checked", "hover"], paint: { backgroundColor: "#0000FF", backgroundImage: { atlas: "selected-hover" } } },
        { when: ["active"], paint: { opacity: 0.25 } },
    ],
};

function mountedControls() {
    const test = fixture();
    const selected = ref(false);
    const disabled = ref(false);
    const checked = ref(false);
    const checkDisabled = ref(false);
    let editor: FocusTarget | undefined;
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {},
        createElement("button", { value: "Select", checked: selected, disabled, style: controlStyle }),
        createElement("checkbox", { label: "Choose", checked, disabled: checkDisabled, style: controlStyle,
            onChange: value => { checked.value = value; } }),
        createElement("editbox", { value: "Draft", ref: value => { editor = value; }, style: {
            color: "#FFFFFF", stateStyles: [{ when: ["focus"], paint: { color: "#FF00FF" } }],
        } }),
    )));
    const frame = mounted.frame as unknown as Region;
    const button = frame.children.find(child => child.kind === "Button");
    const checkbox = frame.children.find(child => child.kind === "CheckButton");
    const edit = frame.children.find(child => child.kind === "EditBox");
    check(button !== undefined && checkbox !== undefined && edit !== undefined && editor !== undefined, "Rendered native controls are present");
    const focus = editor;
    const buttonFill = background(button);
    const buttonImage = background(button, -7);
    const checkboxFill = background(checkbox);
    check(color(buttonFill, 0, 0, 0) && color(checkboxFill, 0, 0, 0) && checkbox.enabled, "Controls start with their enabled base paint");

    test.repaint(() => { hover(button, true); hover(checkbox, true); });
    check(color(buttonFill, 1, 0, 0) && color(checkboxFill, 1, 0, 0), "Hover paint matches the mounted button and check button");
    test.repaint(() => {
        selected.value = true;
        checkbox.SetChecked(true);
        checkbox.fire("OnClick", "LeftButton", false);
    });
    check(checked.value && checkbox.checked && color(buttonFill, 0, 0, 1) && color(checkboxFill, 0, 0, 1)
        && buttonImage.shown && buttonImage.atlas === "selected-hover", "Checked plus hover wins on both controls and draws its atlas");
    test.repaint(() => { disabled.value = true; checkDisabled.value = true; });
    check(!button.enabled && !checkbox.enabled && color(buttonFill, 1, 1, 0) && color(checkboxFill, 1, 1, 0),
        "Disabled plus hover wins an equal condition count over checked plus hover");
    test.repaint(() => { hover(button, false); hover(checkbox, false); });
    check(color(buttonFill, 1, 1, 1) && color(checkboxFill, 1, 1, 1) && !buttonImage.shown,
        "Leaving only disabled drops the hover atlas and draws the single disabled rule");
    test.repaint(() => { disabled.value = false; checkDisabled.value = false; });
    check(button.enabled && checkbox.enabled && color(buttonFill, 0, 1, 0) && color(checkboxFill, 0, 1, 0),
        "Re-enabling retains the selected and checked paint");

    test.repaint(() => { hover(button, true); button.fire("OnMouseDown", "LeftButton"); });
    check(button.alpha === 0.25 && button.click, "A native press enters active paint");
    test.repaint(() => button.fire("OnMouseUp", "LeftButton"));
    check(Number(button.alpha) === 1, "Releasing the matched press clears active paint");
    test.repaint(() => button.fire("OnMouseDown", "LeftButton"));
    check(Number(button.alpha) === 0.25, "The next native press restores active paint");
    test.repaint(() => button.fire("OnDragStart", "LeftButton"));
    check(Number(button.alpha) === 1, "Native drag start cancels active paint");
    test.repaint(() => button.fire("OnMouseUp", "LeftButton"));
    check(Number(button.alpha) === 1, "Release after a drag does not re-enter active paint");

    check(color(edit, 1, 1, 1) && !edit.focused && !edit.motion && !edit.click, "EditBox focus paint needs no mouse tracking");
    test.repaint(() => { check(focus.focus(), "The mounted EditBox focus callback should succeed"); });
    check(edit.focused && color(edit, 1, 0, 1), "Native focus draws the focus style");
    test.repaint(() => focus.blur?.());
    check(!edit.focused && color(edit, 1, 1, 1), "Native blur restores EditBox base text color");
    mounted.dispose();
}

function manualCheckedPaint() {
    const test = fixture();
    const checked = ref(false);
    let control: Region | undefined;
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {}, createElement("button", {
        value: "Select", checked, ref: native => { control = native as unknown as Region | undefined; },
        style: { opacity: 0.85, stateStyles: [{ when: ["checked"], paint: { opacity: 1 } }] },
    })), { bindings: "manual" }));
    const flush = mounted.flushBindings;
    check(control !== undefined && control.alpha === 0.85 && flush !== undefined, "An unselected manual button uses its base opacity");
    checked.value = true;
    value(flush());
    check(Number(control.alpha) === 1, "A single manual flush paints the selected opacity");
    checked.value = false;
    value(flush());
    check(Number(control.alpha) === 0.85, "A single manual flush restores the unselected opacity");
    mounted.dispose();
}

function protectedPaint() {
    const test = fixture();
    const button = new Region("Button", test.writes, test.root);
    button.protected = true;
    button.click = true;
    button.label = button.CreateFontString();
    let actions = 0;
    const secureClick: Script = () => { actions++; };
    button.scripts.set("OnClick", secureClick);
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {}, createElement("button", {
        value: "Secure", style: { backgroundColor: "#000000", stateStyles: [
            { when: ["hover"], paint: { backgroundColor: "#00FF00", color: "#0000FF", opacity: 0.5 } },
        ] },
    })), { createButton: () => button as unknown as Button }));
    const fill = background(button);
    check(button.GetScript("OnClick") === secureClick && button.scriptWrites === 0 && button.hooks.get("OnEnter")?.length === 1
        && button.motion && button.click, "Protected paint installs a native post-hook out of combat and preserves secure clicks");
    test.combat(true);
    test.repaint(() => hover(button, true));
    check(color(fill, 0, 1, 0) && color(button.label, 0, 0, 1) && button.alpha === 0.5
        && button.GetScript("OnClick") === secureClick && button.scriptWrites === 0,
    "A protected button can repaint safely in combat without rebinding scripts or moving native regions");
    button.fire("OnClick", "LeftButton", false);
    test.repaint(() => hover(button, false));
    check(actions === 1 && button.click && color(fill, 0, 0, 0) && color(button.label, 1, 1, 1) && Number(button.alpha) === 1,
        "The secure action and the original paint still work in combat");
    test.combat(false);
    mounted.dispose();
    check(button.scriptWrites === 0 && button.GetScript("OnClick") === secureClick && button.click && !button.motion,
        "Cleanup restores the input flags without replacing the secure script");
}

function animatedPaint() {
    const test = fixture();
    let reduced = false;
    const mounted = value(mountNative(test.parent, test.runtime, () => Transition({ duration: 0.2, timing: "linear", enter: "none", exit: "none",
        children: createElement("div", { style: { backgroundColor: "#000000", stateStyles: [
            { when: ["hover"], paint: { backgroundColor: "#FF0000" } },
        ] } }) }), { reduceMotion: () => reduced }));
    const frame = mounted.frame as unknown as Region;
    const fill = background(frame);
    const initialLayout = test.writes.layout;
    hover(frame, true);
    test.tick(0);
    check(color(fill, 0, 0, 0) && test.pending(), "An animated paint change starts from its currently drawn base");
    test.tick(0.05);
    check(color(fill, 0.25, 0, 0) && test.writes.layout === initialLayout, "An existing transition interpolates color without layout");
    test.drain();
    check(color(fill, 1, 0, 0), "Animation reaches the state endpoint");

    reduced = true;
    test.repaint(() => hover(frame, false));
    check(color(fill, 0, 0, 0) && !test.pending(), "Reduced motion applies state color immediately and schedules no animation");
    reduced = false;
    hover(frame, true);
    test.tick(0);
    test.tick(0.05);
    check(color(fill, 0.25, 0, 0) && test.pending(), "A subsequent transition is in progress before teardown");
    const paints = test.writes.paint;
    mounted.dispose();
    test.tick(0.25);
    check(!test.pending() && test.writes.paint === paints && test.writes.layout === initialLayout, "Unmount cancels the scoped paint animation");
}

function mountedBorderStates() {
    const test = fixture();
    const hoverColor = ref("#00ffff");
    const topColor = ref("#ff0000");
    const rightEdge = ref("0px #ffff00");
    let reduced = false;
    const mounted = value(mountNative(test.parent, test.runtime, () => Transition({ duration: 0.2, timing: "linear", enter: "none", exit: "none",
        children: createElement("div", {
            cssVars: { "--hover-edge": hoverColor, "--top-color": topColor, "--right-edge": rightEdge },
            style: {
                borderRadius: 4,
                border: { top: { width: 1, color: "#ff0000" }, right: { width: 0, color: "#ffff00" }, left: { width: 2, color: "#0000ff" } },
                styleTokens: [
                    { path: ["border", "top", "color"], token: "--top-color", kind: "color", fallback: "#ff0000" },
                    { path: ["border", "right", "width"], token: "--right-edge", kind: "border", part: "width", fallback: 0 },
                    { path: ["border", "right", "color"], token: "--right-edge", kind: "border", part: "color", fallback: "#ffff00" },
                ],
                stateStyles: [{ when: ["hover"], paint: { borderColor: "#00ffff", styleTokens: [
                    { path: ["borderColor"], token: "--hover-edge", kind: "color", fallback: "#00ffff" },
                ] } }],
            },
        }),
    }), { reduceMotion: () => reduced, rounded: { applyMask: (mask, radius) => radius === 4 && mask.SetTexture("Fixture/Round4.tga") } }));
    const frame = mounted.frame as unknown as Region;
    const edges = () => frame.children.filter(child => child.kind === "Texture" && child.shown);
    const mask = frame.children.find(child => child.kind === "MaskTexture");
    const top = edges().filter(edge => color(edge, 1, 0, 0));
    const left = edges().filter(edge => color(edge, 0, 0, 1));
    check(mask?.anchor === frame && top.length > 1 && left.length > 1 && edges().length === top.length + left.length
        && edges().every(edge => edge.mask === mask), "The rounded edge strips start with their own colors and share one mask");

    const { layout } = test.writes;
    hover(frame, true);
    test.tick(0);
    test.tick(0.05);
    check(top.every(edge => color(edge, 0.75, 0.25, 0.25)) && left.every(edge => color(edge, 0, 0.25, 1)),
        "The same hover color interpolates from each edge's own base color");
    test.drain();
    check(edges().every(edge => color(edge, 0, 1, 1)) && test.writes.layout === layout,
        "The hover state repaints the existing masked strips without native geometry writes or allocation");

    test.repaint(() => { topColor.value = "#00ff00"; });
    check(edges().every(edge => color(edge, 0, 1, 1)), "Live base color changes preserve the active tint");
    rightEdge.value = "1px #ffff00";
    test.drain();
    check(edges().length > top.length + left.length && edges().every(edge => edge.mask === mask && color(edge, 0, 1, 1)),
        "Adding an authored edge during hover reuses the mask and honors the active tint");

    test.repaint(() => { hoverColor.value = "#ff00ff"; });
    check(edges().every(edge => color(edge, 1, 0, 1)), "A live state token updates all visible edges");
    test.repaint(() => hover(frame, false));
    const visible = edges();
    check(top[0].shown && color(top[0], 0, 1, 0) && left[0].shown && color(left[0], 0, 0, 1)
        && visible.some(edge => color(edge, 1, 1, 0))
        && visible.every(edge => color(edge, 0, 1, 0) || color(edge, 0, 0, 1) || color(edge, 1, 1, 0)),
        "Leaving restores the latest distinct colors on every visible strip");

    reduced = true;
    hover(frame, true);
    test.tick(0);
    check(!test.pending() && edges().every(edge => color(edge, 1, 0, 1)), "Reduced motion paints border color without a transition");
    reduced = false;
    hover(frame, false);
    test.tick(0);
    check(test.pending(), "Leaving can start a scoped border transition");
    mounted.dispose();
    const { paint } = test.writes;
    test.tick(0.25);
    check(!test.pending() && test.writes.paint === paint, "Unmount stops every edge's transition");

    const unbordered = value(mountNative(test.parent, test.runtime, () => createElement("div", { style: {
        borderRadius: 4, stateStyles: [{ when: ["hover"], paint: { borderColor: "#ffffff" } }],
    } })));
    const blank = unbordered.frame as unknown as Region;
    test.repaint(() => hover(blank, true));
    check(blank.children.length === 0, "A border-color state alone never creates border geometry or a mask");
    unbordered.dispose();
}

function mountedCssInheritance() {
    const test = fixture();
    let caption: Region | undefined;
    let pinned: Region | undefined;
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {
        cssVars: { "--caption": "#0055FF" },
        className: { className: "pane", color: "#FFFFFF", textTransform: "uppercase", fontSize: 17, stateStyles: [
            { when: ["hover"], paint: { color: "var(--caption, #FFFFFF)" } },
        ] },
    }, Portal({ children: createElement("span", {
        cssVars: { "--caption": "#FF5500" }, value: "some caption", width: 7,
        style: { whiteSpace: "nowrap", textOverflow: "ellipsis" },
        ref: region => { caption = region as unknown as Region | undefined; },
    }) }), createElement("span", { value: "fixed", color: "#FF0000", fontSize: 9, ref: region => {
        pinned = region as unknown as Region | undefined;
    } })), { portalRoot: test.root as unknown as Frame }));
    const frame = mounted.frame as unknown as Region;
    check(caption !== undefined && pinned !== undefined && caption.parent?.parent === test.root,
        "Portaled text mounts independently of its logical CSS parent");
    const inherited = caption;
    const explicit = pinned;
    check(inherited.textHeight === 17 && inherited.entered === "SOME…" && explicit.textHeight === 9 && explicit.entered === "FIXED",
        "The native renderer inherits typography and applies a width-constrained ellipsis");
    test.repaint(() => hover(frame, true));
    check(color(inherited, 0, 85 / 255, 1) && color(explicit, 1, 0, 0),
        "Portals inherit live color from the declared variable scope and keep local overrides");
    test.repaint(() => hover(frame, false));
    check(color(inherited, 1, 1, 1) && color(explicit, 1, 0, 0), "Leaving restores the ancestor's base color");
    const { paint, layout } = test.writes;
    for (let frame = 0; frame < 120; frame++) test.tick(0.05);
    check(!test.pending() && test.writes.layout === layout && test.writes.paint === paint, "Typography stays idle across unchanged frames");
    mounted.dispose();
}

hoverWithoutClickCapture();
mountedControls();
manualCheckedPaint();
protectedPaint();
animatedPaint();
mountedBorderStates();
mountedCssInheritance();
print("mounted styles: native states, combat-safe paint, scoped transitions and typography across portals");
