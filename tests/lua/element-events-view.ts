import { createElement, ok, ref, type ClickEvent, type ElementTooltip, type MouseButton, type Result } from "../../src";
import type { FrameStep } from "../../src/frame-scheduler";
import { createRuntime } from "../../src/runtime";
import type { Button, FrameParent } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

type Script = (this: void, region: Region, ...args: unknown[]) => void;

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name?: string, parent?: Region): Region;
    GetTime(this: void): number;
    InCombatLockdown(this: void): boolean;
    IsShiftKeyDown(this: void): unknown;
    IsControlKeyDown(this: void): unknown;
    IsAltKeyDown(this: void): unknown;
    issecretvalue(this: void, raw: unknown): boolean;
    geterrorhandler(this: void): (this: void, reason: unknown) => void;
};

function check(condition: unknown, message: string): asserts condition {
    if (!condition) error(message);
}

function value<T>(result: Result<T>): T {
    if (!result.ok) error(result.reason);
    return result.value;
}

class Region {
    readonly scripts = new Map<string, Script>();
    readonly hooks = new Map<string, Script[]>();
    readonly writesByScript = new Map<string, number>();
    readonly children: Region[] = [];
    anchoredTo?: Region;
    shown = true;
    enabled = true;
    click = false;
    motion = false;
    propagate = false;
    motionThrough = false;
    event?: string;
    protected = false;
    scriptWrites = 0;
    mouseOver: unknown = true;

    constructor(readonly kind: string, readonly parent?: Region) {
        parent?.children.push(this);
    }

    IsForbidden() { return false; }
    GetObjectType() { return this.kind; }
    IsProtected(): LuaMultiReturn<[boolean, boolean]> { return $multi(this.protected, this.protected); }
    IsShown() { return this.shown; }
    IsVisible(): boolean { return this.shown && this.parent?.IsVisible() !== false; }
    IsMouseOver() { return this.mouseOver; }
    SetPoint() {}
    ClearAllPoints() {}
    SetAllPoints(target: Region) { this.anchoredTo = target; }
    SetWidth() {}
    SetHeight() {}
    SetText() {}
    SetAlpha() {}
    SetTexture() {}
    SetTexCoord() {}
    SetValue() {}
    SetMinMaxValues() {}
    SetStatusBarTexture() {}
    SetEnabled(enabled: boolean) { this.enabled = enabled; }
    CreateFontString() { return new Region("FontString", this); }
    CreateTexture() { return new Region("Texture", this); }
    HasScript() { return this.kind !== "FontString" && this.kind !== "Texture"; }
    GetScript(name: string) { return this.scripts.get(name); }
    SetScript(name: string, script?: Script) {
        this.assertWritable();
        check(this.HasScript(), "Only native frames can own input scripts");
        this.scriptWrites++;
        this.writesByScript.set(name, (this.writesByScript.get(name) ?? 0) + 1);
        if (script === undefined) this.scripts.delete(name);
        else this.scripts.set(name, script);
    }
    HookScript(name: string, script: Script) {
        this.assertWritable();
        check(this.HasScript(), "Only native frames can post-hook scripts");
        const hooks = this.hooks.get(name) ?? [];
        hooks.push(script);
        this.hooks.set(name, hooks);
    }
    Fire(name: string, ...args: unknown[]) {
        this.GetScript(name)?.(this, ...args);
        for (const hook of this.hooks.get(name) ?? []) hook(this, ...args);
    }
    Show() { this.SetShown(true); }
    Hide() { this.SetShown(false); }
    SetShown(shown: boolean) {
        if (this.shown === shown) return;
        this.shown = shown;
        this.Fire(shown ? "OnShow" : "OnHide");
    }
    IsMouseClickEnabled() { return this.click; }
    SetMouseClickEnabled(value: boolean) { this.assertWritable(); this.click = value; }
    IsMouseMotionEnabled() { return this.motion; }
    SetMouseMotionEnabled(value: boolean) { this.assertWritable(); this.motion = value; }
    CanPropagateMouseMotion() { return this.motionThrough; }
    SetPropagateMouseMotion(value: boolean) { this.assertWritable(); this.motionThrough = value; }
    CanPropagateMouseClicks() { return this.propagate; }
    SetPropagateMouseClicks(value: boolean) { this.assertWritable(); this.propagate = value; }
    RegisterEvent(event: string) { this.event = event; return true; }
    UnregisterEvent(event: string) {
        check(this.event === event, "The fixture unsubscribes from its registered native event");
        this.event = undefined;
        return true;
    }

