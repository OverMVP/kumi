import { bindingComputed } from "../src/reactivity";
import { createStyleTransitions, type ColorTransitions } from "../animation/color-transition";
import type { Ease } from "../animation/spec";
import { resolveCssTokens } from "../src/css-tokens";
import type { Binding, NativeStyle } from "../src/elements";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { prepareStyleStates, type StatePaint, type StateStyleVariant, type StyleState } from "../src/style-states";
import { isReducedMotion } from "../animation/motion-policy";
import { resolveStyleValue, styleValue, type StyleEnvironment } from "../src/style-variables";
import type { TransitionOptions } from "../src/transition";
import type { RGBA } from "../utils/colors";
import { createBackgroundPainter } from "./css-background-image";
import { readCssColor } from "./css-color";
import type { ElementStyleInput } from "./element-events";
import { borderSides, type CssSurface } from "./css-surfaces";
import type { ReadCssStyle } from "./css-style";
import type { Frame, FrameParent, Texture } from "./frames";
import { api, isSecret, reveal, type LuaMultiReturn } from "./native";

export interface NativePaintState extends ElementStyleInput {
    readonly style: NativeStyle;
    readonly usesOpacity: boolean;
    readonly usesColor: boolean;
    readonly usesBackgroundColor: boolean;
    readonly usesBackgroundImage: boolean;
    readonly usesBorderColor: boolean;
    current(this: void): Readonly<StatePaint>;
    evaluate(this: void): Result<Readonly<StatePaint>>;
    isActive(this: void, state: StyleState): boolean;
    colorChange?(this: void): TextColorStateChange | undefined;
    readonly repaint?: ReadonlyRef<number>;
}

export interface TextColorStateChange {
    readonly state: StyleState;
    readonly active: boolean;
}

export interface NativeButtonPaintMotion {
    readonly repaint: ReadonlyRef<number>;
    readonly maxStep?: number;
    duration(this: void, change: TextColorStateChange): number;
}

export interface ButtonPaintTiming extends NativeButtonPaintMotion {
    readonly change?: NativePaintState["colorChange"];
    visible(this: void): boolean;
}

type ColorReader = (this: void) => LuaMultiReturn<[unknown, unknown, unknown, unknown]>;
type ColorWriter = (this: void, red: number, green: number, blue: number, alpha: number) => void;

export interface NativeStateColor {
    readonly base?: Binding<string>;
    readonly fallback?: (this: void) => Result<string | undefined>;
    readonly read?: ColorReader;
    readonly write: ColorWriter;
    readonly restore?: (this: void) => void;
}

type NativeStateSurface = { parent: Frame; anchor: FrameParent; css?: CssSurface; base?: NativeStyle };
type ThemePaint = {
    environment?: StyleEnvironment;
    motion?: TransitionOptions;
    reduceMotion?: (this: void) => boolean;
    liveStyle?: ReadCssStyle;
    buttonTiming?: ButtonPaintTiming;
    visible?: (this: void) => boolean;
};
type Color = Readonly<RGBA>;
const transparent: Color = [0, 0, 0, 0];
const white: Color = [1, 1, 1, 1];
const empty: Readonly<StatePaint> = {};

