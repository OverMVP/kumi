import type { ElementRef } from "../src/elements";
import type { ReadonlyRef } from "../src/reactivity";
import { watch, currentScope } from "../src/reactive-scope";
import { onCleanup, useEvent } from "./hooks";
import { useUnitOwnerChange } from "./unit-owner";
import { createHealPrediction, type HealPrediction, type HealPredictionLook } from "./heal-prediction";
import type { Frame, StatusBar, MaskTexture } from "./frames";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { protectNative } from "./protect";

export function drawUnitPrediction(
    this: void,
    unit: string | undefined,
    prediction: HealPrediction,
    withMax = true,
): void {
    if (unit === undefined) prediction.Clear();
    else prediction.Update(unit, withMax);
}

function mayShowPrediction(amount: number | SecretValue<number> | undefined): boolean {
    if (isSecret(amount)) return true;
    return typeof amount === "number" && amount > 0;
}

function readPrediction(this: void, unit: string) {
    return (
        reveal(api.UnitGetTotalAbsorbs?.(unit)) !== 0 ||
        mayShowPrediction(api.UnitGetIncomingHeals?.(unit)) ||
        mayShowPrediction(api.UnitGetTotalHealAbsorbs?.(unit))
    );
}

/** Skip an empty prediction only when the client's absorb reading confirms zero. */
export function hasUnitPrediction(this: void, unit: string | undefined): boolean {
    if (unit === undefined) return false;
    const [ok, active] = protectNative(readPrediction, unit);
    return !ok || active;
}

export interface PredictionOptions {
    readonly look?: HealPredictionLook;
    readonly instant?: boolean;
    readonly shape?: ReadonlyRef<{ readonly mask?: MaskTexture } | undefined>;
    readonly onBar?: ElementRef<"statusbar">;
}
export interface PredictionSource extends PredictionOptions {
    readonly revision?: ReadonlyRef<number | undefined>;
    rangeKey?(this: void): number;
    draw(this: void, prediction: HealPrediction, withMax: boolean): void;
}

/** Compose with an existing update queue. No per-unit event subscriptions here. */
export function useHealthPrediction(this: void, source: PredictionSource) {
    const scope = currentScope();
    let track: Frame | undefined;
    let bar: StatusBar | undefined;
    let lastTrack: Frame | undefined;
    let lastBar: StatusBar | undefined;
    let prediction: HealPrediction | undefined;
    let lastRange: number | undefined;
    let closed = false;
    function clear(this: void) {
        prediction?.Clear();
        lastRange = undefined;
    }
    function sync(this: void) {
        if (closed) return;
        if (!track || !bar || (source.revision !== undefined && source.revision.value === undefined)) {
            clear();
            return;
        }
        if (prediction === undefined || lastTrack !== track || lastBar !== bar) {
            const shape = source.shape?.value;
            if (source.shape !== undefined && shape === undefined) return;
            clear();
            const mounted = createHealPrediction(track, bar, {
                look: source.look,
                instant: source.instant,
                mask: shape === undefined ? undefined : () => shape.mask,
            });
            if (!mounted.ok) {
                scope?.report(mounted);
                return;
            }
            prediction = mounted.value;
            lastTrack = track;
            lastBar = bar;
        }
        const range = source.rangeKey?.();
        source.draw(prediction, range === undefined || range !== lastRange);
        lastRange = range;
    }
    const trackRef: ElementRef<"frame"> = (next) => {
        if (track !== next) {
            track = next;
            sync();
        }
    };
    const barRef: ElementRef<"statusbar"> = (next) => {
        if (bar !== next) {
            bar = next;
            source.onBar?.(next);
            sync();
        }
    };
    const { revision, shape } = source;
    if (revision !== undefined) watch(() => revision.value, sync, { label: "Heal prediction" });
    if (shape !== undefined)
        watch(
            () => shape.value,
            (next) => {
                if (prediction !== undefined) prediction.SetShape(next?.mask);
                else sync();
            },
        );
    onCleanup(() => {
        closed = true;
        clear();
        prediction = undefined;
        lastBar = undefined;
        lastTrack = undefined;
        track = undefined;
        bar = undefined;
    });
    return { trackRef, barRef, refresh: sync, clear };
}

/** Standalone fixed-token binding. Pooled HUDs should pass their existing revisions instead. */
export function useUnitPrediction(this: void, unit: string, options: PredictionOptions = {}) {
    let range = 0;
    const binding = useHealthPrediction({
        look: options.look,
        instant: options.instant,
        shape: options.shape,
        onBar: options.onBar,
        rangeKey: () => range,
        draw: (meter, withMax) => {
            if (reveal(api.UnitExists(unit)) !== true) meter.Clear();
            else meter.Update(unit, withMax);
        },
    });
    function reset(this: void) {
        range++;
        binding.refresh();
    }
    const filter = { unit };
    useUnitOwnerChange(unit, reset, binding.clear);
    if (unit.startsWith("party") || unit.startsWith("raid")) useEvent("GROUP_ROSTER_UPDATE", reset);
    useEvent("PLAYER_ENTERING_WORLD", reset);
    useEvent("UNIT_MAXHEALTH", reset, filter);
    useEvent("UNIT_HEALTH", binding.refresh, filter);
    useEvent("UNIT_HEAL_PREDICTION", binding.refresh, filter);
    useEvent("UNIT_ABSORB_AMOUNT_CHANGED", binding.refresh, filter);
    useEvent("UNIT_HEAL_ABSORB_AMOUNT_CHANGED", binding.refresh, filter);
    return binding;
}