    private assertWritable() {
        check(!this.protected || !native.InCombatLockdown(), "Do not write to a protected frame during combat");
    }
}

function fixture() {
    const parent = new Region("Frame");
    const frames: Region[] = [];
    const errors: unknown[] = [];
    const opaque = {};
    let lockdown = false;
    let modifiers: readonly [unknown, unknown, unknown] = [false, false, false];
    native.CreateFrame = (kind, _name, owner) => {
        const frame = new Region(kind, owner);
        frames.push(frame);
        return frame;
    };
    native.InCombatLockdown = () => lockdown;
    native.IsShiftKeyDown = () => modifiers[0];
    native.IsControlKeyDown = () => modifiers[1];
    native.IsAltKeyDown = () => modifiers[2];
    native.issecretvalue = raw => raw === opaque;
    native.geterrorhandler = () => reason => { errors.push(reason); };

    let queued: FrameStep | undefined;
    const runtime = createRuntime(() => () => {}, failure => { errors.push(failure.reason); }, protect, {
        driver: { start(step) {
            queued = step;
            return () => { if (queued === step) queued = undefined; };
        } },
    });
    function drain() {
        for (let tick = 0; tick < 12 && queued !== undefined; tick++) {
            const step = queued;
            if (step() === undefined && queued === step) queued = undefined;
        }
        check(queued === undefined, "The runtime frame budget should become idle");
    }
    return {
        parent, frames, errors, opaque, runtime, drain,
        nativeParent: parent as unknown as FrameParent,
        combat: (active: boolean) => { lockdown = active; },
        mods: (shift: unknown, ctrl: unknown, alt: unknown) => { modifiers = [shift, ctrl, alt]; },
    };
}

function capture(refs: Map<string, Region>, name: string) {
    return (handle?: unknown) => {
        if (handle === undefined) refs.delete(name);
        else refs.set(name, handle as Region);
    };
}

function handle(refs: Map<string, Region>, name: string) {
    const region = refs.get(name);
    check(region !== undefined, "Expected native ref for " + name);
    return region;
}

