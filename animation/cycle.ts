import { fail, ok, type Result } from "@kumi/core";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import type { AnchorPoint, AnimationSpec, AnimationStep, Ease, RegionAnimation, ScaleValue } from "./spec";

/** One keyframe of a looping cycle: time in seconds within the period and the value at that time. */
export interface CycleKey<Value = number> {
    t: number;
    v: Value;
    /** Easing towards the next key. */
    ease?: Ease;
}

/**
 * A looping keyframe cycle. Positions are absolute offsets, scale is an absolute factor and
 * turn is an absolute angle in degrees. `phase` starts the loop at that time of the period.
 */
export interface AnimationCycle {
    period: number;
    phase?: number;
    x?: readonly CycleKey[];
    y?: readonly CycleKey[];
    alpha?: readonly CycleKey[];
    scale?: readonly CycleKey<ScaleValue>[];
    turn?: readonly CycleKey[];
    origin?: AnchorPoint;
    /** Skip segments whose value does not change. Alpha keeps every segment because it is absolute. */
    lean?: boolean;
}

type Interpolate<Value> = (this: void, from: Value, to: Value, share: number) => Value;
interface Segment<Value> { from: Value; to: Value; delay: number; duration: number; ease: Ease }

const phaseEpsilon = 1e-6;

export function scaleFactors(value: ScaleValue): readonly [number, number] {
    return typeof value === "number" ? [value, value] : value;
}

function lerpNumber(this: void, from: number, to: number, share: number): number {
    return from + (to - from) * share;
}

function lerpScale(this: void, from: ScaleValue, to: ScaleValue, share: number): ScaleValue {
    if (typeof from === "number" && typeof to === "number") return lerpNumber(from, to, share);
    const [fromX, fromY] = scaleFactors(from);
    const [toX, toY] = scaleFactors(to);
    return [lerpNumber(fromX, toX, share), lerpNumber(fromY, toY, share)];
}

function unchanged(from: ScaleValue, to: ScaleValue) {
    const [fromX, fromY] = scaleFactors(from);
    const [toX, toY] = scaleFactors(to);
    return Math.abs(fromX - toX) < 1e-9 && Math.abs(fromY - toY) < 1e-9;
}

/** Insert a key at the phase so the baked loop can start there. An in-out ease splits into in and out. */
function withPhase<Value>(source: readonly CycleKey<Value>[], phase: number, period: number, interpolate: Interpolate<Value>) {
    const records = source as OwnedReadonlyArray<OwnedRecord<CycleKey<Value>>>;
    const keys = records.map<CycleKey<Value>>(key => ({ ...key })) as OwnedArray<CycleKey<Value>>;
    if (keys.some(key => Math.abs(key.t - phase) < phaseEpsilon)) return keys;
    for (let index = 0; index < keys.length; index++) {
        const from = keys[index];
        const to = keys[(index + 1) % keys.length];
        const end = index === keys.length - 1 ? period : to.t;
        if (phase <= from.t || phase >= end) continue;
        const value = from.v === to.v ? from.v : interpolate(from.v, to.v, (phase - from.t) / (end - from.t));
        const ease = from.ease;
        if (ease === "inOut") from.ease = "in";
        keys.splice(index + 1, 0, { t: phase, v: value, ease: ease === "inOut" ? "out" : ease });
        break;
    }
    return keys;
}

