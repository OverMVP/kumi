import { derived } from "../../src/reactivity";
import { createElement, Fragment, jsxList, jsxMap, ok, Portal, ref, Transition, type FocusTarget, type KumiNode,
    type NativeHandle, type NodeQuery, type Result } from "../../src";
import type { FrameStep } from "../../src/frame-scheduler";
import { createRuntime } from "../../src/runtime";
import { installAppUi } from "../../wow/app-ui";
import { attachView } from "../../wow/attached-view";
import { createElementEventCoordinator } from "../../wow/element-event-coordinator";
import { createEventDispatcher, type EventDispatcherFrame } from "../../wow/event-dispatcher";
import type { Frame, FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

type Script = (this: void, region: NativeRegion, ...args: unknown[]) => void;

function check(condition: unknown, message: string): asserts condition {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

function query<T>(result: NodeQuery<T> | undefined): T {
    if (result === undefined) error("The mounted selector unexpectedly returned undefined");
    if (!result.ok) error(result.reason.message);
    return result.value;
}

class NativeRegion {
    private readonly scripts = new Map<string, Script>();
    private readonly hooks = new Map<string, Script[]>();
    private shown = true;
    readonly children: NativeRegion[] = [];
    anchoredTo?: NativeRegion;
    protected = false;
    forbidden = false;
    anchoringSecret: unknown = false;
    width: unknown = 80;
    height: unknown = 40;
    rectReads = 0;
    coords: number[] = [];
    blend = "";
    turned = 0;
    coordWrites = 0;
    mouseOver: unknown = false;
    event?: string;

    constructor(readonly kind: string, readonly parent?: NativeRegion) { parent?.children.push(this); }

    GetObjectType() { return this.kind; }
    IsProtected(): LuaMultiReturn<[boolean, boolean]> { return $multi(this.protected, this.protected); }
    IsForbidden() { return this.forbidden; }
    IsAnchoringSecret() { return this.anchoringSecret; }
    IsVisible(): boolean { return this.shown && this.parent?.IsVisible() !== false; }
    IsShown() { return this.shown; }
    IsMouseOver() { return this.mouseOver; }
    SetPoint() {}
    ClearAllPoints() {}
    SetAllPoints(target: NativeRegion) { this.anchoredTo = target; }
    SetWidth(width: number) { this.width = width; }
    SetHeight(height: number) { this.height = height; }
    SetAlpha() {}
    SetText() {}
    SetTexture() {}
    SetBlendMode(mode: string) { this.blend = mode; }
    SetRotation(radians: number) { this.turned = radians; }
    SetTexCoord(left: number, right: number, bottom: number, top: number) { this.coords = [left, right, bottom, top]; this.coordWrites++; }
    SetStatusBarTexture() {}
    SetMinMaxValues() {}
    SetValue() {}
    CreateFontString() { return new NativeRegion("FontString", this); }
    CreateTexture() { return new NativeRegion("Texture", this); }
    GetRect(): LuaMultiReturn<[number, number, unknown, unknown]> {
        this.rectReads++;
        check(this.anchoringSecret === false, "Known secret anchors must never reach GetRect");
        return $multi(12, 34, this.width, this.height);
    }
    HasScript() { return this.kind !== "FontString" && this.kind !== "Texture"; }
    GetScript(name: string) { return this.scripts.get(name); }
    SetScript(name: string, script?: Script) {
        check(this.HasScript(), "A region lacks native script slots");
        if (script === undefined) this.scripts.delete(name);
        else this.scripts.set(name, script);
    }
    HookScript(name: string, script: Script) {
        check(this.HasScript(), "A region lacks native hook slots");
        const installed = this.hooks.get(name) ?? [];
        installed.push(script);
        this.hooks.set(name, installed);
    }
    fire(name: string, ...args: unknown[]) {
        this.GetScript(name)?.(this, ...args);
        for (const hook of this.hooks.get(name) ?? []) hook(this, ...args);
    }
    RegisterEvent(event: string) { this.event = event; return true; }
    UnregisterEvent(event: string) {
        check(this.event === event, "Native fixture must unregister its active event");
        this.event = undefined;
        return true;
    }
    IsEventRegistered(event: string) { return this.event === event; }
    Show() { this.SetShown(true); }
    Hide() { this.SetShown(false); }
    SetShown(shown: boolean) {
        const wasVisible = this.IsVisible();
        this.shown = shown;
        if (this.IsVisible() !== wasVisible) this.notifyVisibility(shown);
    }
    private notifyVisibility(shown: boolean) {
        this.fire(shown ? "OnShow" : "OnHide");
        for (const child of this.children) if (child.shown) child.notifyVisibility(shown);
    }
}

class NativeEdit extends NativeRegion {
    private text = "";
    enabled = true;
    private focused = false;
    focusWrites = 0;
    acceptsFocus = true;

    constructor(parent?: NativeRegion) { super("EditBox", parent); }
    SetText(text?: string) { this.text = text ?? ""; }
    GetText() { return this.text; }
    SetAutoFocus() {}
    IsEnabled() { return this.enabled; }
    SetEnabled(enabled: boolean) { this.enabled = enabled; }
    HasFocus() { return this.focused; }
    SetFocus() { this.focusWrites++; this.focused = this.enabled && this.acceptsFocus; }
    ClearFocus() { this.focused = false; }
}

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name?: string, parent?: NativeRegion): NativeRegion;
    InCombatLockdown(this: void): unknown;
    issecretvalue(this: void, raw: unknown): boolean;
    geterrorhandler(this: void): (this: void, reason: unknown) => void;
};

