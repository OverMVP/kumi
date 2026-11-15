import type { AlphaStep, AnimationSpec, Ease, FlipBook, FlipBookStep, MoveStep, Origin, RegionAnimation, RegionStep, RotateStep,
    ScaleStep } from "./spec";

/**
 * Ready-made animations. Region presets work on any frame, texture or text; on a frame they move,
 * scale and fade everything inside it. Texture presets rotate or flip art and need a texture.
 */

export type Side = "left" | "right" | "top" | "bottom";

const center: Origin = { point: "CENTER" };
/** The shortest native step, used to jump to a start offset on the first frame. */
const instant = 0.001;

function sideOffset(side: Side, distance: number): readonly [number, number] {
    if (side === "left") return [-distance, 0];
    if (side === "right") return [distance, 0];
    if (side === "top") return [0, distance];
    return [0, -distance];
}

export interface FadeOptions {
    duration?: number;
    delay?: number;
    ease?: Ease;
    /** Opacity at the start. */
    from?: number;
    /** Opacity at the end. */
    to?: number;
}

/** Fade in and keep the final opacity. */
export function fadeIn({ duration = 0.16, delay, ease = "out", from = 0, to = 1 }: FadeOptions = {}): RegionAnimation {
    return { keepFinalAlpha: true, steps: [{ alpha: [from, to], duration, delay, ease }] };
}

/** Fade out and keep the final opacity. */
export function fadeOut({ duration = 0.12, delay, ease = "in", from = 1, to = 0 }: FadeOptions = {}): RegionAnimation {
    return { keepFinalAlpha: true, steps: [{ alpha: [from, to], duration, delay, ease }] };
}

export interface PulseOptions {
    duration?: number;
    /** Opacity at the bright end. */
    high?: number;
    /** Opacity at the dim end. */
    low?: number;
    ease?: Ease;
}

/** Endless soft fade between two opacities. Safe on restricted aura textures: it adds no scripts. */
export function pulse({ duration = 0.8, high = 0.9, low = 0.15, ease = "inOut" }: PulseOptions = {}): RegionAnimation {
    return { loop: "bounce", steps: [{ alpha: [high, low], duration, ease }] };
}

/** Endless quick blink. */
export function blink({ duration = 0.25, low = 0 }: Pick<PulseOptions, "duration" | "low"> = {}): RegionAnimation {
    return { loop: "bounce", steps: [{ alpha: [1, low], duration, ease: "linear" }] };
}

export interface BreatheOptions {
    duration?: number;
    /** Largest scale. */
    scale?: number;
    origin?: Origin;
}

/** Endless slow grow and shrink. */
export function breathe({ duration = 1.6, scale = 1.04, origin = center }: BreatheOptions = {}): RegionAnimation {
    return { loop: "bounce", steps: [{ scale: [1, scale], duration, ease: "inOut", origin }] };
}

export interface HeartbeatOptions {
    /** First beat's scale. */
    first?: number;
    /** Second beat's scale. */
    second?: number;
    /** Rest after the double beat, in seconds. */
    rest?: number;
    /** Multiplies all beat durations. */
    tempo?: number;
    origin?: Origin;
}

/** Endless double beat with a rest. */
export function heartbeat({ first = 1.12, second = 1.07, rest = 0.65, tempo = 1, origin = center }: HeartbeatOptions = {}): RegionAnimation {
    const steps: ScaleStep[] = [
        { scale: [1, first], duration: 0.1 * tempo, ease: "out", origin },
        { scale: [1, 1 / first], duration: 0.16 * tempo, ease: "inOut", origin },
        { scale: [1, second], duration: 0.09 * tempo, ease: "out", origin },
        { scale: [1, 1 / second], duration: 0.25 * tempo, ease: "inOut", origin, endDelay: rest },
    ];
    return { loop: "repeat", steps };
}

export interface FloatOptions {
    duration?: number;
    /** Pixels up at the top of the float. */
    distance?: number;
}

/** Endless gentle rise and fall. */
export function float({ duration = 1.8, distance = 4 }: FloatOptions = {}): RegionAnimation {
    return { loop: "bounce", steps: [{ move: [0, distance], duration, ease: "inOut" }] };
}

export interface PopOptions {
    duration?: number;
    /** Scale the pop starts from (in) or ends at (out). */
    scale?: number;
    origin?: Origin;
}

/** Appear with a fade and a scale that settles to 1. */
export function popIn({ duration = 0.18, scale = 1.3, origin = center }: PopOptions = {}): RegionAnimation {
    return {
        keepFinalAlpha: true,
        steps: [
            { alpha: [0, 1], duration: Math.min(duration, 0.12) },
            { at: "<", scale: [scale, 1], duration, ease: "out", origin },
        ],
    };
}