function bakeChannel<Value>(cycle: AnimationCycle, source: readonly CycleKey<Value>[] | undefined, interpolate: Interpolate<Value>,
    same: (this: void, from: Value, to: Value) => boolean, keepUnchanged: boolean): OwnedReadonlyArray<Segment<Value>> {
    if (source === undefined || (source as OwnedReadonlyArray<CycleKey<Value>>).length === 0) return ownedArray<Segment<Value>>();
    const phase = cycle.phase ?? 0;
    const keys = withPhase(source, phase, cycle.period, interpolate);
    let first = -1;
    for (let index = 0; index < keys.length; index++) {
        if (Math.abs(keys[index].t - phase) < phaseEpsilon) first = index;
    }
    if (first < 0) return ownedArray<Segment<Value>>();
    const segments = ownedArray<Segment<Value>>();
    let delay = 0;
    for (let step = 0; step < keys.length; step++) {
        const index = (first + step) % keys.length;
        const from = keys[index];
        const to = keys[(index + 1) % keys.length];
        const duration = (index === keys.length - 1 ? cycle.period : to.t) - from.t;
        // The final segment always stays so the native group keeps the loop's full period.
        if (!cycle.lean || keepUnchanged || step === keys.length - 1 || !same(from.v, to.v)) {
            segments.push({ from: from.v, to: to.v, delay, duration, ease: from.ease ?? "linear" });
        }
        delay += duration;
    }
    return segments;
}

function validKeys(keys: readonly CycleKey<unknown>[] | undefined, period: number) {
    if (keys === undefined) return true;
    let previous = -1;
    for (const key of keys as OwnedReadonlyArray<CycleKey<unknown>>) {
        if (!Number.isFinite(key.t) || key.t < 0 || key.t >= period || key.t <= previous) return false;
        previous = key.t;
    }
    return true;
}

/**
 * Bake a keyframe cycle into native animation steps on one looping group.
 * A cycle without `turn` animates any region; with `turn` it needs a texture.
 */
export function cycleAnimation(cycle: AnimationCycle & { turn?: undefined }): Result<RegionAnimation>;
export function cycleAnimation(cycle: AnimationCycle): Result<AnimationSpec>;
export function cycleAnimation(cycle: AnimationCycle): Result<AnimationSpec> {
    const { period } = cycle;
    if (!Number.isFinite(period) || period <= 0) return fail("A cycle needs a positive period");
    const phase = cycle.phase ?? 0;
    if (!Number.isFinite(phase) || phase < 0 || phase >= period) return fail("A cycle phase must lie within its period");
    if (!validKeys(cycle.x, period) || !validKeys(cycle.y, period) || !validKeys(cycle.alpha, period)
        || !validKeys(cycle.scale, period) || !validKeys(cycle.turn, period)) {
        return fail("Cycle keys need increasing times within the period");
    }
    const origin = cycle.origin === undefined ? undefined : { point: cycle.origin };
    const steps: AnimationStep[] = [];
    const timing = (segment: Segment<unknown>) => ({ at: segment.delay, duration: segment.duration, ease: segment.ease });
    const sameNumber = (from: number, to: number) => Math.abs(from - to) < 1e-9;

    for (const segment of bakeChannel(cycle, cycle.x, lerpNumber, sameNumber, false)) {
        steps.push({ ...timing(segment), move: [segment.to - segment.from, 0] });
    }
    for (const segment of bakeChannel(cycle, cycle.y, lerpNumber, sameNumber, false)) {
        steps.push({ ...timing(segment), move: [0, segment.to - segment.from] });
    }
    for (const segment of bakeChannel(cycle, cycle.alpha, lerpNumber, sameNumber, true)) {
        steps.push({ ...timing(segment), alpha: [segment.from, segment.to] });
    }
    for (const segment of bakeChannel(cycle, cycle.scale, lerpScale, unchanged, false)) {
        // Native scale steps multiply, so each segment scales relative to where the previous one ended.
        const [fromX, fromY] = scaleFactors(segment.from);
        const [toX, toY] = scaleFactors(segment.to);
        steps.push({ ...timing(segment), scale: [1, [toX / fromX, toY / fromY]], origin });
    }
    for (const segment of bakeChannel(cycle, cycle.turn, lerpNumber, sameNumber, false)) {
        steps.push({ ...timing(segment), rotate: segment.to - segment.from, origin });
    }
    if (steps.length === 0) return fail("A cycle needs at least one channel with keys");
    return ok({ steps, loop: "repeat" });
}