function fixture() {
    const parent = new NativeRegion("Frame");
    const portalRoot = new NativeRegion("Frame");
    const failures: unknown[] = [];
    const opaque = {};
    let lockdown: unknown = false;
    native.CreateFrame = (kind, _name, owner) => kind === "EditBox" ? new NativeEdit(owner) : new NativeRegion(kind, owner);
    native.InCombatLockdown = () => lockdown;
    native.issecretvalue = raw => raw === opaque;
    native.geterrorhandler = () => reason => { failures.push(reason); };
    let pending: FrameStep | undefined;
    const runtime = createRuntime(() => () => {}, failure => { failures.push(failure.reason); }, protect, {
        driver: { start(step) {
            pending = step;
            return () => { if (pending === step) pending = undefined; };
        } },
    });
    function drain() {
        for (let tick = 0; tick < 12 && pending !== undefined; tick++) {
            const step = pending;
            if (step() === undefined && pending === step) pending = undefined;
        }
        check(pending === undefined && failures.length === 0, "Fixture jobs should drain without unexpected errors");
    }
    return {
        parent: parent as unknown as FrameParent,
        portal: portalRoot as unknown as Frame,
        portalRoot, opaque, failures, runtime, drain,
        combat: (state: unknown) => { lockdown = state; },
    };
}

function nodeNamed(root: KumiNode, selector: string): KumiNode {
    const found = query(root.querySelector(selector));
    check(found !== undefined, "Expected mounted node " + selector);
    return found;
}

function region(node: KumiNode): NativeRegion {
    const handle = node.native;
    check(handle !== undefined, "Expected mounted native handle");
    return handle as unknown as NativeRegion;
}

function released(node: KumiNode, source: string) {
    check(node.kind === undefined && node.parent === undefined && node.native === undefined && node.children === undefined
        && node.firstChild === undefined && node.lastChild === undefined && node.previousSibling === undefined && node.nextSibling === undefined
        && node.id === undefined && node.part === undefined && node.className === undefined && node.data === undefined
        && node.rect() === undefined && node.isShown() === undefined && node.focus() === undefined && node.contains(node) === undefined
        && node.closest("frame") === undefined && node.querySelector("frame") === undefined && node.querySelectorAll("frame") === undefined,
    source + " is released and exposes no mounted state");
}

