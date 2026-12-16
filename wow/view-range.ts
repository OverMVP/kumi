import type { Binding, Element, RuntimeScope, TransitionOptions } from "../src";
import { isBindingRef } from "../src/bindings";
import { runUntracked } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
import { type StyleEnvironment } from "../src/style-variables";
import { type FrameMap } from "./frames";
import { type ReadCssStyle } from "./css-style";
import { bindElementEvents } from "./element-events";
import { isSecret, reveal } from "./native";
import { hookScript, hookSecureMethod } from "./native-hooks";
import { readLayoutValue, type NativeLayoutGroup } from "./layout-view";
import { finishViewNode, mountViewNode, type LogicalGroup } from "./view-nodes";
import { createNativePaintState } from "./state-paint";
import {
    bindFramePaint, hideStockControlArt, placeFrame, interactiveControlPaint, bindSkinCaption,
    bindControlPaint,
} from "./view-bindings";
import { type RangeArtMount, type Frame, type MountOptions, type ManualControlBindings } from "./view";

function readSliderValue<T extends number | boolean>(binding: Binding<T>): Result<T | undefined> {
    if (isSecret(binding)) return ok(undefined);
    if (!isBindingRef(binding)) return ok(binding as T);
    const value = binding.value;
    if (isSecret(value)) return ok(undefined);
    if (typeof value !== "object") return ok(value);
    return value.ok ? ok(reveal(value.value)) : value;
}