export function createNativePaintState(this: void, style: NativeStyle | undefined, environment?: StyleEnvironment,
    trackChanges = false, repaint?: ReadonlyRef<number>): NativePaintState | undefined {
    const variants = style?.stateStyles as OwnedReadonlyArray<StateStyleVariant> | undefined;
    if (style === undefined || variants === undefined || variants.length === 0) return;
    const state = prepareStyleStates({}, variants);
    const current = ref(state.current());
    const change = trackChanges || repaint !== undefined ? ref<TextColorStateChange | undefined>(undefined) : undefined;
    return {
        style,
        usesOpacity: variants.some(({ paint }) => paint.opacity !== undefined),
        usesColor: variants.some(({ paint }) => paint.color !== undefined),
        usesBackgroundColor: style.backgroundColor !== undefined || variants.some(({ paint }) => paint.backgroundColor !== undefined),
        usesBackgroundImage: variants.some(({ paint }) => paint.backgroundImage !== undefined),
        usesBorderColor: variants.some(({ paint }) => paint.borderColor !== undefined),
        needs: state.needs,
        isActive: state.isActive,
        repaint,
        set(condition, active) {
            const flagChanged = repaint !== undefined && state.needs(condition) && state.isActive(condition) !== active;
            const paint = state.set(condition, active);
            if (change !== undefined && (flagChanged || paint !== undefined)) change.value = { state: condition, active };
            if (paint !== undefined) current.value = paint;
        },
        current: () => current.value,
        evaluate: () => resolveCssTokens(current.value, environment),
        colorChange: change === undefined ? undefined : () => change.value,
    };
}

function readColor(read: ColorReader): Color {
    const [rawR, rawG, rawB, rawA] = read();
    const r = reveal(rawR), g = reveal(rawG), b = reveal(rawB), a = reveal(rawA);
    return typeof r === "number" && typeof g === "number" && typeof b === "number" && typeof a === "number" ? [r, g, b, a] : white;
}

function easing(motion?: TransitionOptions): Ease {
    if (motion?.timing === "ease-in") return "in";
    if (motion?.timing === "ease-in-out") return "inOut";
    return motion?.timing === "linear" ? "linear" : "out";
}

export function bindColorChannel(this: void, scope: RuntimeScope,
    read: (this: void) => Result<Binding<string> | undefined>, fallback: Color | undefined,
    write: ColorWriter, options: ThemePaint, restore?: (this: void) => void, css?: TransitionOptions): Failure | undefined {
    const key = {};
    const motion = css ?? options.motion;
    const duration = motion === undefined ? 0 : motion.duration ?? 0.18;
    const timing = css === undefined ? options.buttonTiming : undefined;
    const ease = timing === undefined ? easing(motion) : "out";
    let current: Color | undefined;
    let previous: string | undefined;
    let previousChange: TextColorStateChange | undefined;
    let previousRepaint: number | undefined;
    function seconds(this: void, change?: TextColorStateChange) {
        return timing !== undefined && change !== undefined && timing.visible() && options.visible?.() !== false
            && options.reduceMotion?.() !== true ? timing.duration(change) : 0;
    }
    const transition: ColorTransitions<object> | undefined = duration > 0 || timing !== undefined ? createStyleTransitions(scope, {
        now: () => api.GetTime(),
        maxStep: timing?.maxStep ?? 0.05,
        paint: (_, value) => {
            const finish = timing !== undefined && transition?.running(key) === true && seconds(previousChange) <= 0;
            if (finish) transition?.cancel(key);
            const [r, g, b, a] = finish ? current ?? value : value;
            write(r, g, b, a);
        },
    }) : undefined;
    const observed = scope.watchEffect(() => {
        const change = timing?.change?.();
        const changed = change !== undefined && previousChange !== change;
        const repaint = timing?.repaint.value;
        const force = previousRepaint !== undefined && repaint !== previousRepaint;
        previousChange = change;
        previousRepaint = repaint;
        const authored = read();
        if (!authored.ok) return authored;
        let literal: string | undefined;
        if (authored.value !== undefined) {
            const value = styleValue(authored.value, isSecret);
            if (!value.ok) return value;
            if (value.value !== undefined) {
                const resolved = resolveStyleValue(value.value, options.environment);
                if (!resolved.ok) return resolved;
                literal = reveal(resolved.value);
            }
        }
        if (current !== undefined && previous === literal && !changed && !force) return;
        const next = (literal === undefined ? undefined : readCssColor(literal)) ?? fallback;
        if (next === undefined) {
            transition?.cancel(key);
            if (current !== undefined) restore?.();
            current = undefined;
            previous = undefined;
            return;
        }
        const interval = timing === undefined ? duration : seconds(change);
        if (transition !== undefined && current !== undefined && !force && interval > 0 && options.reduceMotion?.() !== true && !isReducedMotion()
            && (timing === undefined || changed || transition.running(key))) {
            const failure = timing !== undefined && !changed ? transition.retarget(key, next) : transition.start(key, current, next, interval, ease);
            if (failure !== undefined) return failure;
        } else {
            transition?.cancel(key);
            write(next[0], next[1], next[2], next[3]);
        }
        current = next;
        previous = literal;
    });
    return observed.ok ? undefined : observed;
}

