import { createColorTransitions } from "../animation/color-transition";
import type { Ease } from "../animation/spec";
import type { Binding, NativeStyle } from "../src/elements";
import { ref } from "../src/reactivity";
import type { Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { prepareStyleStates, type StatePaint } from "../src/style-states";
import { resolveStyleValue, styleValue, type StyleEnvironment } from "../src/style-variables";
import type { TransitionOptions } from "../src/transition";
import { hexToRGB, type RGBA } from "../utils/colors";
import type { ElementStyleInput } from "./element-events";
import type { Frame, FrameParent, Texture } from "./frames";
import { api, isSecret, reveal, type LuaMultiReturn } from "./native";

export interface NativePaintState extends ElementStyleInput {
    readonly style: NativeStyle;
    readonly usesOpacity: boolean;
    readonly usesColor: boolean;
    readonly usesBackgroundColor: boolean;
    readonly usesBackgroundImage: boolean;
    current(this: void): Readonly<StatePaint>;
}

type ColorReader = (this: void) => LuaMultiReturn<[unknown, unknown, unknown, unknown]>;
type ColorWriter = (this: void, red: number, green: number, blue: number, alpha: number) => void;

export interface NativeStateColor {
    readonly base?: Binding<string>;
    readonly read: ColorReader;
    readonly write: ColorWriter;
}

type NativeStateSurface = { parent: Frame; anchor: FrameParent };
type ThemePaint = { environment?: StyleEnvironment; motion?: TransitionOptions; reduceMotion?: (this: void) => boolean };
type Color = Readonly<RGBA>;
const transparent: Color = [0, 0, 0, 0];
const white: Color = [1, 1, 1, 1];

export function createNativePaintState(this: void, style: NativeStyle | undefined): NativePaintState | undefined {
    const variants = style?.stateStyles;
    if (style === undefined || variants === undefined || variants.length === 0) return;
    const state = prepareStyleStates({}, variants);
    const current = ref(state.current());
    return {
        style,
        usesOpacity: variants.some(({ paint }) => paint.opacity !== undefined),
        usesColor: variants.some(({ paint }) => paint.color !== undefined),
        usesBackgroundColor: style.backgroundColor !== undefined || variants.some(({ paint }) => paint.backgroundColor !== undefined),
        usesBackgroundImage: variants.some(({ paint }) => paint.backgroundImage !== undefined),
        needs: state.needs,
        set(condition, active) {
            const paint = state.set(condition, active);
            if (paint !== undefined) current.value = paint;
        },
        current: () => current.value,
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

function bindColorChannel(scope: RuntimeScope, read: (this: void) => Binding<string> | undefined, fallback: Color,
    write: ColorWriter, options: ThemePaint): Failure | undefined {
    const key = {};
    const duration = options.motion === undefined ? 0 : options.motion.duration ?? 0.18;
    const ease = easing(options.motion);
    const transition = duration > 0 ? createColorTransitions(scope, {
        now: () => api.GetTime(),
        maxStep: 0.05,
        paint: (_, [r, g, b, a]) => write(r, g, b, a),
    }) : undefined;
    let current: Color | undefined;
    let previous: string | undefined;
    const observed = scope.watchEffect(() => {
        const authored = read();
        let literal: string | undefined;
        if (authored !== undefined) {
            const value = styleValue(authored, isSecret);
            if (!value.ok) return value;
            if (value.value !== undefined) {
                const resolved = resolveStyleValue(value.value, options.environment);
                if (!resolved.ok) return resolved;
                literal = reveal(resolved.value);
            }
        }
        if (current !== undefined && previous === literal) return;
        const rgb = literal === undefined ? undefined : hexToRGB(literal);
        const next: Color = rgb === undefined ? fallback : [rgb[0], rgb[1], rgb[2], 1];
        if (transition !== undefined && current !== undefined && options.reduceMotion?.() !== true) {
            const failure = transition.start(key, current, next, duration, ease);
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
    if (state === undefined) return;
    if (state.usesColor && color !== undefined) {
        const failure = bindColorChannel(scope, () => state.current().color ?? color.base ?? state.style.color, readColor(color.read), color.write, options);
        if (failure !== undefined) return failure;
    }
    if (surface === undefined) return;
    if (state.usesBackgroundColor) {
        const background = layer(surface, -8);
        const failure = bindColorChannel(scope, () => state.current().backgroundColor ?? state.style.backgroundColor, transparent, (r, g, b, a) => {
            background.SetColorTexture(r, g, b, a);
            background.SetShown(a > 0);
        }, options);
        if (failure !== undefined) return failure;
    }
    if (state.usesBackgroundImage) {
        const background = layer(surface, -7);
        let previous: StatePaint["backgroundImage"];
        background.Hide();
        const observed = scope.watchEffect(() => {
            const image = state.current().backgroundImage;
            if (image === previous) return;
            previous = image;
            if (image === undefined) background.Hide();
            else if ("path" in image) background.SetShown(background.SetTexture(image.path.split("/").join("\\")));
            else {
                background.SetAtlas(image.atlas, false);
                background.Show();
            }
        });
        if (!observed.ok) return observed;
    }
}
