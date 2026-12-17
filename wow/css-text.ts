import { createStyleTransitions, type ColorTransitions } from "../animation/color-transition";
import type { CssFontWeight, CssTextAlign, CssTextShadow, CssTokenRecipe, CssV1Style } from "../src/css-v1";
import type { Binding, Element, NativeStyle } from "../src/elements";
import type { OwnedReadonlyArray } from "../src/owned-collections";
import { ok, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { resolveStyleValue, styleValue, type StyleEnvironment } from "../src/style-variables";
import type { RGBA } from "../utils/colors";
import { readCssColor } from "./css-color";
import type { FontString, FrameMap } from "./frames";
import { luaString } from "./lua-string";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { bindColorChannel, type ButtonPaintTiming, type NativePaintState, type TextColorStateChange } from "./state-paint";

type Transform = NonNullable<CssV1Style["textTransform"]>;
type ColorRead = (this: void) => Result<string | undefined>;
type Value<T> = T | ((this: void) => T | undefined);

interface Typography {
    fontFamily: NonNullable<CssV1Style["fontFamily"]>;
    textOutline: NonNullable<CssV1Style["textOutline"]>;
    lineHeight: NonNullable<CssV1Style["lineHeight"]>;
    fontSize: number;
    fontWeight: CssFontWeight;
    textAlign: CssTextAlign;
    textShadow: CssTextShadow;
    textTransform: Transform;
}

type TypographySources = { readonly [Property in keyof Typography]?: Value<Typography[Property]> };
type TextColorDuration = (this: void, change: TextColorStateChange) => number;

interface TextColorMotion {
    readonly change: NonNullable<NativePaintState["colorChange"]>;
    readonly duration: TextColorDuration;
}

export type NativeTextStyle = TypographySources & {
    readonly color?: ColorRead;
    readonly colorMotion?: TextColorMotion;
    readonly buttonTiming?: ButtonPaintTiming;
    readonly shadowEnvironment?: StyleEnvironment;
};

export interface NativeTextHost {
    fontSize?(this: void, text: FontString, size: number): void;
    fontFile?(this: void, weight: CssFontWeight): string | undefined;
    transform?(this: void, mode: Exclude<Transform, "none">, text: string): string;
}

type TextProps = Pick<Element<"text">["props"], "align" | "font" | "fontSize" | "heading">;
type TextRead = string | SecretValue<string>;

const headingSizes = [24, 20, 18, 16, 14, 12];
const alignment = { left: "LEFT", center: "CENTER", right: "RIGHT" } as const;

export function bindEditTextAlign(this: void, edit: FrameMap["EditBox"], scope: RuntimeScope,
    style: NativeStyle | undefined, live?: (this: void) => NativeStyle): Failure | undefined {
    const authored = reveal(style?.textAlign);
    if (authored === undefined) return;
    const tokens = live === undefined ? undefined : style?.styleTokens as OwnedReadonlyArray<CssTokenRecipe> | undefined;
    if (live === undefined || tokens === undefined
        || !tokens.some(recipe => (recipe.path as OwnedReadonlyArray<string | number>)[0] === "textAlign")) {
        edit.SetJustifyH(alignment[authored]);
        return;
    }

    let previous: CssTextAlign | undefined;
    const observed = scope.watchEffect(() => {
        const next = reveal(live().textAlign);
        if (next === undefined || next === previous) return;
        edit.SetJustifyH(alignment[next]);
        previous = next;
    });
    return observed.ok ? undefined : observed;
}

function read<T>(value: Value<T> | undefined): T | undefined {
    // All typography leaf types are ordinary values; functions are live readers.
    return typeof value === "function" ? (value as (this: void) => T | undefined)() : value;
}

/** Carry nearest property sources through the logical JSX mount, including portal branches. */
export function inheritTextStyle(this: void, parent: NativeTextStyle | undefined, style: NativeStyle | undefined,
    environment?: StyleEnvironment, paint?: NativePaintState, color?: Binding<string>,
    live?: (this: void) => NativeStyle, duration?: TextColorDuration, buttonTiming?: ButtonPaintTiming): NativeTextStyle | undefined {
    if (style?.fontSize === undefined && style?.fontWeight === undefined && style?.textAlign === undefined
        && style?.fontFamily === undefined && style?.textOutline === undefined && style?.lineHeight === undefined
        && style?.textShadow === undefined && style?.textTransform === undefined && style?.color === undefined
        && color === undefined && paint?.usesColor !== true && buttonTiming === undefined) return parent;

    function property<Key extends keyof Typography>(name: Key): Value<Typography[Key]> | undefined {
        const initial: Partial<Typography> | undefined = style;
        const inherited: TypographySources | undefined = parent;
        const authored = initial?.[name];
        if (authored === undefined) return inherited?.[name];
        if (live === undefined) return authored;
        return () => {
            const current: Partial<Typography> = live();
            return current[name];
        };
    }

    function colorSource(this: void): Result<string | undefined> {
        const current = paint?.usesColor === true ? paint.evaluate() : undefined;
        if (current?.ok === false) return current;
        const authored = current?.value.color ?? color ?? (live === undefined ? style?.color : live().color);
        if (authored === undefined) return parent?.color?.() ?? ok(undefined);
        const plain = styleValue(authored, isSecret);
        if (!plain.ok || plain.value === undefined) return plain;
        return resolveStyleValue(plain.value, environment);
    }

    const ownColor = color !== undefined || style?.color !== undefined || paint?.usesColor === true;
    const colorChange = paint?.colorChange;
    return {
        fontSize: property("fontSize"),
        fontWeight: property("fontWeight"),
        fontFamily: property("fontFamily"),
        textOutline: property("textOutline"),
        lineHeight: property("lineHeight"),
        textAlign: property("textAlign"),
        textShadow: property("textShadow"),
        textTransform: property("textTransform"),
        shadowEnvironment: style?.textShadow === undefined ? parent?.shadowEnvironment : environment,
        color: ownColor ? colorSource : parent?.color,
        colorMotion: !ownColor ? parent?.colorMotion
            : duration === undefined || colorChange === undefined ? undefined : { change: colorChange, duration },
        buttonTiming: buttonTiming ?? parent?.buttonTiming,
    };
}

function nativeColor(text: FontString): RGBA {
    const [rawRed, rawGreen, rawBlue, rawAlpha] = text.GetTextColor();
    const red = reveal(rawRed), green = reveal(rawGreen), blue = reveal(rawBlue), alpha = reveal(rawAlpha);
    return red === undefined || green === undefined || blue === undefined || alpha === undefined
        ? [1, 1, 1, 1] : [red, green, blue, alpha];
}

/** Subscribe only when a color source is present, and never schedule geometry from a paint write. */
export function bindTextColor(this: void, text: FontString, scope: RuntimeScope, source: ColorRead | undefined,
    onTextPaint?: (this: void, paint: (this: void) => Failure | undefined) => void,
    motion?: TextColorMotion, reduceMotion?: (this: void) => boolean, buttonTiming?: ButtonPaintTiming,
    css?: import("../src/transition").TransitionOptions): Failure | undefined {
    if (source === undefined) return;
    const readColor = source;
    if (buttonTiming !== undefined || css !== undefined) {
        let original: RGBA | undefined;
        return bindColorChannel(scope, readColor, undefined, (r, g, b, a) => {
            original ??= nativeColor(text);
            text.SetTextColor(r, g, b, a);
        }, { buttonTiming, reduceMotion, visible: () => reveal(text.IsVisible()) === true }, () => {
            if (original !== undefined) text.SetTextColor(...original);
            original = undefined;
        }, css);
    }
    let fallback: RGBA | undefined;
    let previous: string | undefined;
    let drawn: Readonly<RGBA> | undefined;
    let target: Readonly<RGBA> | undefined;
    let previousChange: TextColorStateChange | undefined;
    let transition: ColorTransitions<FontString> | undefined;
    const duration = motion === undefined ? undefined : (change: TextColorStateChange) =>
        reveal(text.IsVisible()) === true && reduceMotion?.() !== true ? motion.duration(change) : 0;
    if (duration !== undefined) {
        transition = createStyleTransitions(scope, {
            now: () => api.GetTime(),
            maxStep: 0.05,
            paint: (_, value) => {
                const running = transition?.running(text) === true;
                const finish = running && previousChange !== undefined && duration(previousChange) <= 0;
                if (finish) transition?.cancel(text);
                const next = finish ? target ?? value : value;
                text.SetTextColor(next[0], next[1], next[2], next[3]);
                // The transition owns intermediate samples. Only keep colors that outlive the track.
                if (finish || !running) drawn = target ?? next;
            },
        });
    }
    function apply(force: boolean) {
        const resolved = readColor();
        if (!resolved.ok) return resolved;
        const value = reveal(resolved.value);
        const change = motion?.change();
        const stateChanged = change !== undefined && change !== previousChange;
        previousChange = change;
        if (!force && previous === value) return;
        const next = value === undefined ? fallback : readCssColor(value) ?? fallback;
        if (next !== undefined) {
            fallback ??= nativeColor(text);
            if (transition === undefined) text.SetTextColor(next[0], next[1], next[2], next[3]);
            else {
                target = next;
                const seconds = change !== undefined && !force && drawn !== undefined ? duration?.(change) ?? 0 : 0;
                const failure = !stateChanged && seconds > 0 && transition.running(text)
                    ? transition.retarget(text, next)
                    : transition.start(text, drawn ?? next, next, stateChanged ? seconds : 0, "out");
                if (failure !== undefined) return failure;
            }
        }
        previous = value;
    }
    const watched = scope.watchEffect(() => apply(false));
    if (!watched.ok) return watched;
    onTextPaint?.(() => scope.isActive() ? apply(true) : undefined);
}

function sizeValue(binding: Binding<number>): Result<number | undefined> {
    if (isSecret(binding)) return ok(undefined);
    if (typeof binding === "number") return ok(binding);
    const value = binding.value;
    if (isSecret(value)) return ok(undefined);
    if (typeof value === "number") return ok(value);
    return value.ok && isSecret(value.value) ? ok(undefined) : value;
}

function positiveSize(value: number | undefined): number | undefined {
    const size = reveal(value);
    return size !== undefined && Number.isFinite(size) && size > 0 ? size : undefined;
}

function bindExplicitFontSize(text: FontString, scope: RuntimeScope, source: Exclude<Binding<number>, number>,
    justify: TextProps["align"], host: NativeTextHost,
    onMetrics?: (this: void) => void): Failure | undefined {
    let previous: number | undefined;
    function apply(this: void) {
        if (justify !== undefined) {
            text.SetJustifyH(justify);
            justify = undefined;
        }
        const sizing = sizeValue(source);
        if (!sizing.ok) return sizing;
        const size = positiveSize(sizing.value);
        if (previous === size) return;
        if (size !== undefined) {
            if (host.fontSize !== undefined) host.fontSize(text, size);
            else text.SetTextHeight(size);
            onMetrics?.();
        }
        previous = size;
    }
    return scope.bindEffect(apply);
}

/** Apply typography separately from text, paint transitions, and layout. */
export function bindTextTypography(this: void, text: FontString, scope: RuntimeScope, props: TextProps,
    style: NativeTextStyle | undefined, host: NativeTextHost, onMetrics?: (this: void) => void): Failure | undefined {
    const explicitSize = props.fontSize;
    const align = style && style.textAlign;
    if (typeof explicitSize === "object" && typeof align !== "function"
        && (style === undefined || style.fontWeight === undefined && style.textShadow === undefined
            && style.fontFamily === undefined && style.textOutline === undefined && style.lineHeight === undefined)) {
        let justify = props.align;
        if (justify === undefined && align !== undefined) justify = alignment[align];
        return bindExplicitFontSize(text, scope, explicitSize, justify, host, onMetrics);
    }

    let previousSize: number | undefined;
    let previousFile: string | undefined;
    let previousOutline: Typography["textOutline"] | undefined;
    let previousSpacing: number | undefined;
    let previousAlign: TextProps["align"];
    let previousShadow: CssTextShadow | undefined;
    let previousShadowColor: string | undefined;

    function apply(this: void) {
        const align = read(style?.textAlign);
        const justify = props.align ?? (align === undefined ? undefined : alignment[align]);
        if (justify !== undefined && previousAlign !== justify) text.SetJustifyH(justify);
        previousAlign = justify;

        const sizing = props.fontSize === undefined ? ok(read(style?.fontSize)
            ?? (props.heading === undefined ? undefined : headingSizes[props.heading - 1])) : sizeValue(props.fontSize);
        if (!sizing.ok) return sizing;
        const size = positiveSize(sizing.value);
        const weight = props.font === undefined ? read(style?.fontWeight) : undefined;
        const family = props.font === undefined ? read(style?.fontFamily) : undefined;
        const file = family === undefined ? weight === undefined ? undefined : host.fontFile?.(weight)
            : family[weight === 700 ? "700" : weight === 600 ? "600" : "400"] ?? family["400"] ?? family["600"] ?? family["700"];
        const outline = read(style?.textOutline);
        const line = read(style?.lineHeight);
        let metrics = false;
        if (previousSize !== size || previousFile !== file || previousOutline !== outline) {
            const changeSize = size !== undefined && previousSize !== size;
            if (changeSize && host.fontSize !== undefined && family === undefined) host.fontSize(text, size);
            let fontChanged = false;
            if (file !== undefined || outline !== undefined) {
                const [rawFile, rawHeight, rawFlags] = text.GetFont();
                const height = changeSize && (host.fontSize === undefined || family !== undefined) ? size : reveal(rawHeight);
                const path = file ?? reveal(rawFile);
                const flags = outline === undefined ? reveal(rawFlags)
                    : outline === "thick" ? "THICKOUTLINE" : outline === "outline" ? "OUTLINE" : "";
                if (height !== undefined && Number.isFinite(height) && height > 0 && path !== undefined
                    && (path !== reveal(rawFile) || height !== reveal(rawHeight) || flags !== reveal(rawFlags))) {
                    fontChanged = text.SetFont(path, height, flags);
                    if (!fontChanged && family !== undefined && host.fontSize !== undefined) host.fontSize(text, height);
                }
                if ((outline !== undefined || family !== undefined) && style?.textShadow === undefined) text.SetShadowOffset(0, 0);
            }
            if (changeSize && !fontChanged && host.fontSize === undefined) text.SetTextHeight(size);
            metrics = changeSize || fontChanged;
            previousSize = size;
            previousFile = file;
            previousOutline = outline;
        }
        if (line !== undefined) {
            let height = size;
            if (height === undefined) {
                const [, rawHeight] = text.GetFont();
                height = positiveSize(reveal(rawHeight));
            }
            if (height !== undefined) {
                const spacing = Math.max(0, ("px" in line ? line.px : height * line.factor) - height);
                if (previousSpacing !== spacing) {
                    text.SetSpacing(spacing);
                    previousSpacing = spacing;
                    metrics = true;
                }
            }
        }
        if (metrics) onMetrics?.();

        const shadow = read(style?.textShadow);
        if (shadow === undefined) return;
        const resolved = resolveStyleValue(shadow.color, style?.shadowEnvironment);
        if (!resolved.ok) return resolved;
        if (previousShadow?.x !== shadow.x || previousShadow?.y !== shadow.y) text.SetShadowOffset(shadow.x, -shadow.y);
        const color = reveal(resolved.value);
        if (color !== previousShadowColor) {
            const rgba = color === undefined ? undefined : readCssColor(color);
            if (rgba !== undefined) text.SetShadowColor(rgba[0], rgba[1], rgba[2], rgba[3]);
            else if (previousShadowColor !== undefined) text.SetShadowColor(0, 0, 0, 0);
        }
        previousShadow = shadow;
        previousShadowColor = color;
    }

    const dynamic = typeof props.fontSize === "object" || typeof style?.fontSize === "function"
        || typeof style?.fontFamily === "function" || typeof style?.textOutline === "function" || typeof style?.lineHeight === "function"
        || typeof style?.fontWeight === "function" || typeof style?.textAlign === "function"
        || typeof style?.textShadow === "function" || style?.shadowEnvironment !== undefined;
    if (!dynamic) return apply();
    const watched = scope.watchEffect(apply);
    return watched.ok ? undefined : watched;
}

export interface NativeTextContent {
    set(this: void, value: TextRead): void;
    width(this: void, width: number | undefined): void;
    refresh(this: void): void;
    measureText(this: void): string | undefined;
    watchTransform(this: void, scope: RuntimeScope, onMetrics?: (this: void) => void): Failure | undefined;
}

const ellipsis = "…";
const continuation = luaString.char(128) + "-" + luaString.char(191);
const codePoint = "[^" + continuation + "][" + continuation + "]*";

function fitText(text: FontString, value: string, width: number): string {
    // A shortened native markup packet could leave an unterminated hyperlink or texture command.
    const [markup] = luaString.find(value, "|", 1, true);
    if (value === "" || markup !== undefined) return value;
    const measure = text.GetUnboundedStringWidthForText;
    if (typeof measure !== "function") return value;
    const natural = reveal(text.GetUnboundedStringWidthForText(value));
    if (natural === undefined || natural <= width) return value;
    const dotWidth = reveal(text.GetUnboundedStringWidthForText(ellipsis));
    if (dotWidth === undefined) return value;
    if (dotWidth > width) return "";

    const ends = [0];
    let boundary = 0;
    for (const character of luaString.gmatch(value, codePoint)) {
        boundary += character.length;
        ends.push(boundary);
    }
    let low = 0;
    let high = ends.length - 1;
    while (low < high) {
        const middle = Math.floor((low + high + 1) / 2);
        const candidate = luaString.sub(value, 1, ends[middle]) + ellipsis;
        const measured = reveal(text.GetUnboundedStringWidthForText(candidate));
        if (measured === undefined) return value;
        if (measured <= width) low = middle;
        else high = middle - 1;
    }
    return luaString.sub(value, 1, ends[low]) + ellipsis;
}

function defaultTransform(mode: Exclude<Transform, "none">, text: string): string {
    // Host ports can use locale-aware casing. Restrict the fallback to ASCII letters so Lua locale rules cannot split UTF-8.
    if (mode === "uppercase" || mode === "lowercase") {
        const uppercase = mode === "uppercase";
        const [converted] = luaString.gsub(text, uppercase ? "[a-z]" : "[A-Z]",
            letter => uppercase ? letter.toUpperCase() : letter.toLowerCase());
        return converted;
    }
    const [converted] = luaString.gsub(text, "%S+", word => {
        const [capitalized] = luaString.gsub(word, "^[a-z]", letter => letter.toUpperCase());
        return capitalized;
    });
    return converted;
}

/** Keep readable source separate from the displayed text so resizing can restore the full label. */
export function createTextContent(this: void, text: FontString, local: NativeStyle | undefined,
    style: NativeTextStyle | undefined, host: NativeTextHost, nativeFormatting?: boolean): NativeTextContent | undefined {
    const nowrap = local?.whiteSpace === "nowrap";
    const clip = nowrap && local?.textOverflow === "ellipsis";
    const transform = style?.textTransform;
    if (!nowrap && (transform === undefined || transform === "none")) return;
    if (nowrap) {
        text.SetWordWrap(false);
        text.SetNonSpaceWrap(false);
        text.SetMaxLines(1);
    }
    if (nativeFormatting === true) return;

    let source: string | undefined;
    let formatted: string | undefined;
    let shown: string | undefined;
    let width: number | undefined;
    let fitted = false;

    function paint() {
        if (formatted === undefined) return;
        const next = clip && width !== undefined ? fitText(text, formatted, width) : formatted;
        if (!fitted || shown !== next) text.SetText(next);
        shown = next;
        fitted = true;
    }

    function applyTransform(mode: Transform | undefined) {
        if (source === undefined) return;
        const transformed = mode === undefined || mode === "none" ? source : (host.transform ?? defaultTransform)(mode, source);
        formatted = reveal(transformed) ?? source;
        paint();
    }

    return {
        set(value) {
            if (isSecret(value)) {
                source = formatted = shown = undefined;
                fitted = false;
                text.SetText(value);
                return;
            }
            source = value as string;
            applyTransform(reveal(read(transform)));
        },
        width(next) {
            if (!clip) return;
            const value = reveal(next);
            const known = value !== undefined && Number.isFinite(value) && value >= 0 ? value : undefined;
            if (width === known) return;
            width = known;
            paint();
        },
        refresh: () => paint(),
        measureText: () => formatted,
        watchTransform(scope, onMetrics) {
            if (typeof transform !== "function") return;
            let previous: Transform | undefined;
            const watched = scope.watchEffect(() => {
                const mode = reveal(transform());
                if (mode === previous) return;
                const before = formatted;
                applyTransform(mode);
                if (before !== formatted) onMetrics?.();
                previous = mode;
            });
            return watched.ok ? undefined : watched;
        },
    };
}