function layer(surface: NativeStateSurface, level: number): Texture {
    const texture = surface.parent.CreateTexture(undefined, "BACKGROUND", undefined, level);
    texture.SetAllPoints(surface.anchor);
    return texture;
}

export function bindStatePaint(this: void, scope: RuntimeScope, state: NativePaintState | undefined, options: ThemePaint,
    surface?: NativeStateSurface, color?: NativeStateColor): Failure | undefined {
    if (color !== undefined) {
        const failure = bindColorChannel(scope, () => {
            if (state?.usesColor === true) {
                const appearance = state.evaluate();
                if (!appearance.ok) return appearance;
                if (appearance.value.color !== undefined) return ok(appearance.value.color);
            }
            return color.fallback?.() ?? ok(color.base ?? state?.style.color);
        }, color.read === undefined ? undefined : readColor(color.read), color.write, options, color.restore, state?.style.transitions?.color);
        if (failure !== undefined) return failure;
    }
    if (surface === undefined) return;
    const base = surface.base ?? state?.style;
    const border = surface.css?.borderPaint;
    if (state?.usesBorderColor === true && border !== undefined && base?.border !== undefined) {
        const appearance = bindingComputed(scope, state.evaluate, "CSS border state");
        const sides = (border.sides ?? borderSides) as OwnedReadonlyArray<(typeof borderSides)[number]>;
        for (const side of sides) {
            if (base.border[side] === undefined) continue;
            const failure = bindColorChannel(scope, () => {
                const baseColor = border.read(side);
                if (baseColor === undefined) return ok(undefined);
                const current = appearance.result;
                return current.ok ? ok(reveal(current.value.borderColor) ?? baseColor) : current;
            }, undefined, (r, g, b, a) => border.write(side, r, g, b, a), options, undefined, base.transitions?.["border-color"]);
            if (failure !== undefined) return failure;
        }
    }
    if (state?.usesBackgroundColor === true || surface.base?.backgroundColor !== undefined) {
        const background = surface.css === undefined ? layer(surface, -8) : undefined;
        const failure = bindColorChannel(scope, () => {
            const appearance = state?.evaluate() ?? ok(empty);
            if (!appearance.ok) return appearance;
            return ok(appearance.value.backgroundColor ?? (options.liveStyle?.() ?? base)?.backgroundColor);
        }, transparent, surface.css?.setBackgroundColor ?? ((r, g, b, a) => {
            background!.SetColorTexture(r, g, b, a);
            background!.SetShown(a > 0);
        }), options, undefined, base?.transitions?.["background-color"]);
        if (failure !== undefined) return failure;
    }
    if (state?.usesBackgroundImage === true || surface.base?.backgroundImage !== undefined) {
        const background = surface.css === undefined ? layer(surface, -7) : undefined;
        background?.Hide();
        if (background !== undefined) scope.onDispose(() => background.Hide());
        const draw = surface.css?.setBackgroundImage ?? createBackgroundPainter(background!, visible => background!.SetShown(visible), options.environment);
        const observed = scope.watchEffect(() => {
            const appearance = state?.evaluate() ?? ok(empty);
            if (!appearance.ok) return appearance;
            const image = appearance.value.backgroundImage ?? (options.liveStyle?.() ?? base)?.backgroundImage;
            const drawn = draw(image);
            if (!drawn.ok) return drawn;
        });
        if (!observed.ok) return observed;
    }
}