function mountedClicks() {
    const test = fixture();
    const refs = new Map<string, Region>();
    const invocations: { name: string; event: ClickEvent }[] = [];
    const nativeClicks: string[] = [];
    let legacyClicks = 0;
    const receive = (name: string) => (event: ClickEvent) => { invocations.push({ name, event }); };
    const image = { path: "Fixture.png", width: 20, height: 15 };
    const imageShown = ref(true);
    const mounted = value(mountNative(test.nativeParent, test.runtime, () => createElement("div", {
        onClick: receive("frame"), propagateClicks: true, ref: capture(refs, "frame"),
    },
    createElement("image", { src: image, ref: capture(refs, "passive-image") }),
    createElement("span", { value: "Passive", ref: capture(refs, "passive-text") }),
    createElement("image", { src: image, shown: imageShown, onClick: receive("image"), ref: capture(refs, "image") }),
    createElement("span", { value: "Interactive", onClick: receive("text"), ref: capture(refs, "text") }),
    createElement("statusbar", { min: 0, max: 8, value: 3, onClick: receive("bar"), ref: capture(refs, "bar") }),
    createElement("button", { value: "New", onClick: receive("button"), propagateClicks: false, ref: capture(refs, "button") }),
    createElement("button", { unstyled: true, onClick: () => { legacyClicks++; }, ref: capture(refs, "legacy") }),
    ), {
        createButton(parent) {
            const native = new Region("Button", parent as unknown as Region);
            native.propagate = true;
            test.frames.push(native);
            native.SetScript("OnClick", (_, button, down) => { nativeClicks.push(String(button) + ":" + String(down)); });
            return native as unknown as Button;
        },
    }));
    const root = handle(refs, "frame");
    check(test.frames.length === 6, "Three direct-click frames, a legacy button, and exactly two region hit frames are mounted");
    function inputFor(name: string) {
        const region = handle(refs, name);
        const input = test.frames.find(frame => frame.anchoredTo === region);
        check(input !== undefined && input.kind === "Frame" && input.parent === root, "An interactive region has a sibling input frame");
        check(region.scripts.size === 0 && region.hooks.size === 0 && !region.click && !region.motion,
            "Its ref still exposes the original script-free native region");
        return input;
    }
    const imageInput = inputFor("image");
    const textInput = inputFor("text");
    for (const name of ["passive-image", "passive-text"]) {
        check(!test.frames.some(frame => frame.anchoredTo === handle(refs, name)), "Passive regions allocate no input frame");
    }
    const targets = [
        { name: "frame", frame: root, script: "OnMouseUp" },
        { name: "image", frame: imageInput, script: "OnMouseUp" },
        { name: "text", frame: textInput, script: "OnMouseUp" },
        { name: "bar", frame: handle(refs, "bar"), script: "OnMouseUp" },
        { name: "button", frame: handle(refs, "button"), script: "OnClick" },
    ];
    const samples: readonly (readonly [MouseButton, unknown, unknown, unknown, boolean, boolean, boolean])[] = [
        ["LeftButton", false, false, false, false, false, false],
        ["RightButton", true, false, true, true, false, true],
        ["MiddleButton", false, true, false, false, true, false],
        ["Button4", true, true, true, true, true, true],
        ["Button5", test.opaque, "unreadable", true, false, false, true],
    ];
    for (const { name, frame, script } of targets) {
        check(frame.click && !frame.motion && frame.propagate === (name === "frame"), "Clicks enable only the requested native input flags");
        const before = invocations.length;
        frame.Fire("OnMouseDown", "Button6");
        frame.Fire(script, "Button6", false);
        frame.Fire("OnMouseDown", test.opaque);
        frame.Fire(script, test.opaque, false);
        check(invocations.length === before, "Unknown and opaque buttons do not deliver click events");
        for (const [button, shift, ctrl, alt, wantShift, wantCtrl, wantAlt] of samples) {
            test.mods(shift, ctrl, alt);
            if (script === "OnMouseUp") frame.Fire("OnMouseDown", button);
            frame.Fire(script, button, false);
            const record = invocations[invocations.length - 1];
            check(record?.name === name && record.event.button === button && record.event.shift === wantShift
                && record.event.ctrl === wantCtrl && record.event.alt === wantAlt, "Native click dispatch preserves its typed payload");
        }
        check(invocations.length === before + samples.length, "One event per native click");
    }
    check(nativeClicks.length === 7 && nativeClicks[3] === "RightButton:false", "The host's pre-existing button script still sees the native payload");
    imageShown.value = false;
    test.drain();
    check(!handle(refs, "image").shown && !imageInput.shown, "Hiding the image also hides its input frame");
    imageShown.value = true;
    test.drain();
    check(handle(refs, "image").shown && imageInput.shown, "Showing the image restores its input frame");
    const legacy = handle(refs, "legacy");
    legacy.Fire("OnClick");
    check(legacyClicks === 1, "A zero-argument legacy button callback still fires without a raw button");
    const laterScript: Script = () => {};
    root.SetScript("OnMouseUp", laterScript);
    mounted.dispose();
    check(refs.size === 0 && !root.shown && !root.click && !root.propagate && !imageInput.shown && !textInput.shown,
        "Unmount clears event input frames, native flags, visibility, and owner refs");
    check(root.GetScript("OnMouseUp") === laterScript, "Unmount preserves a native script installed by a later owner");
    const clicks = invocations.length;
    const button = targets[4].frame;
    button.Fire("OnClick", "LeftButton", false);
    check(button.propagate && invocations.length === clicks && Number(nativeClicks.length) === 8 && test.errors.length === 0,
        "Unmount leaves the original action intact and retires the JSX callback");
    check(imageInput.GetScript("OnMouseDown") === undefined && imageInput.GetScript("OnMouseUp") === undefined
        && imageInput.hooks.size === 0, "Scripts on an empty Kumi-owned input frame remain removable");
}