/** Disappear with a fade and a shrink. */
export function popOut({ duration = 0.14, scale = 0.85, origin = center }: PopOptions = {}): RegionAnimation {
    return {
        keepFinalAlpha: true,
        steps: [
            { alpha: [1, 0], duration, ease: "in" },
            { at: "<", scale: [1, scale], duration, ease: "in", origin },
        ],
    };
}

export interface SlideOptions {
    duration?: number;
    /** Pixels travelled. */
    distance?: number;
    /** Fade together with the slide. */
    fade?: boolean;
}

/** Slide in from a side to the region's anchor. */
export function slideIn(from: Side = "bottom", { duration = 0.16, distance = 8, fade = true }: SlideOptions = {}): RegionAnimation {
    const [x, y] = sideOffset(from, distance);
    const steps: RegionStep[] = [];
    if (fade) steps.push({ alpha: [0, 1], duration, ease: "out" });
    // Jump to the start offset on the first frame, then travel back to the anchor.
    steps.push({ at: 0, move: [x, y], duration: instant }, { move: [-x, -y], duration, ease: "out" });
    return { keepFinalAlpha: fade, steps };
}

/** Slide away from the anchor towards a side. */
export function slideOut(to: Side = "bottom", { duration = 0.12, distance = 8, fade = true }: SlideOptions = {}): RegionAnimation {
    const [x, y] = sideOffset(to, distance);
    const steps: RegionStep[] = [{ move: [x, y], duration, ease: "in" }];
    if (fade) steps.push({ at: "<", alpha: [1, 0], duration, ease: "in" });
    return { keepFinalAlpha: fade, steps };
}

export interface ShakeOptions {
    duration?: number;
    /** Pixels to each side. */
    distance?: number;
    /** Full left-right swings. */
    times?: number;
    axis?: "x" | "y";
}

/** Shake around the anchor and stop where it started. */
export function shake({ duration = 0.3, distance = 4, times = 3, axis = "x" }: ShakeOptions = {}): RegionAnimation {
    const swings = Math.min(16, Math.max(1, Math.floor(times)));
    const leg = duration / (swings * 2);
    const offset = (value: number): MoveStep["move"] => axis === "x" ? [value, 0] : [0, value];
    const steps: MoveStep[] = [{ move: offset(distance), duration: leg / 2, ease: "out" }];
    for (let swing = 1; swing < swings * 2; swing++) {
        steps.push({ move: offset(swing % 2 === 1 ? -2 * distance : 2 * distance), duration: leg, ease: "inOut" });
    }
    steps.push({ move: offset(distance), duration: leg / 2, ease: "in" });
    return { steps };
}

export interface HopOptions {
    duration?: number;
    /** Pixels up at the top of the hop. */
    height?: number;
}

/** One hop up and back down. */
export function hop({ duration = 0.35, height = 6 }: HopOptions = {}): RegionAnimation {
    return {
        steps: [
            { move: [0, height], duration: duration / 2, ease: "out" },
            { move: [0, -height], duration: duration / 2, ease: "in" },
        ],
    };
}

export interface FlashOptions {
    duration?: number;
    /** Opacity at the flash's peak. */
    peak?: number;
    /** Opacity before and after. */
    base?: number;
}

/** One flash up to the peak and back. */
export function flash({ duration = 0.3, peak = 1, base = 0 }: FlashOptions = {}): RegionAnimation {
    const steps: AlphaStep[] = [
        { alpha: [base, peak], duration: duration * 0.35, ease: "out" },
        { alpha: [peak, base], duration: duration * 0.65, ease: "in" },
    ];
    return { keepFinalAlpha: true, steps };
}

export interface BurstOptions {
    duration?: number;
    /** Scale at the end. */
    scale?: number;
    /** Opacity at the start. */
    peak?: number;
    origin?: Origin;
}

function growAndFade(duration: number, scale: number, peak: number, origin: Origin, fadeEase: Ease, rest?: number): RegionStep[] {
    return [
        { scale: [1, scale], duration, ease: "out", origin, endDelay: rest },
        { at: "<", alpha: [peak, 0], duration, ease: fadeEase },
    ];
}

/** Grow and fade out for a one-shot proc or impact. */
export function burst({ duration = 0.45, scale = 1.35, peak = 0.9, origin = center }: BurstOptions = {}): RegionAnimation {
    return { keepFinalAlpha: true, steps: growAndFade(duration, scale, peak, origin, "out") };
}

export interface RippleOptions extends BurstOptions {
    /** Repeat with this rest in seconds. A one-shot ripple when left out. */
    rest?: number;
}

/** Grow and fade away, like a ping. */
export function ripple({ duration = 0.6, scale = 1.5, peak = 0.6, rest, origin = center }: RippleOptions = {}): RegionAnimation {
    return { loop: rest === undefined ? undefined : "repeat", steps: growAndFade(duration, scale, peak, origin, "in", rest) };
}

export interface GlimmerOptions {
    /** Seconds for the fade in and out, before the rest. */
    duration?: number;
    peak?: number;
    rest?: number;
}