function logicalTree() {
    const test = fixture();
    const first = { key: "first", label: "First" };
    const second = { key: "second", label: "Second" };
    const rows = ref<readonly (typeof first)[]>([first, second]);
    const showExtra = ref(false);
    const rowRefs = new Map<string, KumiNode<"frame">>();
    const refLog: string[] = [];
    let retiredInSnapshot: boolean | undefined;
    let node: KumiNode<"frame"> | undefined;
    let title: KumiNode<"text"> | undefined;
    let titleNative: NativeHandle<"text"> | undefined;
    let extra: KumiNode<"text"> | undefined;
    const mounted = value(mountNative(test.parent, test.runtime, () => Fragment({ children: createElement("div", {
        id: "root", part: "window", className: "desktop settings", data: { area: "controls", tone: "light" }, "data-tone": "dark",
        width: 120, height: 65, nodeRef: next => { node = next; },
    },
    Fragment({ children: Transition({ duration: 0, children: createElement("span", {
        value: "Title", id: "title", ref: next => { titleNative = next; }, nodeRef: next => { title = next; },
    }) }) }),
    jsxMap(() => rows.value, row => row.key, (row, _, key) => createElement("div", {
        key, id: row.key, className: "row", nodeRef: next => {
            refLog.push(row.key + (next === undefined ? ":release" : ":mount"));
            if (next === undefined) {
                retiredInSnapshot = node?.children?.some(child => child === rowRefs.get(row.key));
                rowRefs.delete(row.key);
            } else rowRefs.set(row.key, next);
        },
    }, createElement("span", { value: row.label, part: "caption" }))),
    jsxList(() => showExtra.value ? [createElement("span", { key: "extra", id: "extra", value: "Conditional",
        nodeRef: next => { extra = next; } })] : []),
    createElement("image", { id: "picture", src: { path: "Fixture.png", width: 16, height: 8 } }),
    createElement("statusbar", { id: "bar", min: 0, max: 10, value: 1 }),
    ) })));
    check(node !== undefined && title !== undefined && titleNative !== undefined, "The view delivers both logical and native refs");
    const root = node;
    const heading = title;
    const a = rowRefs.get(first.key);
    const b = rowRefs.get(second.key);
    check(a !== undefined && b !== undefined, "Keyed children supply their node refs");
    const picture = nodeNamed(root, "#picture");
    const bar = nodeNamed(root, "#bar");
    const ids = () => root.children?.map(child => child.id ?? "anonymous").join(",");
    check(root.kind === "frame" && root.native === mounted.frame && root.parent === undefined && root.id === "root"
        && root.part === "window" && root.className === "desktop settings" && root.data?.area === "controls" && root.data.tone === "dark",
    "Root node exposes native and JSX metadata");
    check(heading.native === titleNative && heading.kind === "text" && heading.parent === root && heading.children?.length === 0
        && picture.kind === "image" && bar.kind === "statusbar" && root.firstChild === heading && root.lastChild === bar
        && heading.previousSibling === undefined && bar.nextSibling === undefined,
    "Fragments, transitions, and lists are transparent to native node relationships");
    check(a.parent === root && b.parent === root && a.previousSibling === heading && a.nextSibling === b && b.nextSibling === picture
        && ids() === "title,first,second,picture,bar", "Logical list rows retain the JSX sibling order without wrapper entries");
    const initialChildren = root.children;
    check(initialChildren !== undefined && root.children === initialChildren && heading.children === heading.children,
        "Unchanged children and empty children reuse their snapshots");
    const caption = nodeNamed(root, ".row [part=caption]");
    check(caption.parent === a && query(caption.closest(".row")) === a && query(a.closest(".row")) === a
        && root.contains(caption) === true && a.contains(a) === true && a.contains(bar) === false,
    "Native node queries follow logical ancestry and include self only in closest and contains");
    check(query(root.querySelector("#root")) === undefined && query(root.querySelectorAll("#missing")).length === 0,
        "A supported selector without matches succeeds without including the root itself");
    const invalid = root.querySelector("button:hover");
    check(invalid?.ok === false && invalid.reason.kind === "invalid-selector" && invalid.reason.position === 6
        && invalid.reason.message.length > 0, "Mounted queries expose the typed selector error");

    check(root.isShown() === true, "Visible root is readable");
    const nativeRoot = region(root);
    const rect = root.rect();
    check(rect?.left === 12 && rect.bottom === 34 && rect.width === 120 && rect.height === 65,
        "Readable native rectangle keeps UI units and all four values");
    const reads = nativeRoot.rectReads;
    nativeRoot.anchoringSecret = true;
    check(root.rect() === undefined && nativeRoot.rectReads === reads, "Known secret anchors skip native measurement");
    nativeRoot.anchoringSecret = false;
    nativeRoot.width = test.opaque;
    check(root.rect() === undefined && nativeRoot.rectReads === reads + 1, "An opaque dimension drops the whole measured rectangle");
    nativeRoot.width = 120;
    nativeRoot.forbidden = true;
    check(root.rect() === undefined && root.isShown() === undefined && nativeRoot.rectReads === reads + 1,
        "An inaccessible node exposes neither native rectangle nor visibility");
    nativeRoot.forbidden = false;

    const nativeA = a.native;
    const nativeB = b.native;
    rows.value = [second, first];
    showExtra.value = true;
    test.drain();
    const added = extra;
    check(added !== undefined && added.parent === root && rowRefs.get(first.key) === a && rowRefs.get(second.key) === b
        && a.native === nativeA && b.native === nativeB && refLog.join(",") === "first:mount,second:mount"
        && ids() === "title,second,first,extra,picture,bar" && a.previousSibling === b && a.nextSibling === added,
    "Reorder preserves row descriptors, native handles, and ref deliveries while inserting a conditional sibling");
    const ordered = query(root.querySelectorAll(".row"));
    check(ordered.length === 2 && ordered[0] === b && ordered[1] === a, "Query traversal follows live keyed order");
    const reordered = root.children;
    check(reordered !== initialChildren && reordered === root.children && initialChildren[1] === a,
        "A changed sibling order replaces the shared snapshot and preserves previous snapshots");
    rows.value = [second];
    showExtra.value = false;
    test.drain();
    check(ids() === "title,second,picture,bar" && root.children?.length === 4 && refLog[2] === "first:release"
        && !rowRefs.has(first.key) && retiredInSnapshot === false && extra === undefined && root.contains(a) === false && b.nextSibling === picture,
    "Removal compacts the logical tree and detaches both ordinary keyed and conditional branches");
    released(a, "Removed keyed child");
    released(added, "Removed conditional child");
    mounted.dispose();
    check(node === undefined && title === undefined && titleNative === undefined && rowRefs.size === 0,
        "Unmount releases callback refs for both node and native handles");
    released(root, "Mounted root");
    released(b, "Retained row after unmount");
    released(caption, "Nested row text after unmount");
}

