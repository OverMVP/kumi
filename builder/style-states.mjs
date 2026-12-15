import { extendedColor } from "./css-colors.mjs";

const localClass = /^\.([a-z][a-zA-Z0-9]*)$/;
const styleStates = new Set(["hover", "active", "focus", "disabled", "checked"]);
const hexColor = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i;
const rgbaColor = /^rgba\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d*\.?\d+)\s*\)$/i;
const opacity = /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/;
const tokenReference = /^var\((--[a-z][\w-]*)\)$/;
const textureUrl = /^url\(\s*(["'])([^"']+)\1\s*\)$/;
const textureAtlas = /^atlas\(\s*(?:([\w-]+)|(["'])([\w-]+)\2)\s*\)$/;
const pathSegment = /^[\w-](?:[\w. -]*[\w-])?$/;

export function parseLocalStyleSelector(selector) {
    const [base, ...when] = selector.split(":");
    const match = localClass.exec(base);
    if (!match) throw new Error("Expected a single local class in camelCase");

    const seen = new Set();
    for (const state of when) {
        if (!styleStates.has(state) && !/^state\([a-z][\w-]*\)$/.test(state)) throw new Error(`Unsupported style state :${state}`);
        if (seen.has(state)) throw new Error(`Duplicate style state :${state}`);
        seen.add(state);
    }
    return { name: match[1], when };
}

export function parseTexturePath(value) {
    const path = textureUrl.exec(value)?.[2];
    if (path === undefined) return;
    const relative = path.startsWith("./") ? path.slice(2) : path;
    if (relative.split("/").every(segment => pathSegment.test(segment))) return { path };
}

function parseBackgroundImage(value) {
    const atlas = textureAtlas.exec(value);
    return atlas ? { atlas: atlas[1] ?? atlas[3] } : parseTexturePath(value);
}

export function parseStyleColor(value) {
    if (hexColor.test(value)) return value;
    const rgba = rgbaColor.exec(value);
    if (!rgba) return extendedColor(value);
    const [red, green, blue, alpha] = rgba.slice(1).map(Number);
    if (red > 255 || green > 255 || blue > 255 || alpha > 1) return;
    const bytes = alpha === 1 ? [red, green, blue] : [red, green, blue, alpha * 255];
    return "#" + bytes.map(channel => Math.round(channel).toString(16).padStart(2, "0")).join("");
}

function stateOpacity(value) {
    if (opacity.test(value)) return Number(value);
}

const stateProperties = {
    color: ["color", parseStyleColor],
    "background-color": ["backgroundColor", parseStyleColor],
    "border-color": ["borderColor", parseStyleColor],
    opacity: ["opacity", stateOpacity],
    "background-image": ["backgroundImage", parseBackgroundImage],
};

export function supportsStateProperty(property) {
    return Object.hasOwn(stateProperties, property);
}

export function parseStateDeclaration(property, input, tokens) {
    if (!supportsStateProperty(property)) {
        throw new Error(`Unsupported property ${property} in a style state`);
    }
    const [key, parse] = stateProperties[property];
    const token = tokenReference.exec(input)?.[1];
    if (token && !tokens?.has(token)) throw new Error(`Unknown token ${token}`);

    const value = parse(token ? tokens.get(token) : input);
    if (value === undefined) throw new Error(`Invalid value for ${property}: ${input}`);
    return [key, token && parse === parseStyleColor ? `var(${token}, ${value})` : value];
}

// A stable sort preserves declaration order when specificity and disabled match.
export function compareStyleStates(left, right) {
    return left.when.length - right.when.length
        || Number(left.when.includes("disabled")) - Number(right.when.includes("disabled"));
}

export function parseMediaQuery(condition, breakpoints) {
    if (/^\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)$/.test(condition)) return { reducedMotion: true };
    const width = /^\(\s*(min|max)-width\s*:\s*(\d+)px\s*\)$/.exec(condition);
    if (width === null) throw new Error(`Unsupported media query ${condition}`);
    const breakpoint = breakpoints.get(Number(width[2]));
    if (breakpoint === undefined) throw new Error(`Undefined media breakpoint ${width[2]}px`);
    return width[1] === "min" ? { minWidth: breakpoint } : { maxWidth: breakpoint };
}

export const mediaProperties = new Set([
    "color", "background-color", "opacity", "display", "width", "height", "min-width", "min-height", "max-width", "max-height",
    "top", "right", "bottom", "left", "padding", "margin", "gap", "row-gap", "column-gap", "flex-grow", "flex-shrink",
    "flex-basis", "flex-direction", "justify-content", "align-items", "align-self", "justify-items", "grid-template-columns",
    "grid-template-rows", "grid-column", "grid-row", "grid-auto-rows", "align-content", "justify-self", "place-items",
    "place-self", "flex", "flex-wrap", "flex-flow", "order", "aspect-ratio", "grid-template-areas", "grid-area",
]);

export function assertMediaProperties(declarations) {
    for (const declaration of declarations) {
        if (!mediaProperties.has(declaration.prop)) throw declaration.error(`Unsupported property ${declaration.prop} in a media query`);
    }
}
