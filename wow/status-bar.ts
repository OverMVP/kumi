import type { Binding, Element, RuntimeScope, StatusBarValue } from "../src";
import type { Failure } from "../src/result";
import type { StatusBar } from "./frames";
import { api } from "./native";

type StatusBarProps = Element<"statusbar">["props"];
type NativeValue = Parameters<StatusBar["SetValue"]>[0];

/** Box a WoW number so application refs can publish it without comparing the number. */
export function statusBarValue(this: void, value: NativeValue): StatusBarValue {
    return { nativeValue: value } as StatusBarValue;
}

function readBinding(binding: Binding<number>): number | Failure;
function readBinding(binding: Binding<StatusBarValue>): StatusBarValue | Failure;
function readBinding(binding: Binding<StatusBarValue>): StatusBarValue | Failure {
    if (typeof binding === "number" || "nativeValue" in binding) return binding;
    const value = binding.value;
    if (typeof value === "object" && "ok" in value) return value.ok ? value.value : value;
    return value;
}

function unwrap(value: StatusBarValue): NativeValue {
    return typeof value === "number" ? value : value.nativeValue as NativeValue;
}

export interface StatusBarWriterOptions {
    readonly smooth?: boolean;
    readonly smoothRange?: boolean;
    reduceMotion?(this: void): boolean;
}

/** Apply one native range and value update to an owned status bar. Keep reactive range bindings off this bar. */
export function createStatusBarWriter(this: void, bar: StatusBar, { smooth, smoothRange, reduceMotion }: StatusBarWriterOptions = {}) {
    const nativeInterpolation = smooth === true ? api.Enum?.StatusBarInterpolation?.ExponentialEaseOut : undefined;
    let previousMin: StatusBarValue | undefined;
    let previousMax: StatusBarValue | undefined;
    let previousValue: StatusBarValue | undefined;
    let previousKey: number | undefined;
    let wasSmoothing = false;
    return (min: StatusBarValue, max: StatusBarValue, value: StatusBarValue, resetKey = 0) => {
        // Compare only readable bounds and wrapper identities. Native setters consume the payloads.
        const boundsChanged = previousMin !== min || previousMax !== max;
        const canSmooth = nativeInterpolation !== undefined && reduceMotion?.() !== true;
        const keyChanged = previousKey !== resetKey;
        const interpolate = canSmooth && !keyChanged && (!boundsChanged || smoothRange === true);
        const snapRange = smoothRange === true && wasSmoothing && (keyChanged || !canSmooth);
        if (boundsChanged || snapRange) {
            if (interpolate) bar.SetMinMaxValues(unwrap(min), unwrap(max), nativeInterpolation);
            else bar.SetMinMaxValues(unwrap(min), unwrap(max));
        }
        if (boundsChanged || keyChanged || previousValue !== value || (wasSmoothing && !canSmooth)) {
            if (interpolate) bar.SetValue(unwrap(value), nativeInterpolation);
            else {
                bar.SetValue(unwrap(value));
                if (wasSmoothing) bar.SetToTargetValue?.();
            }
            wasSmoothing = interpolate;
        }
        previousMin = min;
        previousMax = max;
        previousValue = value;
        previousKey = resetKey;
    };
}

export function bindStatusBar(this: void, scope: RuntimeScope, bar: StatusBar,
    { min, max, value, orientation, smooth, smoothRange, resetKey = 0 }: StatusBarProps, reduceMotion?: (this: void) => boolean): Failure | undefined {
    const paint = createStatusBarWriter(bar, { smooth, smoothRange, reduceMotion });
    let previousOrientation: "HORIZONTAL" | "VERTICAL" = "HORIZONTAL";
    const subscription = scope.watchEffect(() => {
        const nextMin = readBinding(min);
        const nextMax = readBinding(max);
        const nextValue = readBinding(value);
        const nextKey = readBinding(resetKey);
        if (typeof nextMin !== "number" && "ok" in nextMin) return nextMin;
        if (typeof nextMax !== "number" && "ok" in nextMax) return nextMax;
        if (typeof nextValue !== "number" && "ok" in nextValue) return nextValue;
        if (typeof nextKey !== "number") return nextKey;
        if (orientation !== undefined) {
            const next = typeof orientation === "string" ? orientation : orientation.value;
            if (typeof next !== "string" && !next.ok) return next;
            const direction = typeof next === "string" ? next : next.value;
            if (direction !== previousOrientation) {
                bar.SetOrientation(direction);
                previousOrientation = direction;
            }
        }

        paint(nextMin, nextMax, nextValue, nextKey);
    }, "Status bar");
    return subscription.ok ? undefined : subscription;
}