function matchedPress() {
    const test = fixture();
    const calls: string[] = [];
    const foreign: Script = () => { calls.push("native"); };
    let frame: Region | undefined;
    let clicks = 0;
    const mounted = value(mountNative(test.nativeParent, test.runtime, () => createElement("div", {
        onClick: () => { clicks++; calls.push("jsx"); },
        ref: handle => {
            if (handle === undefined) return;
            frame = handle as unknown as Region;
            frame.scripts.set("OnMouseUp", foreign);
        },
    })));
    check(frame !== undefined && frame.GetScript("OnMouseUp") === foreign && frame.writesByScript.get("OnMouseUp") === undefined
        && frame.hooks.get("OnMouseUp")?.length === 1, "An existing script on an unprotected frame receives a post-hook only");

    frame.Fire("OnMouseUp", "LeftButton");
    check(clicks === 0, "Release over the frame without a press on it does not click");
    frame.Fire("OnMouseDown", "LeftButton");
    frame.mouseOver = false;
    frame.Fire("OnMouseUp", "LeftButton");
    frame.mouseOver = true;
    check(clicks === 0, "Release outside does not click");
    frame.Fire("OnMouseDown", "LeftButton");
    frame.mouseOver = test.opaque;
    frame.Fire("OnMouseUp", "LeftButton");
    frame.mouseOver = true;
    check(clicks === 0, "Unreadable mouse-over does not click");
    frame.Fire("OnMouseDown", "LeftButton");
    frame.Fire("OnMouseUp", "RightButton");
    check(clicks === 0, "A different button release does not click");
    frame.Fire("OnMouseDown", "LeftButton");
    frame.Fire("OnDragStart", "LeftButton");
    frame.Fire("OnDragStop");
    frame.Fire("OnMouseUp", "LeftButton");
    check(clicks === 0, "A press that begins a drag does not click after drag stop");

    frame.Fire("OnMouseDown", "LeftButton");
    frame.Fire("OnMouseUp", "LeftButton");
    check(Number(clicks) === 1 && calls.slice(-2).join(",") === "native,jsx", "A matched click fires once, after the original native script");
    frame.Fire("OnMouseUp", "LeftButton");
    check(Number(clicks) === 1, "A matched press is consumed by its release");
    mounted.dispose();
    frame.Fire("OnMouseDown", "LeftButton");
    frame.Fire("OnMouseUp", "LeftButton");
    check(Number(clicks) === 1 && calls[calls.length - 1] === "native" && frame.GetScript("OnMouseUp") === foreign
        && frame.writesByScript.get("OnMouseUp") === undefined && test.errors.length === 0,
    "The foreign script still runs independently after the Kumi listener is disposed");
}

function mountedVisibility() {
    const test = fixture();
    const visible = ref(false);
    const log: string[] = [];
    const tooltip: ElementTooltip = { content: () => ["Title", { text: "Body", style: "detail" }], delaySeconds: 0.25, position: "CURSOR" };
    let root: Region | undefined;
    const mounted = value(mountNative(test.nativeParent, test.runtime, () => createElement("div", {
        shown: visible,
        onShow: () => { log.push("show"); },
        onHide: () => { log.push("hide"); },
        onPointerEnter: () => { log.push("enter"); },
        onPointerLeave: () => { log.push("leave"); },
        propagateClicks: true,
        ref: frame => {
            if (frame === undefined) return;
            root = frame as unknown as Region;
            root.click = true;
        },
        tooltip,
    }), {
        elementEvents: { tooltip: { open(anchor, definition, owner) {
            check((anchor as unknown as Region) === root && definition === tooltip && owner.isActive(),
                "The host gets the native anchor, the original tooltip declaration, and its live scope");
            log.push("open");
            return ok(() => { log.push("close"); });
        } } },
    }));
    check(root !== undefined && !root.shown && root.motion && !root.click && !root.propagate && log.length === 0,
        "Hover and lifecycle callbacks subscribe only to the requested native input, without a synthetic initial event");
    visible.value = true;
    test.drain();
    root.Fire("OnEnter", true);
    root.Fire("OnLeave", false);
    root.Fire("OnEnter", false);
    visible.value = false;
    test.drain();
    check(log.join(",") === "show,enter,open,close,leave,enter,open,close,hide", "Leaving or hiding closes the tooltip exactly once");
    visible.value = true;
    test.drain();
    root.Fire("OnEnter", true);
    mounted.dispose();
    root.Fire("OnLeave", true);
    check(log.slice(-4).join(",") === "show,enter,open,close" && !root.motion && root.click && test.errors.length === 0,
        "Disposal closes the tooltip and restores the original input flags without another callback: " + log.join(","));

    const missing = mountNative(test.nativeParent, test.runtime, () => createElement("div", { tooltip }));
    check(!missing.ok && missing.reason.includes("tooltip") && test.frames.every(frame => !frame.shown),
        "A declared tooltip without a host port fails and disposes its mounted root");
}