function nativeFocus() {
    const test = fixture();
    const disabled = ref(false);
    const visible = ref(true);
    let root: KumiNode<"frame"> | undefined;
    let edit: KumiNode<"editbox"> | undefined;
    let legacy: FocusTarget | undefined;
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {
        shown: visible, nodeRef: next => { root = next; },
    }, createElement("editbox", {
        id: "editor", value: "Ready", ref: next => { legacy = next; }, nodeRef: next => { edit = next; },
        disabled,
    }))));
    check(root !== undefined && edit !== undefined && legacy !== undefined && root.focus() === false,
        "A non-focusable native frame reports a supported false result");
    const editor = edit;
    const nativeEdit = region(editor) as NativeEdit;
    check(editor.native !== undefined && editor.kind === "editbox" && nativeEdit.GetText() === "Ready" && editor.focus() === true
        && nativeEdit.HasFocus() && nativeEdit.focusWrites === 1, "Mounted EditBox focuses through its node descriptor");
    legacy.blur?.();
    disabled.value = true;
    test.drain();
    check(editor.focus() === false && !nativeEdit.HasFocus() && nativeEdit.focusWrites === 1,
        "Read-only EditBox does not attempt a native focus write");
    disabled.value = false;
    visible.value = false;
    test.drain();
    check(editor.isShown() === false && editor.focus() === false && nativeEdit.focusWrites === 1,
        "A child of a hidden ancestor reports false visibility and focus");
    visible.value = true;
    test.drain();
    test.combat(true);
    check(!legacy.focus() && editor.focus() === false && nativeEdit.focusWrites === 1, "Both refs block focus in combat");
    test.combat(test.opaque);
    check(!legacy.focus() && editor.focus() === false && nativeEdit.focusWrites === 1, "Unreadable lockdown blocks both refs");
    test.combat(false);
    nativeEdit.acceptsFocus = false;
    check(editor.focus() === false && Number(nativeEdit.focusWrites) === 2, "Readable native focus refusal is a false result");
    check(!legacy.focus() && Number(nativeEdit.focusWrites) === 3, "Input ref also reports a refused focus write");
    nativeEdit.acceptsFocus = true;
    check(legacy.focus() && editor.focus() && nativeEdit.HasFocus(), "The original focus ref remains available next to the node ref");
    mounted.dispose();
    check(edit === undefined && legacy === undefined && !nativeEdit.HasFocus(), "EditBox disposal clears the focus and both refs");
    released(editor, "Disposed EditBox");
}

