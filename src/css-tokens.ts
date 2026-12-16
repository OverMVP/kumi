import { cssAnchorPoint } from "./css-anchor";
import type { CssTokenRecipe } from "./css-v1";
import { isIntrinsicWidth, layoutPercent } from "./flex-layout";
import { parseGridPlacement, parseGridTracks } from "./grid-tracks";
import { ownedArray, type OwnedArray, type OwnedLuaArray, type OwnedReadonlyArray, type OwnedRecord } from "./owned-collections";
import { fail, ok, type Result } from "./result";
import { resolveStyleValue, type StyleEnvironment } from "./style-variables";
import { mixCssHex } from "../utils/colors";

type WithRecipes = { readonly styleTokens?: readonly CssTokenRecipe[] };
type Field = string | number;
type Bag = Record<Field, unknown>;

function digit(code: number) { return code >= 48 && code <= 57; }

function decimal(text: string): number | undefined {
    const length = text.length;
    const start = text.startsWith("-") || text.startsWith("+") ? 1 : 0;
    let index = start;
    while (index < length && digit(text.charCodeAt(index))) index += 1;
    const hasWhole = index > start;
    if (index < length && text.charCodeAt(index) === 46) {
        index += 1;
        const fraction = index;
        while (index < length && digit(text.charCodeAt(index))) index += 1;
        if (fraction === index) return;
    } else if (!hasWhole) return;
    if (index < length) {
        const separator = text.charCodeAt(index);
        if (separator !== 69 && separator !== 101) return;
        index += 1;
        if (index < length) {
            const sign = text.charCodeAt(index);
            if (sign === 43 || sign === 45) index += 1;
        }
        const exponent = index;
        while (index < length && digit(text.charCodeAt(index))) index += 1;
        if (exponent === index) return;
    }
    if (index !== length) return;
    const number = Number(text);
    return Number.isFinite(number) ? number : undefined;
}

function pixels(text: string): number | undefined {
    const unit = text.endsWith("px");
    const parsed = decimal(unit ? text.slice(0, -2) : text);
    return unit || parsed === 0 ? parsed : undefined;
}

function whitespace(code: number) { return code === 32 || (code >= 9 && code <= 13); }

function words(text: string): OwnedArray<string> {
    const result = ownedArray<string>();
    let start = 0;
    while (start < text.length) {
        if (whitespace(text.charCodeAt(start))) { start++; continue; }
        let end = start + 1;
        while (end < text.length && !whitespace(text.charCodeAt(end))) end++;
        result.push(text.slice(start, end));
        start = end;
    }
    return result;
}

function color(text: string): string | undefined {
    if ((text.length !== 7 && text.length !== 9) || !text.startsWith("#")) return;
    const lower = text.toLowerCase();
    for (let i = 1; i < lower.length; i++) {
        const code = lower.charCodeAt(i);
        if (!digit(code) && (code < 97 || code > 102)) return;
    }
    return text;
}

function edges(text: string, signed: boolean, side: unknown, inset = false) {
    const tokens = words(text);
    if (tokens.length === 0 || tokens.length > 4) return;
    const sizes: (number | string)[] = [];
    for (const token of tokens) {
        if (inset && token.endsWith("%") && decimal(token.slice(0, -1)) !== undefined) {
            sizes.push(token);
            continue;
        }
        const size = pixels(token);
        if (size === undefined || (!signed && size < 0)) return;
        sizes.push(size);
    }
    if (side === undefined && !signed) return sizes.length === 1 ? sizes[0] : sizes;
    if (typeof side !== "number" || side < 0 || side > 3) return;
    if (side === 0) return sizes[0];
    if (side === 1) return sizes[1] ?? sizes[0];
    if (side === 2) return sizes[2] ?? sizes[0];
    return sizes[3] ?? sizes[1] ?? sizes[0];
}

function edge(text: string, part: unknown): string | number | undefined {
    let width: number | undefined;
    let paint: string | undefined;
    let solid = false;
    for (const token of words(text)) {
        const size = pixels(token);
        const ink = color(token);
        if (size !== undefined && size >= 0 && width === undefined) width = size;
        else if (ink !== undefined && paint === undefined) paint = ink;
        else if (token === "solid" && !solid) solid = true;
        else return;
    }
    if (width === undefined || paint === undefined) return;
    if (part === "width") return width;
    if (part === "color") return paint;
}

function shadow(text: string, part: unknown): string | number | undefined {
    const tokens = words(text);
    if (tokens.length !== 3) return;
    const first = color(tokens[0]);
    const x = pixels(tokens[first === undefined ? 0 : 1]);
    const y = pixels(tokens[first === undefined ? 1 : 2]);
    const ink = first ?? color(tokens[2]);
    if (x === undefined || y === undefined || ink === undefined) return;
    if (part === "x") return x;
    if (part === "y") return y;
    if (part === "color") return ink;
}

