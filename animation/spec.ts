import { fail, ok, type Result } from "@kumi/core";
import type { OwnedReadonlyArray } from "../src/owned-collections";

/** Easing names shared by native animations and frame tweens. */
export type Ease = "linear" | "in" | "out" | "inOut";
export type AnchorPoint = "TOP" | "BOTTOM" | "LEFT" | "RIGHT" | "CENTER" | "TOPLEFT" | "TOPRIGHT" | "BOTTOMLEFT" | "BOTTOMRIGHT";
export type ScaleValue = number | readonly [x: number, y: number];
export type Range<Value> = readonly [from: Value, to: Value];

export interface Origin {
    point: AnchorPoint;
    x?: number;
    y?: number;
}

/** Absolute start in seconds, or "<" to start with the previous step. The default follows the previous step. */
export type StepPosition = number | "<";

interface Timing {
    /** Seconds. */
    duration: number;
    /** Seconds added to the step's start. */
    delay?: number;
    /** Seconds the step holds its end before the group may finish. */
    endDelay?: number;
    ease?: Ease;
}

interface StepBase extends Timing {
    /** Name for `AnimationControl.set`. */
    id?: string;
    at?: StepPosition;
}

type Only<Key extends string> = { [Other in Exclude<"alpha" | "scale" | "rotate" | "move" | "flipbook", Key>]?: never };

export type AlphaStep = StepBase & Only<"alpha"> & {
    /** Absolute opacity from and to, 0 to 1. */
    alpha: Range<number>;
};

export type ScaleStep = StepBase & Only<"scale"> & {
    /** Relative to the region's own scale. Consecutive scale steps multiply. */
    scale: Range<ScaleValue>;
    origin?: Origin;
};

export type RotateStep = StepBase & Only<"rotate"> & {
    /** Degrees, counterclockwise, relative to the current rotation. */
    rotate: number;
    origin?: Origin;
};

export type MoveStep = StepBase & Only<"move"> & {
    /** Offset in pixels, relative to the region's anchor. Multiplied by the native `distance` option. */
    move: readonly [x: number, y: number];
};

export interface FlipBook {
    rows: number;
    columns: number;
    frames: number;
    frameWidth?: number;
    frameHeight?: number;
}

export type FlipBookStep = StepBase & Only<"flipbook"> & { flipbook: FlipBook };

export type AnimationStep = AlphaStep | ScaleStep | RotateStep | MoveStep | FlipBookStep;
/** Steps every region accepts. On a frame they also move, scale and fade everything inside it. */
export type RegionStep = AlphaStep | ScaleStep | MoveStep;
/** Steps the client applies to textures only. */
export type TextureStep = RotateStep | FlipBookStep;
export type StepKind = "alpha" | "scale" | "rotate" | "move" | "flipbook";

export interface AnimationSpec<Step extends AnimationStep = AnimationStep> {
    steps: readonly Step[];
    loop?: "repeat" | "bounce";
    /** Keep the last alpha after a one-shot animation finishes. */
    keepFinalAlpha?: boolean;
}

export interface PlannedStep {
    readonly index: number;
    readonly id?: string;
    readonly kind: StepKind;
    /** Seconds from the start of the group, including the step's delay. */
    readonly start: number;
    readonly duration: number;
    readonly endDelay: number;
    readonly ease: Ease;
    readonly step: AnimationStep;
}

/** A spec that any region accepts, frames included. */
export type RegionAnimation = AnimationSpec<RegionStep>;

export interface AnimationPlan {
    readonly steps: readonly PlannedStep[];
    /** Seconds until the last step ends, including end delays. */
    readonly length: number;
    readonly loop?: "repeat" | "bounce";
    readonly keepFinalAlpha: boolean;
}

function finite(value: number) {
    return typeof value === "number" && Number.isFinite(value);
}

function orDefault(value: number | undefined, fallback: number) {
    return value === undefined ? fallback : value;
}

export function stepKind(step: AnimationStep): StepKind {
    if (step.alpha !== undefined) return "alpha";
    if (step.scale !== undefined) return "scale";
    if (step.rotate !== undefined) return "rotate";
    if (step.move !== undefined) return "move";
    return "flipbook";
}