function portalTree() {
    const test = fixture();
    const shown = ref(true);
    const toastShown = ref(true);
    const inside = ref<KumiNode | undefined>(undefined);
    const presses: string[] = [];
    const eventFrame = new NativeRegion("Frame");
    const lifetime = test.runtime.scope();
    const events = createEventDispatcher(() => eventFrame as unknown as EventDispatcherFrame);
    const coordinator = value(createElementEventCoordinator(lifetime, events, { setCloseHandler: () => ok(undefined) }));
    let node: KumiNode<"frame"> | undefined;
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {
        id: "portal-owner-root", nodeRef: next => { node = next; },
    }, createElement("div", {
        id: "opener", shown, onClickOutside: event => { presses.push("opener:" + event.button); },
    }, Portal({ children: Fragment({ children: createElement("span", {
        id: "flyout", value: "Portal", onClick: () => {}, nodeRef: next => { inside.value = next; },
    }) }) })), createElement("div", {
        id: "linked", inside: [inside], onClickOutside: event => { presses.push("linked:" + event.button); },
    }), createElement("div", { id: "toast", shown: toastShown, ignoreOutside: true }, Portal({
        children: createElement("span", { id: "toast-message", value: "Toast", onClick: () => {} }),
    }))), { portalRoot: test.portal, elementEvents: { coordinator } }));
    check(node !== undefined && eventFrame.event === "GLOBAL_MOUSE_DOWN", "The mounted tree shares one native outside-press source");
    const root = node;
    const opener = nodeNamed(root, "#opener");
    const linked = nodeNamed(root, "#linked");
    const flyout = nodeNamed(root, "#opener #flyout");
    const mountedText = region(flyout);
    const wrapper = mountedText.parent;
    check(wrapper !== undefined && wrapper.parent === test.portalRoot && wrapper.anchoredTo === test.portalRoot
        && mountedText.parent !== region(opener) && region(linked).parent === region(root),
    "The portal child mounts under the host's native portal root");
    check(opener.firstChild === flyout && opener.children?.length === 1 && flyout.parent === opener && inside.value === flyout
        && root.contains(flyout) === true && opener.contains(flyout) === true && linked.contains(flyout) === false
        && query(flyout.closest("#opener")) === opener && opener.nextSibling === linked,
    "Portal wrappers are transparent in the logical tree");

    const hit = wrapper.children.find(child => child.anchoredTo === mountedText);
    check(hit !== undefined && hit.kind === "Frame", "The portal descendant has its own frame for native hit testing");
    hit.mouseOver = true;
    eventFrame.fire("OnEvent", "GLOBAL_MOUSE_DOWN", "LeftButton");
    check(presses.length === 0, "A hit on a portal descendant counts as inside for both its owner and a linked node descriptor");
    hit.mouseOver = false;
    eventFrame.fire("OnEvent", "GLOBAL_MOUSE_DOWN", "RightButton");
    check(presses.join(",") === "opener:RightButton,linked:RightButton", "A genuine outside press still reaches both mounted listeners");
    hit.mouseOver = true;
    shown.value = false;
    test.drain();
    check(flyout.isShown() === false && !wrapper.IsShown() && flyout.parent === opener,
        "Hiding the logical owner hides its portal without dropping logical ancestry");
    eventFrame.fire("OnEvent", "GLOBAL_MOUSE_DOWN", "LeftButton");
    check(presses[2] === "linked:LeftButton" && Number(presses.length) === 3, "A hidden portal no longer counts as an inside hit");
    shown.value = true;
    test.drain();
    check(flyout.isShown() === true && wrapper.IsShown(), "Showing the logical owner restores the portal's effective visibility");

    const otherPresses: string[] = [];
    // An attached dialog and an ordinary view must use the same outside-dismissal stack.
    installAppUi(test.runtime, lifetime, events, { elementEvents: { coordinator } });
    const otherRoot = value(attachView(lifetime, test.parent, () => createElement("div", {
        layerKind: "transient",
        onClickOutside: event => { otherPresses.push(event.button); },
        onDismiss: reason => { otherPresses.push(reason); },
    }), { layoutLabel: "attached dialog" }));
    const toast = nodeNamed(root, "#toast #toast-message");
    const toastRegion = region(toast);
    const toastHit = toastRegion.parent?.children.find(child => child.anchoredTo === toastRegion);
    check(toastHit !== undefined, "The ignoreOutside toast's portaled descendant has native input");
    hit.mouseOver = false;
    toastHit.mouseOver = true;
    eventFrame.fire("OnEvent", "GLOBAL_MOUSE_DOWN", "LeftButton");
    check(otherPresses.length === 0 && Number(presses.length) === 3,
        "A hit on a visible ignoreOutside element's logical portal descendant suppresses all outside delivery across roots");
    toastShown.value = false;
    test.drain();
    eventFrame.fire("OnEvent", "GLOBAL_MOUSE_DOWN", "RightButton");
    check(toast.isShown() === false && otherPresses.join(",") === "RightButton,outside" && Number(presses.length) === 5,
        "A hidden ignoreOutside element allows both raw outside delivery and transient dismissal");
    toastShown.value = true;
    toastHit.mouseOver = test.opaque;
    test.drain();
    eventFrame.fire("OnEvent", "GLOBAL_MOUSE_DOWN", "LeftButton");
    check(Number(otherPresses.length) === 2 && Number(presses.length) === 5, "An unreadable ignoreOutside hit suppresses the entire press");
    toastHit.mouseOver = false;
    eventFrame.fire("OnEvent", "GLOBAL_MOUSE_DOWN", "MiddleButton");
    check(otherPresses.slice(-2).join(",") === "MiddleButton,outside" && Number(presses.length) === 7,
        "A known miss on the ignoreOutside subtree leaves ordinary outside delivery intact");
    otherRoot.dispose();
    mounted.dispose();
    check(inside.value === undefined && !wrapper.IsShown() && eventFrame.event === undefined,
        "Disposal hides the native portal, clears its ref, and releases the shared event");
    released(flyout, "Disposed portal child");
    lifetime.dispose();

    test.portalRoot.protected = true;
    let earlier: KumiNode<"text"> | undefined;
    let deliveries = 0;
    const unavailable = mountNative(test.parent, test.runtime, () => createElement("div", {},
        createElement("span", { value: "Mounted before the portal", nodeRef: next => { earlier = next; deliveries++; } }),
        Portal({ children: createElement("span", { value: "Unavailable" }) }),
    ), { portalRoot: test.portal });
    check(!unavailable.ok && unavailable.reason.includes("unprotected root") && earlier === undefined && deliveries === 2
        && test.failures.length === 0, "A protected portal target fails mount and releases earlier node refs");
}