function nameChar(code: number) {
    return digit(code) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 45 || code === 95;
}

function image(text: string): { path: string } | { atlas: string } | undefined {
    if (!text.endsWith(")")) return;
    if (text.startsWith("atlas(")) {
        let atlas = text.slice(6, -1).trim();
        const quote = atlas.charAt(0);
        if ((quote === '"' || quote === "'") && atlas.endsWith(quote)) atlas = atlas.slice(1, -1);
        if (atlas === "") return;
        for (let i = 0; i < atlas.length; i++) if (!nameChar(atlas.charCodeAt(i))) return;
        return { atlas };
    }
    if (!text.startsWith("url(")) return;
    const reference = text.slice(4, -1).trim();
    const quote = reference.charAt(0);
    if ((quote !== '"' && quote !== "'") || !reference.endsWith(quote)) return;
    const path = reference.slice(1, -1);
    const relative = path.startsWith("./") ? path.slice(2) : path;
    for (const segment of relative.split("/")) {
        if (segment === "" || !nameChar(segment.charCodeAt(0)) || !nameChar(segment.charCodeAt(segment.length - 1))) return;
        for (let i = 1; i < segment.length - 1; i++) {
            const code = segment.charCodeAt(i);
            if (!nameChar(code) && code !== 32 && code !== 46) return;
        }
    }
    return { path };
}

function decode(raw: string, recipe: CssTokenRecipe): unknown {
    const text = raw.trim();
    const { kind, add, part, values } = recipe;
    const choices = values as OwnedReadonlyArray<Field> | undefined;
    if (kind === "anchorPoint") return cssAnchorPoint(text);
    if (kind === "color") return color(text);
    if (kind === "enum") return choices !== undefined && choices.includes(text) ? text : undefined;
    if (kind === "mathNumber") return decimal(text);
    if (kind === "mathPercent") return text.endsWith("%") ? decimal(text.slice(0, -1)) : undefined;
    if (kind === "insetLength") {
        if (text.endsWith("%") && add === undefined && decimal(text.slice(0, -1)) !== undefined) return text;
        const offset = pixels(text);
        return offset === undefined ? undefined : offset + (add ?? 0);
    }
    if (kind === "backgroundImage") return image(text);
    if (kind === "margin" || kind === "padding") return edges(text, kind === "margin", part);
    if (kind === "inset") return edges(text, true, part, true);
    if (kind === "border") return edge(text, part);
    if (kind === "textShadow") return shadow(text, part);
    if (kind === "gridColumn" || kind === "gridRow") return parseGridPlacement(text) === undefined ? undefined : text;
    if (kind === "size" && add === undefined) {
        const key = (recipe.path as OwnedReadonlyArray<Field>)[0];
        if (text === "auto" && (key === "width" || key === "height" || key === "flexBasis")
            || key === "width" && isIntrinsicWidth(text)) return text;
        if (text.endsWith("%") && (decimal(text.slice(0, -1)) ?? -1) >= 0) return text;
    }
    const length = kind === "length" || kind === "signedLength" || kind === "anchorY" || kind === "positiveLength" || kind === "size" || kind === "radius";
    const number = kind === "fontWeight" && add === undefined && (text === "normal" || text === "bold")
        ? text === "normal" ? 400 : 700 : length ? pixels(text) : decimal(text);
    if (number === undefined) return;
    const value = number + (add ?? 0);
    if (!Number.isFinite(value)) return;
    if (kind === "anchorY") return -value;
    if (kind === "integer" && !Number.isInteger(value)) return;
    if (kind === "positiveLength" && value <= 0) return;
    if (kind === "opacity" && value > 1) return;
    if (kind !== "signedLength" && kind !== "integer" && value < 0) return;
    if (choices !== undefined && !choices.includes(value)) return;
    return value;
}

function replace(target: Bag | unknown[], path: OwnedReadonlyArray<Field>, at: number, value: unknown): void {
    const key = path[at];
    const sequence = Array.isArray(target) && typeof key === "number" ? target as OwnedLuaArray<unknown> : undefined;
    let next = value;
    if (at < path.length - 1) {
        const previous = sequence === undefined ? (target as Bag)[key] : sequence[key as number];
        const copy = Array.isArray(previous) ? [...(previous as OwnedLuaArray<unknown>)]
            : previous === undefined ? {} : { ...(previous as OwnedRecord<Bag>) };
        replace(copy, path, at + 1, value);
        next = copy;
    }
    if (sequence === undefined) (target as Bag)[key] = next;
    else sequence[key as number] = next;
}

