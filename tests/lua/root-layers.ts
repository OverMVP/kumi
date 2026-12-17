import { installAppUi } from "../../wow/app-ui";
import { withReactiveScope } from "../../src/reactive-scope";
import { attachView, useAttachedView } from "../../wow/attached-view";
import type { EventApi } from "../../wow/contract";
import { createElement, Fragment, type Lifetime } from "../../src";
import { createRuntime } from "../../src/runtime";
import type { Button, FrameParent } from "../../wow/frames";
import { api } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative, type NativeRootLayer } from "../../wow/view";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

type RootBehavior = "normal" | "throw-strata" | "reject-level" | "protected";

class FakeFrame {
    strata = "MEDIUM";
    level: number;
    text?: string;

    constructor(readonly name: string, readonly calls: string[], level: number, readonly behavior: RootBehavior = "normal") {
        this.level = level;
    }

    GetObjectType() { return "Frame"; }
    IsForbidden() { return false; }
    IsProtected() {
        this.calls.push(this.name + ":protected");
        return this.behavior === "protected";
    }
    GetFrameStrata() {
        this.calls.push(this.name + ":read-strata");
        return this.strata;
    }
    GetFrameLevel() {
        this.calls.push(this.name + ":read-level");
        return this.level;
    }
    SetFrameStrata(strata: string) {
        this.calls.push(this.name + ":strata:" + strata);
        if (this.behavior === "throw-strata") error("Native SetFrameStrata failed");
        this.strata = strata;
    }
    SetFrameLevel(level: number) {
        this.calls.push(this.name + ":level:" + level);
        if (this.behavior !== "reject-level") this.level = level;
    }
    SetPoint() { this.calls.push(this.name + ":point"); }
    SetText(text: string) { this.text = text; }
    Hide() { this.calls.push(this.name + ":hide"); }
}

const native = api as unknown as {
    CreateFrame(this: void, kind: string, name: string | undefined, parent: FakeFrame, template?: string): FakeFrame;
    InCombatLockdown(this: void): boolean | undefined;
};

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

interface Scenario {
    layer?: NativeRootLayer;
    combat?: true | "unreadable";
    protectedParent?: boolean;
    rootBehavior?: RootBehavior;
}

function probe({ layer, combat, protectedParent, rootBehavior }: Scenario = {}) {
    const calls: string[] = [];
    const parent = new FakeFrame("parent", calls, 10, protectedParent ? "protected" : "normal");
    let root: FakeFrame | undefined;
    let child: FakeFrame | undefined;
    native.CreateFrame = (_kind, _name, owner) => {
        if (owner === parent) {
            calls.push("root:create");
            root = new FakeFrame("root", calls, owner.level + 1, rootBehavior);
            return root;
        }
        calls.push("child:create");
        child = new FakeFrame("child", calls, owner.level + 1);
        return child;
    };
    native.InCombatLockdown = () => {
        calls.push("lockdown");
        if (combat !== "unreadable") return combat === true;
    };
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const result = mountNative(parent as unknown as FrameParent, runtime, (scope: Lifetime) => {
        calls.push("render");
        scope.onDispose(() => { calls.push("scope:dispose"); });
        return Fragment({ children: createElement("div", {
            part: "root",
            style: { zIndex: 5 },
            ref: frame => { calls.push(frame ? "root:ref" : "root:clear"); },
        }, createElement("div", {
            part: "child",
            style: { zIndex: 3 },
            ref: frame => { calls.push(frame ? "child:ref" : "child:clear"); },
        })) });
    }, {
        rootLayer: layer,
        frame: (_frame, props) => { calls.push(props.part + ":hook"); },
    });
    return { result, calls, root, child };
}

const plain = probe();
check(plain.result.ok, "A legacy native mount without rootLayer succeeds");
check(plain.calls.join(",") === [
    "render", "root:create", "parent:read-level", "root:level:16", "root:point", "root:hook",
    "child:create", "root:read-level", "child:level:20", "child:point", "child:hook", "child:ref", "root:ref",
].join(","), "Without rootLayer the existing native call order is preserved");

const layered = probe({ layer: { strata: "DIALOG", level: 40 } });
check(layered.result.ok && layered.root?.level === 40 && layered.child?.level === 44,
    "The absolute root level wins over its zIndex and children still use offsets");
check(layered.calls.join(",") === [
    "render", "lockdown", "root:create", "root:strata:DIALOG", "root:read-strata", "root:level:40", "root:read-level",
    "root:point", "root:hook", "child:create", "root:read-level", "child:level:44", "child:point", "child:hook",
    "child:ref", "root:ref",
].join(","), "The native root layer is confirmed before hooks, descendants and refs");

const strataOnly = probe({ layer: { strata: "TOOLTIP" }, combat: true });
check(strataOnly.result.ok && strataOnly.root?.level === 16 && strataOnly.root.strata === "TOOLTIP",
    "An unprotected tree can mount in combat and keep its local zIndex without an explicit level");

const clamped = probe({ layer: { strata: "DIALOG", level: 9999 } });
check(clamped.result.ok && clamped.root?.level === 9999 && clamped.child?.level === 10000
    && !clamped.calls.includes("child:read-level"),
    "Children can reach the frame-level cap and only the requested root layer is confirmed");

const invalid = probe({ layer: { strata: "DIALOG", level: 10001 } });
check(!invalid.result.ok && invalid.calls.length === 0, "An invalid layer fails before render or mutation");

