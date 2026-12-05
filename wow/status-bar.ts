import type { Binding, Element, RuntimeScope, StatusBarValue } from "../src";
import { ok, type Failure, type Result } from "../src/result";
import type { StatusBar } from "./frames";
import { api } from "./native";

type StatusBarProps = Element<"statusbar">["props"];
type NativeValue = Parameters<StatusBar["SetValue"]>[0];

/** Box a WoW number so application refs can publish it without comparing the number. */
export function statusBarValue(this: void, value: NativeValue): StatusBarValue {
    return { nativeValue: value } as StatusBarValue;
}

function readBinding(binding: Binding<number>): Result<number>;
function readBinding(binding: Binding<StatusBarValue>): Result<StatusBarValue>;
function readBinding(binding: Binding<StatusBarValue>): Result<StatusBarValue> {
    if (typeof binding === "number" || "nativeValue" in binding) return ok(binding);
    const value = binding.value;
    return typeof value === "object" && "ok" in value ? value : ok(value);
}

function unwrap(value: StatusBarValue): NativeValue {
    return typeof value === "number" ? value : value.nativeValue as NativeValue;
}

export function bindStatusBar(this: void, scope: RuntimeScope, bar: StatusBar,
    { min, max, value, orientation, smooth, smoothRange, resetKey = 0 }: StatusBarProps, reduceMotion?: (this: void) => boolean): Failure | undefined {
    const nativeInterpolation = smooth === true ? api.Enum?.StatusBarInterpolation?.ExponentialEaseOut : undefined;
    let previousMin: StatusBarValue | undefined;
    let previousMax: StatusBarValue | undefined;
    let previousValue: StatusBarValue | undefined;
    let previousKey: number | undefined;
    let previousOrientation: "HORIZONTAL" | "VERTICAL" = "HORIZONTAL";
    let wasSmoothing = false;
    const subscription = scope.watchEffect(() => {
        const nextMin = readBinding(min);
        const nextMax = readBinding(max);
        const nextValue = readBinding(value);
        const nextKey = readBinding(resetKey);
        if (!nextMin.ok) return nextMin;
        if (!nextMax.ok) return nextMax;
        if (!nextValue.ok) return nextValue;
        if (!nextKey.ok) return nextKey;
        if (orientation !== undefined) {
            const next = typeof orientation === "string" ? orientation : orientation.value;
            if (typeof next !== "string" && !next.ok) return next;
            const direction = typeof next === "string" ? next : next.value;
            if (direction !== previousOrientation) {
                bar.SetOrientation(direction);
                previousOrientation = direction;
            }
        }

        // Compare only readable bounds and wrapper identities. Native setters consume the payloads.
        const boundsChanged = previousMin !== nextMin.value || previousMax !== nextMax.value;
        const canSmooth = nativeInterpolation !== undefined && reduceMotion?.() !== true;
        const keyChanged = previousKey !== nextKey.value;
        const interpolate = canSmooth && !keyChanged && (!boundsChanged || smoothRange === true);
        const snapRange = smoothRange === true && wasSmoothing && (keyChanged || !canSmooth);
        if (boundsChanged || snapRange) {
            if (interpolate) bar.SetMinMaxValues(unwrap(nextMin.value), unwrap(nextMax.value), nativeInterpolation);
            else bar.SetMinMaxValues(unwrap(nextMin.value), unwrap(nextMax.value));
        }
        if (boundsChanged || keyChanged || previousValue !== nextValue.value || (wasSmoothing && !canSmooth)) {
            if (interpolate) {
                bar.SetValue(unwrap(nextValue.value), nativeInterpolation);
            } else {
                bar.SetValue(unwrap(nextValue.value));
                if (wasSmoothing) bar.SetToTargetValue?.();
            }
            wasSmoothing = interpolate;
        }
        previousMin = nextMin.value;
        previousMax = nextMax.value;
        previousValue = nextValue.value;
        previousKey = nextKey.value;
    });
    return subscription.ok ? undefined : subscription;
}