export function mountRange(slider: FrameMap["Slider"], mountRangeArtView: RangeArtMount, parent: Frame, node: Element<"range">, scope: RuntimeScope, options: MountOptions, group: LogicalGroup,
    motion: TransitionOptions | undefined, flow: NativeLayoutGroup | undefined, environment: StyleEnvironment | undefined,
    liveStyle: ReadCssStyle | undefined, manualControl: ManualControlBindings | undefined) {
    const rangeSkin = options.rangeSkin;
    const { value, disabled, label, hideLabel, min, max, step = 1, onChange, onCommit, onCancel } = node.props;
    slider.SetOrientation("HORIZONTAL");
    slider.SetValueStep(step);
    slider.SetObeyStepOnDrag(true);
    const caption = hideLabel ? undefined : slider.CreateFontString(undefined, "OVERLAY", "GameFontNormal");
    if (caption !== undefined) {
        caption.SetPoint("BOTTOM", slider, "TOP", 0, 4);
        caption.SetText(label);
    }
    let current = 0;
    let minimum: number | undefined;
    let maximum: number | undefined;
    let rangeDisabled = false;
    let syncArt: (() => void) | undefined;
    let applying = false;
    let disabledByBinding = true;
    let previouslyEnabled: boolean | undefined;
    let changedByPointer = false;
    function cancelAdjustment(this: void) {
        if (!changedByPointer) return;
        changedByPointer = false;
        onCancel?.();
    }
    const paint = createNativePaintState(node.props.style, environment);
    function applyEnabled(this: void, next: boolean) {
        const enabled = !next && !rangeDisabled && onChange !== undefined;
        if (enabled === previouslyEnabled) return;
        previouslyEnabled = enabled;
        slider.SetEnabled(enabled);
        if (!enabled) cancelAdjustment();
        paint?.set("disabled", !enabled);
    }
    const failure = placeFrame(slider, parent, node.props, scope, motion, false, flow, paint);
    if (failure) return failure;
    const binding = scope.watchEffect(() => {
        const low = readLayoutValue(min);
        if (!low.ok) return low;
        const high = readLayoutValue(max);
        if (!high.ok) return high;
        const { value: from } = low;
        const { value: to } = high;
        if (from === undefined || to === undefined || isSecret(from) || isSecret(to)
            || !Number.isFinite(from) || !Number.isFinite(to) || to < from) return fail("Invalid slider range");
        const requested = readSliderValue(value);
        if (!requested.ok) return requested;
        const locked = readSliderValue(disabled ?? false);
        if (!locked.ok) return locked;
        const boundsChanged = minimum !== from || maximum !== to;
        const next = requested.value;
        const visible = Math.max(from, Math.min(to, next !== undefined && Number.isFinite(next) ? next : current));
        const applied = runUntracked(() => {
            applying = true;
            if (boundsChanged) {
                if (minimum !== undefined) cancelAdjustment();
                minimum = from;
                maximum = to;
                rangeDisabled = from === to;
                slider.SetMinMaxValues(from, rangeDisabled ? from + step : to);
            }
            if (boundsChanged || visible !== current) {
                slider.SetValue(visible, false);
                current = reveal(slider.GetValue()) ?? from;
                syncArt?.();
            }
            disabledByBinding = locked.value ?? disabledByBinding;
            applyEnabled(disabledByBinding);
        }, scope.protect);
        applying = false;
        if (!applied.ok) return applied;
    });
    if (!binding.ok) return binding;
    if (rangeSkin !== undefined) hideStockControlArt(slider, caption);
    if (caption !== undefined) options.range?.(slider, caption, node.props, scope);
    if (onCommit !== undefined || onCancel !== undefined) {
        const hidden = hookScript(slider, "OnHide", cancelAdjustment, scope);
        if (!hidden.ok) return hidden;
    }
    if (onCommit !== undefined) {
        const complete = hookScript(slider, "OnMouseUp", (_slider, button) => {
            if (reveal(button) !== "LeftButton" || !changedByPointer) return;
            changedByPointer = false;
            onCommit();
        }, scope);
        if (!complete.ok) return complete;
    }
    if (onChange !== undefined) {
        slider.SetScript("OnValueChanged", (_, raw, userInput) => {
            if (applying || !userInput || !scope.isActive() || reveal(slider.IsEnabled()) !== true) return;
            const next = reveal(raw);
            if (next === undefined || next === current) return;
            slider.SetValue(current, false);
            changedByPointer = onCommit !== undefined || onCancel !== undefined;
            onChange(next);
        });
        scope.onDispose(() => slider.SetScript("OnValueChanged", undefined));
    }
    const logical = mountViewNode(scope, group, "range", slider, node.props);
    if (rangeSkin !== undefined) {
        const backdrop = slider as unknown as { SetBackdrop?(this: object, info?: unknown): void };
        backdrop.SetBackdrop?.(undefined);
        const eventPaint = interactiveControlPaint(paint, manualControl?.flush);
        if (eventPaint?.needs("disabled") === true) {
            const hooked = hookSecureMethod(slider, "SetEnabled", native => {
                const enabled = reveal(native.IsEnabled());
                if (enabled !== undefined) eventPaint.set("disabled", !enabled);
            }, scope);
            if (!hooked.ok) return hooked;
        }
        const captionFailure = caption === undefined || options.rangeSkin === undefined ? undefined : bindSkinCaption(caption, label, options.rangeSkin.caption, scope, options, environment);
        if (captionFailure !== undefined) return captionFailure;
        const art = mountRangeArtView(slider, rangeSkin.thumbSize, rangeSkin.render, scope, options, logical, environment);
        if (!art.ok) return art;
        syncArt = art.value.sync;
        return bindFramePaint(slider, node.props.style, paint, scope, options, motion, environment, liveStyle)
            ?? bindElementEvents(slider, {}, scope, options.newEventScope, options.elementEvents, undefined, false,
                logical, eventPaint, true)
            ?? art.value.installThumb(true)
            ?? finishViewNode(scope, logical, node.props.nodeRef);
    }
    return bindControlPaint(slider, node.props.style, paint, scope, options, motion, environment, liveStyle, paint?.usesColor !== true || caption === undefined
        ? undefined : { read: () => caption.GetTextColor(), write: (r, g, b, a) => caption.SetTextColor(r, g, b, a) })
        ?? finishViewNode(scope, logical, node.props.nodeRef);
}