/** Fade up from transparent, fade back out and hold before repeating. */
export function glimmer({ duration = 2, peak = 0.7, rest = 1.2 }: GlimmerOptions = {}): RegionAnimation {
    const rise = duration * 0.45;
    return {
        loop: "repeat",
        steps: [
            { alpha: [0, peak], duration: rise, ease: "inOut" },
            { alpha: [peak, 0], duration: duration - rise, ease: "inOut", endDelay: rest },
        ],
    };
}

export interface AttentionOptions {
    /** Seconds for all pops. */
    duration?: number;
    scale?: number;
    /** Number of pops in this one-shot, rounded down and bounded to 1–16. */
    times?: number;
    origin?: Origin;
}

/** Pop up and settle back to the region's original scale. */
export function attention({ duration = 0.22, scale = 1.15, times = 1, origin = center }: AttentionOptions = {}): RegionAnimation {
    const pops = Number.isFinite(times) ? Math.min(16, Math.max(1, Math.floor(times))) : 1;
    const leg = duration / (2 * pops);
    const steps: ScaleStep[] = [];
    for (let pop = 0; pop < pops; pop++) {
        steps.push(
            { scale: [1, scale], duration: leg, ease: "out", origin },
            { scale: [1, 1 / scale], duration: leg, ease: "inOut", origin },
        );
    }
    return { steps };
}

export interface DriftOptions {
    /** Seconds per loop, including the hidden reset. */
    duration?: number;
    distance?: number;
    peak?: number;
}

/** Rise while fading in and out. Return to the anchor while transparent. */
export function drift({ duration = 4, distance = 8, peak = 1 }: DriftOptions = {}): RegionAnimation {
    const reset = Math.min(instant, duration * 0.01);
    const travel = duration - reset;
    const fadeOutAt = travel * 0.55;
    return {
        loop: "repeat",
        steps: [
            { move: [0, distance], duration: travel },
            { at: 0, alpha: [0, peak], duration: travel * 0.3, ease: "out" },
            { at: fadeOutAt, alpha: [peak, 0], duration: travel - fadeOutAt, ease: "in" },
            { at: travel, move: [0, -distance], duration: reset },
        ],
    };
}

export interface BeaconOptions extends PulseOptions {
    /** Scale at the bright end. */
    scale?: number;
    origin?: Origin;
}

/** Pulse between bright, enlarged and dim, resting poses. */
export function beacon({ duration = 0.45, high = 1, low = 0.3, ease = "inOut", scale = 1.04, origin = center }: BeaconOptions = {}): RegionAnimation {
    const light = pulse({ duration, high, low, ease });
    return { ...light, steps: [...light.steps, { at: "<", scale: [scale, 1], duration, ease, origin }] };
}

export interface EnterOptions extends PopOptions {
    /** Side to enter from. */
    slide?: Side;
    distance?: number;
}

/** Fade and scale into place, optionally sliding in from a side. */
export function enter({ duration = 0.18, scale, origin, slide, distance }: EnterOptions = {}): RegionAnimation {
    const pop = popIn({ duration, scale, origin });
    if (slide === undefined) return pop;
    const movement = slideIn(slide, { duration, distance, fade: false });
    return { ...pop, steps: [...pop.steps, ...movement.steps] };
}

export interface ExitOptions extends Pick<SlideOptions, "duration" | "distance"> {
    /** Side to leave towards. */
    slide?: Side;
}

/** Fade out, optionally sliding away from the anchor. */
export function exit({ duration = 0.12, slide, distance }: ExitOptions = {}): RegionAnimation {
    return slide === undefined ? fadeOut({ duration }) : slideOut(slide, { duration, distance });
}

export interface SpinOptions {
    /** Seconds per turn. */
    duration?: number;
    /** Degrees per loop; negative turns clockwise. */
    degrees?: number;
}

/** Endless rotation. Textures only. */
export function spin({ duration = 8, degrees = -360 }: SpinOptions = {}): AnimationSpec<RotateStep> {
    return { loop: "repeat", steps: [{ rotate: degrees, duration, ease: "linear", origin: center }] };
}

/** Endless swing around the center. Textures only. */
export function sway({ duration = 1.8, degrees = 6 }: SpinOptions = {}): AnimationSpec<RotateStep> {
    return {
        loop: "repeat",
        steps: [
            { rotate: -degrees, duration: duration / 4, ease: "out", origin: center },
            { rotate: degrees * 2, duration: duration / 2, ease: "inOut", origin: center },
            { rotate: -degrees, duration: duration / 4, ease: "in", origin: center },
        ],
    };
}

/** Endless sprite sheet playback. Textures only. */
export function flipbook(sheet: FlipBook, duration: number): AnimationSpec<FlipBookStep> {
    return { loop: "repeat", steps: [{ flipbook: sheet, duration, ease: "linear" }] };
}