function reactiveTextureSize() {
    const test = fixture();
    const width = ref<number | "auto">(0);
    const height = ref(24);
    let texture: NativeRegion | undefined;
    const capturedTexture = () => texture;
    const mount = () => mountNative(test.parent, test.runtime, () => createElement("div", {},
        createElement("texture", { src: 1, style: { width, height }, ref: next => { texture = next as unknown as NativeRegion | undefined; } }),
    ));
    const invalid = mount();
    check(!invalid.ok && invalid.reason === "Image requires positive dimensions" && capturedTexture() === undefined,
        "An invalid initial dimension fails before publishing the native texture");
    width.value = 18;
    const mounted = value(mount());
    check(texture !== undefined && texture.width === 18 && texture.height === 24, "Reactive dimensions size a texture without intrinsic size");
    width.value = 0;
    test.runtime.frameJobs.step(true);
    check(texture.width === 18 && test.failures[0] === "Image requires positive dimensions",
        "A zero reactive dimension fails before the native write");
    width.value = "auto";
    test.runtime.frameJobs.step(true);
    check(texture.width === 18 && test.failures[1] === "Image requires positive dimensions",
        "A texture without intrinsic size rejects a reactive auto size");
    width.value = 32;
    test.runtime.frameJobs.step(true);
    check(Number(texture.width) === 32, "A later valid value still resizes the texture");
    mounted.dispose();
}

