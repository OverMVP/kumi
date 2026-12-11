import type { Frame } from "./frames";
import { api, reveal, type SecretValue } from "./native";
import { protect } from "./protect";

type NativeBoolean = boolean | SecretValue<boolean>;
type NativeAlpha = number | SecretValue<number>;

export interface UnitRange {
    readonly within: NativeBoolean;
    readonly checked: NativeBoolean;
}

type RangeAlphaRegion = Frame & {
    SetAlphaFromBoolean?(this: Frame, value: NativeBoolean, ifTrue: NativeAlpha, ifFalse: number): void;
};

export function readUnitRange(this: void, unit: string): UnitRange {
    const [within, checked] = api.UnitInRange(unit);
    return { within, checked };
}

export function drawUnitRangeAlpha(this: void, frame: Frame, range: UnitRange | undefined, outOfRangeAlpha = 0.6): void {
    const checked = reveal(range?.checked);
    const within = reveal(range?.within);
    if (range === undefined || checked === false || within === true) {
        frame.SetAlpha(1);
        return;
    }
    if (checked === true && within === false) {
        frame.SetAlpha(outOfRangeAlpha);
        return;
    }
    // These native sinks accept opaque values. Keep them out of Lua conditionals.
    const region: RangeAlphaRegion = frame as RangeAlphaRegion;
    const drawn = protect(() => {
        if (region.SetAlphaFromBoolean === undefined) return false;
        if (checked === true) region.SetAlphaFromBoolean(range.within, 1, outOfRangeAlpha);
        else if (within === false) region.SetAlphaFromBoolean(range.checked, outOfRangeAlpha, 1);
        else {
            const evaluate = api.C_CurveUtil?.EvaluateColorValueFromBoolean as
                ((this: void, value: NativeBoolean, ifTrue: number, ifFalse: number) => NativeAlpha) | undefined;
            if (evaluate === undefined) return false;
            region.SetAlphaFromBoolean(range.checked, evaluate(range.within, 1, outOfRangeAlpha), 1);
        }
        return true;
    });
    if (!drawn.ok || !drawn.value) frame.SetAlpha(1);
}