function invertedLimits(minimum: unknown, maximum: unknown): boolean {
    if (typeof minimum === "number" && typeof maximum === "number") return minimum > maximum;
    const min = layoutPercent(minimum);
    const max = layoutPercent(maximum);
    return min !== undefined && max !== undefined && min > max;
}

type MixEntry = { from: string; to: string; color: string };
const mixes = new WeakMap<StyleEnvironment, Record<string, MixEntry>>();

function resolveMix(plan: NonNullable<CssTokenRecipe["mix"]>, lookup: StyleEnvironment): Result<string> {
    const from = resolveStyleValue(plan.from, lookup);
    if (!from.ok) return from;
    const to = resolveStyleValue(plan.to, lookup);
    if (!to.ok) return to;
    if (from.value === undefined || to.value === undefined) return fail("Missing color-mix operand");
    let cache = mixes.get(lookup);
    if (cache === undefined) {
        cache = {};
        mixes.set(lookup, cache);
    }
    const previous = cache[plan.key];
    if (previous !== undefined && previous.from === from.value && previous.to === to.value) return ok(previous.color);
    const mixed = mixCssHex(from.value, to.value, plan.left, plan.right);
    if (mixed === undefined) return fail("Invalid color-mix operand");
    cache[plan.key] = { from: from.value, to: to.value, color: mixed };
    return ok(mixed);
}

export function resolveCssTokens<Style extends WithRecipes>(this: void, base: Style, environment?: StyleEnvironment): Result<Style> {
    const recipes = base.styleTokens as OwnedReadonlyArray<CssTokenRecipe> | undefined;
    if (recipes === undefined || environment === undefined) return ok(base);
    let values: Bag | undefined;
    // Token names start with "--". A plain table avoids Lua Map descriptors; false records a missing value.
    const sourced: Record<string, string | false | undefined> = {};
    for (const recipe of recipes) {
        if (recipe.mix !== undefined) {
            const result = resolveMix(recipe.mix, environment);
            if (!result.ok) return result;
            if (result.value !== recipe.fallback) {
                values ??= { ...(base as OwnedRecord<Style>) };
                replace(values, recipe.path as OwnedReadonlyArray<Field>, 0, result.value);
            }
            continue;
        }
        let token = sourced[recipe.token];
        if (token === undefined) {
            const authored = environment(recipe.token);
            if (!authored.ok) return authored;
            token = authored.value ?? false;
            sourced[recipe.token] = token;
        }
        if (token === false && recipe.fallbackExpression !== undefined) {
            const fallback = resolveStyleValue(recipe.fallbackExpression, environment);
            if (!fallback.ok) return fallback;
            token = fallback.value ?? false;
        }
        if (token === false || token === recipe.source) continue;
        const path = recipe.path as OwnedReadonlyArray<Field>;
        const source = recipe.kind === "gridTracks" ? token.trim() : undefined;
        const tracks = source === undefined ? undefined : parseGridTracks(source, path[0] === "gridTemplateColumns");
        const parsed = source === undefined ? decode(token, recipe) : tracks === undefined ? undefined : source;
        if (parsed === undefined) return fail(`Invalid CSS token ${recipe.token} for ${path.join(".")}: ${token.slice(0, 80)}`);
        if (parsed === recipe.fallback) continue;
        values ??= { ...(base as OwnedRecord<Style>) };
        // Keep validation's parsed template on this style only. The next layout can consume it directly.
        if (tracks !== undefined) values[String(path[0]) + "Plan"] = { source, tracks };
        replace(values, path, 0, parsed);
    }
    if (values === undefined) return ok(base);
    const { minWidth, maxWidth, minHeight, maxHeight } = values;
    if (invertedLimits(minWidth, maxWidth)) return fail("CSS min-width exceeds max-width");
    if (invertedLimits(minHeight, maxHeight)) return fail("CSS min-height exceeds max-height");
    return ok(values as Style);
}

export function mergeCssTokens(this: void, previous: readonly CssTokenRecipe[] | undefined,
    next: WithRecipes): readonly CssTokenRecipe[] | undefined {
    if (previous === undefined) return next.styleTokens;
    const fields = next as Bag;
    const retained = ownedArray<CssTokenRecipe>();
    for (const recipe of previous as OwnedReadonlyArray<CssTokenRecipe>) {
        const path = recipe.path as OwnedReadonlyArray<Field>;
        if (fields[path[0]] === undefined) retained.push(recipe);
    }
    const added = next.styleTokens as OwnedReadonlyArray<CssTokenRecipe> | undefined;
    if (added !== undefined) {
        for (const recipe of added) retained.push(recipe);
        return retained;
    }
    return retained.length > 0 ? retained : undefined;
}