function surfaceMotion() {
    const test = fixture();
    const refs = new Map<string, Region>();
    const mounted = value(mountNative(test.nativeParent, test.runtime, () => createElement("div", {
        propagateClicks: false, propagateMotion: false,
        ref: frame => {
            capture(refs, "window")(frame);
            if (frame !== undefined) (frame as unknown as Region).motionThrough = true;
        },
    },
    createElement("div", { propagateMotion: false, ref: capture(refs, "cover") }),
    createElement("div", { propagateClicks: false, ref: capture(refs, "clicks") }),
    createElement("div", { propagateMotion: true, onPointerEnter: () => {}, ref: capture(refs, "observer") }),
    createElement("div", { propagateClicks: true, ref: capture(refs, "decoration") }),
    )));
    const root = handle(refs, "window");
    const cover = handle(refs, "cover");
    const clicks = handle(refs, "clicks");
    const observer = handle(refs, "observer");
    const decoration = handle(refs, "decoration");
    check(root.click && root.motion && !root.propagate && !root.motionThrough && !root.GetScript("OnEnter"),
        "Empty window space blocks both mouse channels without a dummy hover callback");
    check(cover.motion && !cover.motionThrough && !cover.click && clicks.click && !clicks.motion,
        "Click and hover shields can be requested independently");
    check(observer.motion && observer.motionThrough && !decoration.motion && !decoration.click,
        "An observer can forward motion and passive decoration stays inert");
    mounted.dispose();
    check(!root.click && !root.motion && root.motionThrough && !observer.motionThrough && !cover.motion && !clicks.click,
        "Release restores both channels, including prior propagation");
}

