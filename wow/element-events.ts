import type { ElementEvents, ElementTooltip, MouseButton } from "../src/elements";
import { ownedArray, ownedSet, type OwnedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import type { StyleState } from "../src/style-states";
import { readClickEvent, readMouseButton } from "./element-click";
import type { ElementEventCoordinator } from "./element-event-coordinator";
import type { Button, CommonScripts, Frame } from "./frames";
import { hookButtonClick, hookScript } from "./native-hooks";
import { api, isSecret, reveal } from "./native";
import { createPointerClickGate } from "./pointer-click";
import { createProtectedLayoutUpdate } from "./protected-layout";
import { protect } from "./protect";
import { hitViewNode, type LogicalNode } from "./view-nodes";

export interface ElementTooltipPort {
    open(this: void, anchor: Frame, tooltip: ElementTooltip, scope: RuntimeScope): Result<Cancel>;
}

export interface NativeElementEventHost {
    coordinator?: ElementEventCoordinator;
    tooltip?: ElementTooltipPort;
}

export interface ElementStyleInput {
    needs(this: void, state: StyleState): boolean;
    set(this: void, state: StyleState, active: boolean): void;
}

type ElementInput = ElementEvents & { clickMaxDuration?: number; onShow?(this: void): void; onHide?(this: void): void };
type HitRegion = Pick<Frame, "IsVisible" | "IsMouseOver" | "IsForbidden">;
type HitCandidate = Partial<HitRegion> & { mouseHit?(this: object): boolean | undefined; value?: HitCandidate };
type ScopeFactory = (this: void) => RuntimeScope;

export function hasElementInput(this: void, input: ElementInput) {
    return input.onClick !== undefined || input.onPointerEnter !== undefined || input.onPointerLeave !== undefined
        || input.onShow !== undefined || input.onHide !== undefined || input.onClickOutside !== undefined
        || input.onDismiss !== undefined || input.ignoreOutside === true || input.tooltip !== undefined
        || input.propagateClicks === false || input.propagateMotion === false;
}

function targetHit(this: void, raw: unknown): boolean | undefined {
    if (isSecret(raw)) return;
    const candidate = raw as HitCandidate | undefined;
    if (candidate === undefined) return false;
    const region = typeof candidate.IsVisible === "function" || typeof candidate.mouseHit === "function" ? candidate : candidate.value;
    if (isSecret(region)) return;
    if (region === undefined) return false;
    if (typeof region.mouseHit === "function") return region.mouseHit();
    if (typeof region.IsForbidden === "function" && reveal(region.IsForbidden()) !== false) return;
    const visible = reveal(region.IsVisible?.());
    if (visible !== true) return visible;
    return reveal(region.IsMouseOver?.());
}

function hit(this: void, frame: Frame, targets?: ElementEvents["inside"], logical?: LogicalNode) {
    const main = logical === undefined ? targetHit(frame) : hitViewNode(logical);
    if (main === true || targets === undefined) return main;
    let known = main !== undefined;
    for (const target of targets as OwnedReadonlyArray<(typeof targets)[number]>) {
        const outside = protect(() => targetHit(target));
        if (outside.ok && outside.value === true) return true;
        if (!outside.ok || outside.value === undefined) known = false;
    }
    return known ? false : undefined;
}

function installScript<Script>(read: (this: void) => Script | undefined, write: (this: void, value?: Script) => void,
    hook: (this: void, callback: Script) => Result<Cancel>, callback: Script, hookOnly: boolean, restorers: OwnedArray<Cancel>) {
    if (hookOnly || read() !== undefined) {
        const registered = hook(callback);
        if (!registered.ok) return registered;
        restorers.push(registered.value);
        return;
    }
    restorers.push(() => { if (read() === callback) write(); });
    write(callback);
}

function changeInputFlag(read: (this: void) => boolean | undefined, write: (this: void, state: boolean) => void,
    state: boolean, restorers: OwnedArray<Cancel>) {
    const previous = read();
    if (previous === state) return;
    if (previous !== undefined) restorers.push(() => { if (read() === state) write(previous); });
    write(state);
}

function canChange(frame: Frame) {
    if (typeof frame.IsForbidden === "function" && reveal(frame.IsForbidden()) !== false) return false;
    return typeof frame.IsAnchoringSecret !== "function" || reveal(frame.IsAnchoringSecret()) === false;
}

function protectedFrame(frame: Frame) {
    if (typeof frame.IsProtected !== "function") return true;
    const [state] = frame.IsProtected();
    return reveal(state) !== false;
}

export function bindElementEvents(this: void, frame: Frame, input: ElementInput, owner: RuntimeScope, newScope: ScopeFactory,
    host?: NativeElementEventHost, button?: Button, borrowed = false, logical?: LogicalNode,
    style?: ElementStyleInput, preserveNativeClicks = false): Failure | undefined {
    const hover = style?.needs("hover") === true;
    const activeStyle = style?.needs("active") === true;
    const disabledStyle = style?.needs("disabled") === true ? button : undefined;
    if (!hasElementInput(input) && !hover && !activeStyle && disabledStyle === undefined) return;
    if (!canChange(frame)) return fail("Element input target is inaccessible or restricted");
    if (input.tooltip !== undefined && host?.tooltip === undefined) return fail("Element tooltip requires the host tooltip port");
    const clickMaxDuration = input.clickMaxDuration;
    if (clickMaxDuration !== undefined && (!Number.isFinite(clickMaxDuration) || clickMaxDuration <= 0)) {
        return fail("Button clickMaxDuration must be a positive number of seconds");
    }
    const gate = button !== undefined && input.onClick !== undefined && clickMaxDuration !== undefined
        ? createPointerClickGate(clickMaxDuration) : undefined;
    const outside = input.onClickOutside !== undefined || input.onDismiss !== undefined || input.ignoreOutside === true;
    const coordinator = host?.coordinator;
    if (outside && coordinator === undefined) return fail("Outside dismissal requires the shared element event coordinator");

    const registered = outside ? coordinator?.watch(owner, {
        hit: () => hit(frame, input.inside, logical),
        onClickOutside: input.onClickOutside,
        onDismiss: input.onDismiss,
        layerKind: input.layerKind,
        dismissOn: input.dismissOn,
        ignoreOutside: input.ignoreOutside,
    }) : undefined;
    if (registered?.ok === false) return registered;
    const lease = registered?.value;

    const restorers = ownedArray<Cancel>();
    const motion = hover || activeStyle || input.onPointerEnter !== undefined || input.onPointerLeave !== undefined || input.tooltip !== undefined;
    const pressed = activeStyle || gate !== undefined || (button === undefined && input.onClick !== undefined) ? ownedSet<MouseButton>() : undefined;
    const observesVisibility = pressed !== undefined || outside || input.onShow !== undefined || input.onHide !== undefined
        || input.tooltip !== undefined || hover;
    let hoveredTip: Cancel | undefined;
    let visible = false;
    let active = true;
    let ownCleanup: RuntimeScope | undefined;
    let deferred: { readonly scope: RuntimeScope; readonly request: (this: void) => Result<void> } | undefined;

    function live() { return active && owner.isActive(); }

    function report(result: Result<unknown> | undefined) {
        if (result?.ok === false) api.geterrorhandler()(result.reason);
    }

    function closeTip() {
        const close = hoveredTip;
        hoveredTip = undefined;
        close?.();
    }

    function synchronize(notify: boolean) {
        if (!live()) return;
        const visibleValue = typeof frame.IsVisible === "function" ? reveal(frame.IsVisible()) : reveal(frame.IsShown());
        const shown = visibleValue === true;
        if (!shown) {
            gate?.clear();
            if (pressed !== undefined) pressed.clear();
            if (activeStyle) style?.set("active", false);
            if (hover) style?.set("hover", false);
        }
        if (shown === visible) return;
        visible = shown;
        const synchronized = lease?.setShown(shown);
        if (!notify && synchronized?.ok === false) return synchronized;
        report(synchronized);
        if (shown) {
            if (hover) style?.set("hover", reveal(frame.IsMouseOver()) === true);
            if (notify) input.onShow?.();
        } else {
            closeTip();
            if (notify) input.onHide?.();
        }
    }

    function enter() {
        if (hover) style?.set("hover", true);
        if (activeStyle) style?.set("active", pressed !== undefined && pressed.size > 0);
        input.onPointerEnter?.();
        if (!live() || !visible || input.tooltip === undefined || host?.tooltip === undefined) return;
        closeTip();
        const opened = host.tooltip.open(frame, input.tooltip, owner);
        if (opened.ok) hoveredTip = opened.value;
        else report(opened);
    }

    function restore() {
        let failure: Failure | undefined;
        for (let index = restorers.length - 1; index >= 0; index--) {
            const restored = protect(restorers[index]);
            if (!restored.ok && failure === undefined) failure = restored;
        }
        restorers.length = 0;
        const temporary = ownCleanup;
        ownCleanup = undefined;
        deferred = undefined;
        temporary?.dispose();
        return failure;
    }

    function install() {
        if (!canChange(frame)) return fail("Element input target became inaccessible or restricted");
        const hookOnly = borrowed || protectedFrame(frame);
        function listen<Script extends keyof CommonScripts>(script: Script,
            callback: (this: void, self: Frame, ...args: CommonScripts[Script]) => void) {
            return installScript(() => frame.GetScript?.(script), value => frame.SetScript(script, value),
                handler => hookScript(frame, script, handler, owner), callback, hookOnly, restorers);
        }

        if (disabledStyle !== undefined) {
            function watchEnabled(native: Button, script: "OnEnable" | "OnDisable", disabled: boolean) {
                return installScript(() => native.GetScript?.(script), value => native.SetScript(script, value),
                    handler => hookScript(native, script, handler, owner),
                    () => { if (live()) style?.set("disabled", disabled); }, hookOnly, restorers);
            }
            const failure = watchEnabled(disabledStyle, "OnEnable", false) ?? watchEnabled(disabledStyle, "OnDisable", true);
            if (failure !== undefined) return failure;
        }

        if (input.onClick !== undefined && button !== undefined) {
            const click = input.onClick;
            const failure = installScript(() => button.GetScript?.("OnClick"), value => button.SetScript("OnClick", value),
                handler => hookButtonClick(button, handler, owner), (_self, raw) => {
                    if (!live() || isSecret(raw)) return;
                    const event = readClickEvent(raw === undefined ? "LeftButton" : raw);
                    if (event !== undefined && (gate === undefined || gate.accept(event.button))) click(event);
                }, hookOnly, restorers);
            if (failure !== undefined) return failure;
        }
        if (pressed !== undefined) {
            const failure = listen("OnMouseDown", (_self, raw) => {
                if (!live() || reveal(frame.IsMouseOver()) !== true) return;
                const key = readMouseButton(raw);
                if (key === undefined) return;
                gate?.press(key);
                pressed.add(key);
                if (activeStyle) style?.set("active", true);
            }) ?? listen("OnDragStart", () => {
                if (!live()) return;
                gate?.drag();
                pressed.clear();
                if (activeStyle) style?.set("active", false);
            }) ?? listen("OnMouseUp", (_self, raw) => {
                if (!live()) return;
                const key = readMouseButton(raw);
                if (key === undefined) return;
                gate?.release(key);
                if (!pressed.delete(key)) return;
                const over = reveal(frame.IsMouseOver()) === true;
                if (activeStyle) style?.set("active", over && pressed.size > 0);
                if (button !== undefined || input.onClick === undefined || !over || reveal(frame.IsDragging?.()) === true) return;
                const event = readClickEvent(key);
                if (event !== undefined) input.onClick(event);
            });
            if (failure !== undefined) return failure;
        }
        if (motion) {
            const failure = listen("OnEnter", () => { if (live()) enter(); })
                ?? listen("OnLeave", () => {
                    if (!live()) return;
                    closeTip();
                    if (hover) style?.set("hover", false);
                    if (activeStyle) style?.set("active", false);
                    input.onPointerLeave?.();
                });
            if (failure !== undefined) return failure;
        }
        if (observesVisibility) {
            const failure = listen("OnShow", () => { synchronize(true); })
                ?? listen("OnHide", () => { synchronize(true); }) ?? synchronize(false);
            if (failure !== undefined) return failure;
        }
        const click = input.onClick !== undefined || activeStyle || input.propagateClicks === false;
        if (!preserveNativeClicks && (click || motion) && typeof frame.SetMouseClickEnabled === "function") {
            const nativeClick = frame.GetScript?.("OnMouseDown") !== undefined || frame.GetScript?.("OnMouseUp") !== undefined
                || frame.GetScript?.("OnDragStart") !== undefined || button?.GetScript?.("OnClick") !== undefined;
            if (click || !nativeClick) {
                changeInputFlag(() => reveal(frame.IsMouseClickEnabled?.()), state => frame.SetMouseClickEnabled(state), click, restorers);
            }
        }
        if (motion || input.propagateMotion === false) {
            if (typeof frame.SetMouseMotionEnabled === "function") {
                changeInputFlag(() => reveal(frame.IsMouseMotionEnabled?.()), state => frame.SetMouseMotionEnabled(state), true, restorers);
            }
            if (input.propagateMotion !== undefined && typeof frame.SetPropagateMouseMotion === "function") {
                changeInputFlag(() => reveal(frame.CanPropagateMouseMotion?.()), state => frame.SetPropagateMouseMotion(state),
                    input.propagateMotion, restorers);
            }
        }
        let propagate = input.propagateClicks;
        if (!preserveNativeClicks && propagate === undefined && activeStyle && input.onClick === undefined
            && button === undefined && !borrowed) propagate = true;
        if (click && propagate !== undefined && typeof frame.SetPropagateMouseClicks === "function") {
            changeInputFlag(() => reveal(frame.CanPropagateMouseClicks?.()), state => frame.SetPropagateMouseClicks(state),
                propagate, restorers);
        }
    }

    function update() {
        if (!live()) return restore();
        const configured = protect(install);
        const failure = configured.ok ? configured.value : configured;
        if (failure === undefined) return;
        active = false;
        closeTip();
        lease?.cancel();
        report(restore());
        return failure;
    }

    function reconcile(): Result<void> {
        if (protectedFrame(frame)) {
            if (deferred === undefined || !deferred.scope.isActive()) {
                const hostScope = coordinator?.scope;
                const lifetime = hostScope?.isActive() === true ? hostScope : (ownCleanup = newScope());
                const queue = createProtectedLayoutUpdate(update, { scope: lifetime, label: "Element input scripts" });
                if (!queue.ok) {
                    ownCleanup?.dispose();
                    ownCleanup = undefined;
                    return queue;
                }
                deferred = { scope: lifetime, request: queue.value.request };
            }
            return deferred.request();
        }
        const configured = protect(update);
        return configured.ok ? configured.value ?? ok(undefined) : configured;
    }

    const cleanup = owner.onDispose(() => {
        active = false;
        closeTip();
        lease?.cancel();
        if (restorers.length === 0) {
            report(restore());
            return;
        }
        report(deferred?.scope.isActive() === true ? deferred.request() : reconcile());
    });
    if (!cleanup.ok) return cleanup;
    const result = reconcile();
    return result.ok ? undefined : result;
}