function reactiveTextureCoordinates() {
    const test = fixture();
    const frame = ref(0);
    let texture: NativeRegion | undefined;
    let glow: NativeRegion | undefined;
    const coordinates = (index: number): readonly [number, number, number, number] => [index * 0.25, (index + 1) * 0.25, 0, 1];
    const fixed = value(mountNative(test.parent, test.runtime, () => createElement("div", {},
        createElement("texture", { src: "Interface\\Fixed", texCoords: [1, 0, 0, 1], style: { width: 8, height: 8 } }),
    )));
    fixed.dispose();
    const mounted = value(mountNative(test.parent, test.runtime, () => createElement("div", {},
        createElement("texture", {
            src: "Interface\\Sheet", style: { width: 8, height: 8 }, ref: next => { texture = next as unknown as NativeRegion | undefined; },
            texCoords: derived(() => coordinates(frame.value)),
        }),
    )));
    const painted = (): number[] => texture?.coords ?? [];
    const writes = (): number => texture?.coordWrites ?? 0;
    check(painted()[0] === 0 && painted()[1] === 0.25 && writes() === 1, "A texture binding paints its first sprite when it mounts");
    const lit = value(mountNative(test.parent, test.runtime, () => createElement("div", {},
        createElement("texture", { src: "Interface\\Glow", blendMode: "ADD", rotation: derived(() => frame.value * 0.5), style: { width: 8, height: 8 }, ref: next => { glow = next as unknown as NativeRegion | undefined; } }),
    )));
    const turn = (): number => glow?.turned ?? -1;
    check(glow !== undefined && glow.blend === "ADD" && turn() === 0, "A texture can blend additively and starts at its bound rotation");
    frame.value = 2;
    test.runtime.frameJobs.step(true);
    check(turn() === 1, "A bound rotation turns the texture on a later change");
    lit.dispose();
    check(painted()[0] === 0.5 && painted()[1] === 0.75 && writes() === 2, "A texture binding moves to the next sprite of the sheet on one write");
    mounted.dispose();
}

logicalTree();
nativeFocus();
portalTree();
reactiveTextureSize();
reactiveTextureCoordinates();
print("mounted element nodes: refs, selectors, keyed order, secret geometry, focus, and logical portal hits");