function scaleValid(value: ScaleValue) {
    return typeof value === "number" ? finite(value) && value > 0
        : finite(value[0]) && finite(value[1]) && value[0] > 0 && value[1] > 0;
}

function validateStep(step: AnimationStep, kind: StepKind, label: string): Result<void> {
    if (!finite(step.duration) || step.duration <= 0) return fail(label + ": duration must be a positive number of seconds");
    if (step.delay !== undefined && (!finite(step.delay) || step.delay < 0)) return fail(label + ": delay must not be negative");
    if (step.endDelay !== undefined && (!finite(step.endDelay) || step.endDelay < 0)) return fail(label + ": endDelay must not be negative");
    if (typeof step.at === "number" && (!finite(step.at) || step.at < 0)) return fail(label + ": at must not be negative");
    switch (kind) {
        case "alpha": {
            const [from, to] = (step as AlphaStep).alpha;
            if (!finite(from) || !finite(to) || from < 0 || from > 1 || to < 0 || to > 1) return fail(label + ": alpha must stay between 0 and 1");
            return ok(undefined);
        }
        case "scale": {
            const [from, to] = (step as ScaleStep).scale;
            return scaleValid(from) && scaleValid(to) ? ok(undefined) : fail(label + ": scale must be positive");
        }
        case "rotate":
            return finite((step as RotateStep).rotate) ? ok(undefined) : fail(label + ": rotate must be a number of degrees");
        case "move": {
            const [x, y] = (step as MoveStep).move;
            return finite(x) && finite(y) ? ok(undefined) : fail(label + ": move must be two numbers");
        }
        case "flipbook": {
            const { rows, columns, frames } = (step as FlipBookStep).flipbook;
            const whole = (value: number) => finite(value) && value >= 1 && Math.floor(value) === value;
            if (!whole(rows) || !whole(columns) || !whole(frames) || frames > rows * columns) {
                return fail(label + ": flipbook needs whole rows, columns and frames that fit the sheet");
            }
            return ok(undefined);
        }
    }
}

/** Resolve step positions to absolute start times and validate the values before any native call. */
export function planAnimation(spec: AnimationSpec): Result<AnimationPlan> {
    const steps = spec.steps as OwnedReadonlyArray<AnimationStep>;
    if (steps.length === 0) return fail("An animation needs at least one step");
    const planned: PlannedStep[] = [];
    const ids = new Set<string>();
    let previousStart = 0;
    let previousEnd = 0;
    let length = 0;
    for (let index = 0; index < steps.length; index++) {
        const step = steps[index];
        const kind = stepKind(step);
        const label = "Animation step " + (step.id ?? String(index + 1));
        const valid = validateStep(step, kind, label);
        if (!valid.ok) return valid;
        if (step.id !== undefined) {
            if (ids.has(step.id)) return fail("Duplicate animation step id " + step.id);
            ids.add(step.id);
        }
        const base = step.at === "<" ? previousStart : step.at ?? previousEnd;
        const start = base + orDefault(step.delay, 0);
        const endDelay = orDefault(step.endDelay, 0);
        planned.push({ index, id: step.id, kind, start, duration: step.duration, endDelay, ease: step.ease ?? "linear", step });
        previousStart = base;
        previousEnd = start + step.duration;
        length = Math.max(length, start + step.duration + endDelay);
    }
    return ok({ steps: planned, length, loop: spec.loop, keepFinalAlpha: spec.keepFinalAlpha === true });
}

/** The alpha a one-shot animation leaves when it keeps its final alpha. */
export function finalAlpha(plan: AnimationPlan): number | undefined {
    let latest: PlannedStep | undefined;
    for (const step of plan.steps as OwnedReadonlyArray<PlannedStep>) {
        if (step.kind !== "alpha") continue;
        if (!latest || step.start + step.duration >= latest.start + latest.duration) latest = step;
    }
    return latest ? (latest.step as AlphaStep).alpha[1] : undefined;
}
