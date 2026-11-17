import type { ElementEvents, ElementTooltip } from "../src/elements";
import { fail, ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import { readClickEvent } from "./element-click";
import type { ElementEventCoordinator } from "./element-event-coordinator";
import type { Button, Frame } from "./frames";
import { api, isSecret, reveal } from "./native";
import { createProtectedLayoutUpdate } from "./protected-layout";
import { protect } from "./protect";

export interface ElementTooltipPort {
    open(this: void, anchor: Frame, tooltip: ElementTooltip, scope: RuntimeScope): Result<Cancel>;
}

export interface NativeElementEventHost {
    coordinator?: ElementEventCoordinator;
    tooltip?: ElementTooltipPort;
}

type ElementInput = ElementEvents & { onShow?(this: void): void; onHide?(this: void): void };
type HitRegion = Pick<Frame, "IsVisible" | "IsMouseOver" | "IsForbidden">;
type ScopeFactory = (this: void) => RuntimeScope;

export function hasElementInput(this: void, input: ElementInput) {
    return input.onClick !== undefined || input.onPointerEnter !== undefined || input.onPointerLeave !== undefined
        || input.onShow !== undefined || input.onHide !== undefined || input.onClickOutside !== undefined
        || input.onDismiss !== undefined || input.tooltip !== undefined;
}

function targetHit(this: void, raw: unknown): boolean | undefined {
    if (isSecret(raw)) return;
    const candidate = raw as (Partial<HitRegion> & { value?: HitRegion }) | undefined;
    if (candidate === undefined) return false;
    const region = typeof candidate.IsVisible === "function" ? candidate : candidate.value;
    if (isSecret(region)) return;
    if (region === undefined) return false;
    if (typeof region.IsForbidden === "function" && reveal(region.IsForbidden()) !== false) return;
    const visible = reveal(region.IsVisible?.());
    if (visible !== true) return visible;
    return reveal(region.IsMouseOver?.());
}

function hit(this: void, frame: Frame, targets?: ElementEvents["inside"]) {
    const main = targetHit(frame);
    if (main === true || targets === undefined) return main;
    let known = main !== undefined;
    for (const target of targets) {
        const outside = protect(() => targetHit(target));
        if (outside.ok && outside.value === true) return true;
        if (!outside.ok || outside.value === undefined) known = false;
    }
    return known ? false : undefined;
}

function overrideScript<Script>(read: (this: void) => Script | undefined, write: (this: void, value?: Script) => void,
    wrap: (this: void, previous?: Script) => Script, restorers: Cancel[]) {
    const previous = read();
    const installed = wrap(previous);
    restorers.push(() => { if (read() === installed) write(previous); });
    write(installed);
}

function changeInputFlag(read: (this: void) => boolean | undefined, write: (this: void, state: boolean) => void,
    state: boolean, restorers: Cancel[]) {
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
    host?: NativeElementEventHost, button?: Button): Failure | undefined {
    if (!hasElementInput(input)) return;
    if (!canChange(frame)) return fail("Element input target is inaccessible or restricted");
    if (input.tooltip !== undefined && host?.tooltip === undefined) return fail("Element tooltip requires the host tooltip port");
    const outside = input.onClickOutside !== undefined || input.onDismiss !== undefined;
    const coordinator = host?.coordinator;
    if (outside && coordinator === undefined) return fail("Outside dismissal requires the shared element event coordinator");

    const registered = outside ? coordinator?.watch(owner, {
        hit: () => hit(frame, input.inside),
        onClickOutside: input.onClickOutside,
        onDismiss: input.onDismiss,
        layerKind: input.layerKind,
        dismissOn: input.dismissOn,
    }) : undefined;
    if (registered?.ok === false) return registered;
    const lease = registered?.value;

    const restorers: Cancel[] = [];
    const motion = input.onPointerEnter !== undefined || input.onPointerLeave !== undefined || input.tooltip !== undefined;
    const observesVisibility = outside || input.onShow !== undefined || input.onHide !== undefined || input.tooltip !== undefined;
    let hoveredTip: Cancel | undefined;
    let visible = false;
    let active = true;
    let ownCleanup: RuntimeScope | undefined;
    let request: ((this: void) => Result<void>) | undefined;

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
        if (shown === visible) return;
        visible = shown;
        const synchronized = lease?.setShown(shown);
        if (!notify && synchronized?.ok === false) return synchronized;
        report(synchronized);
        if (shown) {
            if (notify) input.onShow?.();
        } else {
            closeTip();
            if (notify) input.onHide?.();
        }
    }

    function enter() {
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
        request = undefined;
        temporary?.dispose();
        return failure;
    }

    function install() {
        if (!canChange(frame)) return fail("Element input target became inaccessible or restricted");
        if (input.onClick !== undefined) {
            const click = input.onClick;
            if (button !== undefined) {
                overrideScript(() => button.GetScript?.("OnClick"), value => button.SetScript("OnClick", value),
                    previous => (self, raw, down) => {
                        previous?.(self, raw, down);
                        if (!live() || isSecret(raw)) return;
                        const event = readClickEvent(raw === undefined ? "LeftButton" : raw);
                        if (event !== undefined) click(event);
                    }, restorers);
            } else {
                overrideScript(() => frame.GetScript?.("OnMouseUp"), value => frame.SetScript("OnMouseUp", value),
                    previous => (self, raw) => {
                        previous?.(self, raw);
                        if (!live()) return;
                        const event = readClickEvent(raw);
                        if (event !== undefined) click(event);
                    }, restorers);
            }
        }
        if (motion) {
            overrideScript(() => frame.GetScript?.("OnEnter"), value => frame.SetScript("OnEnter", value),
                previous => (self, moving) => {
                    previous?.(self, moving);
                    if (live()) enter();
                }, restorers);
            overrideScript(() => frame.GetScript?.("OnLeave"), value => frame.SetScript("OnLeave", value),
                previous => (self, moving) => {
                    previous?.(self, moving);
                    if (!live()) return;
                    closeTip();
                    input.onPointerLeave?.();
                }, restorers);
        }
        if (observesVisibility) {
            overrideScript(() => frame.GetScript?.("OnShow"), value => frame.SetScript("OnShow", value),
                previous => self => { previous?.(self); synchronize(true); }, restorers);
            overrideScript(() => frame.GetScript?.("OnHide"), value => frame.SetScript("OnHide", value),
                previous => self => { previous?.(self); synchronize(true); }, restorers);
            const failure = synchronize(false);
            if (failure !== undefined) return failure;
        }
        const click = input.onClick !== undefined;
        if ((click || motion) && typeof frame.SetMouseClickEnabled === "function") {
            const nativeClick = frame.GetScript?.("OnMouseDown") !== undefined || frame.GetScript?.("OnMouseUp") !== undefined
                || frame.GetScript?.("OnDragStart") !== undefined || button?.GetScript?.("OnClick") !== undefined;
            if (click || !nativeClick) {
                changeInputFlag(() => reveal(frame.IsMouseClickEnabled?.()), state => frame.SetMouseClickEnabled(state), click, restorers);
            }
        }
        if (motion && typeof frame.SetMouseMotionEnabled === "function") {
            changeInputFlag(() => reveal(frame.IsMouseMotionEnabled?.()), state => frame.SetMouseMotionEnabled(state), true, restorers);
        }
        if (input.onClick !== undefined && input.propagateClicks !== undefined && typeof frame.SetPropagateMouseClicks === "function") {
            changeInputFlag(() => reveal(frame.CanPropagateMouseClicks?.()), state => frame.SetPropagateMouseClicks(state),
                input.propagateClicks, restorers);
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
            if (request === undefined) {
                const lifetime = coordinator?.scope ?? (ownCleanup = newScope());
                const queue = createProtectedLayoutUpdate(update, { scope: lifetime, label: "Element input scripts" });
                if (!queue.ok) { ownCleanup?.dispose(); return queue; }
                request = queue.value.request;
            }
            return request();
        }
        const configured = protect(update);
        return configured.ok ? configured.value ?? ok(undefined) : configured;
    }

    const cleanup = owner.onDispose(() => {
        active = false;
        closeTip();
        lease?.cancel();
        if (restorers.length === 0 && request === undefined) return;
        report(request?.() ?? reconcile());
    });
    if (!cleanup.ok) return cleanup;
    const result = reconcile();
    return result.ok ? undefined : result;
}