function protectedCleanup() {
    const test = fixture();
    const calls: string[] = [];
    let priorClicks = 0;
    let clicks = 0;
    const previous: Script = () => { priorClicks++; calls.push("secure"); };
    const button = new Region("Button", test.parent);
    button.protected = true;
    button.scripts.set("OnClick", previous);
    const native = button as unknown as Button;
    const mounted = value(mountNative(test.nativeParent, test.runtime, () => createElement("div", {},
        createElement("button", { value: "Protected", propagateClicks: true, onClick: () => { clicks++; calls.push("first"); } }),
    ), { createButton: () => native }));
    check(button.click && button.propagate && button.scriptWrites === 0 && button.GetScript("OnClick") === previous
        && button.hooks.get("OnClick")?.length === 1, "The protected button post-hooks the secure script without calling SetScript");
    button.Fire("OnClick", "LeftButton", false);
    check(calls.join(",") === "secure,first", "The native secure action runs before the mounted callback");
    test.combat(true);
    mounted.dispose();
    check(button.scriptWrites === 0 && button.click && button.propagate && test.errors.length === 0,
        "Disposal in combat queues protected input restoration without writing");
    button.Fire("OnClick", "RightButton", false);
    check(clicks === 1 && priorClicks === 2 && calls.join(",") === "secure,first,secure",
        "Disposal immediately makes its post-hook listener inert without touching the secure action");
    const watcher = test.frames.find(frame => frame.event === "PLAYER_REGEN_ENABLED");
    check(watcher !== undefined, "Protected cleanup waits for combat to end");
    test.combat(false);
    watcher.Fire("OnEvent", "PLAYER_REGEN_ENABLED");
    test.drain();
    check(button.GetScript("OnClick") === previous && button.scriptWrites === 0 && button.hooks.get("OnClick")?.length === 1
        && !button.click && !button.propagate && watcher.event === undefined && test.errors.length === 0,
    "The secure script and native hook are retained while the original click flags return after combat");

    const mountProtected = (delta: number, name: string) => value(mountNative(test.nativeParent, test.runtime, () => createElement("div", {},
        createElement("button", { value: "Protected", onClick: () => { clicks += delta; calls.push(name); } }),
    ), { createButton: () => native }));
    test.combat(true);
    const superseded = mountProtected(10, "superseded");
    superseded.dispose();
    const replacement = mountProtected(100, "replacement");
    check(button.GetScript("OnClick") === previous && button.scriptWrites === 0 && !button.click && test.errors.length === 0,
        "A protected mount during combat keeps the native handler and flags until combat ends");
    test.combat(false);
    watcher.Fire("OnEvent", "PLAYER_REGEN_ENABLED");
    test.drain();
    button.Fire("OnClick", "LeftButton", false);
    check(Number(clicks) === 101 && Number(priorClicks) === 3 && button.click && button.scriptWrites === 0
        && button.hooks.get("OnClick")?.length === 1 && calls.slice(-2).join(",") === "secure,replacement" && test.errors.length === 0,
    "A replacement receives one click after the secure script without stacking another native hook");
    replacement.dispose();
    button.Fire("OnClick", "RightButton", false);
    check(button.GetScript("OnClick") === previous && button.scriptWrites === 0 && !button.click && !button.propagate
        && Number(clicks) === 101 && Number(priorClicks) === 4 && calls[calls.length - 1] === "secure",
    "Remount disposal keeps the original secure script running and restores the input flags");

    const combatWatcher = watcher;
    function disposeAfterCoordinator(locked: boolean) {
        const host = test.runtime.scope();
        const view = value(mountNative(test.nativeParent, test.runtime, () => createElement("div", {},
            createElement("button", { value: "Protected", propagateClicks: true, onClick: () => { clicks++; } }),
        ), {
            createButton: () => native,
            elementEvents: { coordinator: { scope: host, watch: () => error("Outside watching is not needed") } },
        }));
        check(button.click && button.propagate, "Install the input flags with the coordinator alive");
        test.combat(locked);
        host.dispose();
        view.dispose();
        if (locked) {
            check(button.click && button.propagate && test.errors.length === 0, "Queue rollback on a live scope");
            test.combat(false);
            combatWatcher.Fire("OnEvent", "PLAYER_REGEN_ENABLED");
            test.drain();
        }
        check(button.GetScript("OnClick") === previous && !button.click && !button.propagate && test.errors.length === 0,
            "Restore the original input after the coordinator's scope has already closed");
    }
    disposeAfterCoordinator(false);
    disposeAfterCoordinator(true);
}

function shortClickGesture() {
    const test = fixture();
    const refs = new Map<string, Region>();
    let now = 0;
    let clicks = 0;
    native.GetTime = () => now;
    const mounted = value(mountNative(test.nativeParent, test.runtime, () => (
        createElement("div", {}, createElement("button", {
            onClick: () => { clicks++; },
            clickMaxDuration: 0.45,
            ref: capture(refs, "handle"),
        }))
    )));
    test.drain();
    const button = handle(refs, "handle");
    function press(time: number) {
        now = time;
        button.Fire("OnMouseDown", "LeftButton");
    }
    function release(time: number) {
        now = time;
        button.Fire("OnMouseUp", "LeftButton");
        button.Fire("OnClick", "LeftButton", false);
    }
    press(1);
    release(1.3);
    check(clicks === 1, "A short click activates the button");
    press(2);
    release(2.5);
    check(clicks === 1, "Holding the button past its click limit does not activate it");
    press(3);
    button.Fire("OnDragStart", "LeftButton");
    release(3.2);
    check(clicks === 1, "A drag does not become a click even when released quickly");
    button.Fire("OnClick", "LeftButton", false);
    check(Number(clicks) === 2, "Native activation without a pointer press still works");
    mounted.dispose();
}

mountedClicks();
matchedPress();
surfaceMotion();
protectedCleanup();
mountedVisibility();
shortClickGesture();
print("mounted element events: click payloads, input flags, native regions, tooltip lifetime, and protected teardown");