const protectedParent = probe({ layer: { strata: "DIALOG" }, combat: true, protectedParent: true });
check(!protectedParent.result.ok && protectedParent.calls.includes("parent:protected")
    && protectedParent.calls.includes("scope:dispose") && protectedParent.root === undefined,
    "A protected parent in lockdown is refused before constructing the native root");

const unreadable = probe({ layer: { strata: "DIALOG" }, combat: "unreadable" });
check(!unreadable.result.ok && unreadable.root === undefined, "An unreadable lockdown state is refused before native creation");

const protectedRoot = probe({ layer: { strata: "DIALOG" }, combat: true, rootBehavior: "protected" });
check(!protectedRoot.result.ok && protectedRoot.calls.includes("root:hide") && !protectedRoot.calls.includes("root:strata:DIALOG"),
    "Cleanup attempts to hide a protected native root before any layer write in combat");

const nativeError = probe({ layer: { strata: "DIALOG", level: 40 }, rootBehavior: "throw-strata" });
check(!nativeError.result.ok && nativeError.calls.includes("scope:dispose") && nativeError.calls.includes("root:hide")
    && !nativeError.calls.includes("root:hook") && !nativeError.calls.includes("root:ref") && nativeError.child === undefined,
    "A native setter error hides the root and disposes the scope before descendants or refs");

const rejected = probe({ layer: { strata: "DIALOG", level: 40 }, rootBehavior: "reject-level" });
check(!rejected.result.ok && rejected.result.reason.includes("did not confirm the native root level")
    && rejected.calls.includes("root:hide") && !rejected.calls.includes("root:ref") && rejected.child === undefined,
    "A mismatched root level readback fails and retires the root");

if (layered.result.ok) layered.result.value.dispose();
check(layered.calls.includes("child:clear") && layered.calls.includes("root:clear"),
    "Disposing a successful layered mount clears existing native refs");

function checkButtonChildren(mode: "styled" | "custom" | "unstyled") {
    const host = new FakeFrame("host", [], 10);
    const regions: { button?: FakeFrame; childParent?: FakeFrame; template?: string } = {};
    let factoryCalls = 0;
    native.CreateFrame = (kind, _name, parent, template) => {
        const frame = new FakeFrame(kind, [], parent.level + 1);
        if (kind === "Button") {
            regions.button = frame;
            regions.template = template;
        }
        if (parent === regions.button) regions.childParent = parent;
        return frame;
    };
    const runtime = createRuntime(() => () => {}, undefined, protect);
    let childMounted = false;
    let childReleased = false;
    const view = mountNative(host as unknown as FrameParent, runtime, () =>
        createElement("div", undefined, createElement("button", { value: "Settings", unstyled: mode === "unstyled" },
            createElement("div", {
                ref: child => {
                    if (child === undefined) childReleased = true;
                    else childMounted = true;
                },
            }))), mode === "styled" ? undefined : {
        createButton: () => {
            factoryCalls++;
            const button = new FakeFrame("custom", [], 12);
            regions.button = button;
            return button as unknown as Button;
        },
    });
    check(view.ok && childMounted && regions.childParent === regions.button,
        mode + " button mounts its JSX child on the native parent");
    check(factoryCalls === (mode === "custom" ? 1 : 0),
        mode + " button uses the correct factory");
    check(regions.template === (mode === "styled" ? "UIPanelButtonTemplate" : undefined),
        mode + " button keeps its native template");
    check(regions.button?.text === (mode === "unstyled" ? undefined : "Settings"),
        mode + " button preserves its label behavior");
    if (view.ok) view.value.dispose();
    check(childReleased, mode + " button releases child refs");
}

checkButtonChildren("styled");
checkButtonChildren("custom");
checkButtonChildren("unstyled");

function checkAttachments() {
    const runtime = createRuntime(() => () => {}, undefined, protect);
    const addon = runtime.scope();
    const owner = addon.fork();
    const parent = new FakeFrame("parent", [], 10) as unknown as FrameParent;
    native.CreateFrame = (kind, _name, host) => new FakeFrame(kind, [], host.level + 1);
    native.InCombatLockdown = () => false;
    let cleared = 0;
    function render(this: void, lifetime: Lifetime) {
        lifetime.onDispose(() => { cleared++; });
        return createElement("div", {});
    }
    check(!attachView(owner, parent, render).ok, "Attachments require the installed UI host");
    installAppUi(runtime, addon, {} as EventApi, {});
    const reusable = withReactiveScope(owner, () => useAttachedView(() => createElement("div", {})));
    if (!reusable.ok) return error(reusable.reason);
    const open = reusable.value;
    const one = open(parent);
    const again = open(parent);
    const two = open(new FakeFrame("second", [], 10) as unknown as FrameParent);
    check(one.ok && again.ok && two.ok && one.value === again.value && one.value !== two.value, "Reuse until the native host changes");
    const first = attachView(owner, parent, render);
    if (!first.ok) return error(first.reason);
    first.value.dispose();
    first.value.dispose();
    check(cleared === 1 && !first.value.lifetime.isActive(), "Recycling releases one view");
    check(attachView(owner, parent, render).ok && attachView("addon", parent, render).ok, "Mount both owners");
    owner.dispose();
    check(!open(parent).ok, "Late trainer events cannot reopen a released attachment");
    check(cleared === 2 && !attachView(owner, parent, render).ok, "Module release leaves deferred stock rails alive");
    addon.dispose();
    check(cleared === 3, "Addon release cleans up the remaining rail");
}
checkAttachments();
print("Native root layers and button children passed");
