import ts from "typescript";
import { sdkDataModule } from "./sdk-data.mjs";
import { areaName, gridAreas } from "./grid-areas.mjs";
import { lengthMath } from "./css-math.mjs";
import { colorMix } from "./css-colors.mjs";
import { argumentsOf, parseLinearGradient } from "./css-gradients.mjs";
import { clipShape, rasterGradient } from "./css-raster.mjs";
import { parseStateDeclaration, parseStyleColor, parseTexturePath, supportsStateProperty } from "./style-states.mjs";

// Hosts can restrict this range to their own mask library.
export const cssRadii = Object.freeze(Array.from({ length: 71 }, (_, radius) => radius));
export const cssFontWeights = Object.freeze([400, 600, 700]);

const sides = ["top", "right", "bottom", "left"];
const sidesByProperty = new Map(sides.flatMap((side, index) => [
    ["margin-" + side, ["margin", index]], [side, [side]], ["border-" + side, ["border", side]],
]));
// Longhand border parts: `border-width`, `border-color` and their per-side forms.
const borderParts = new Map([["border-width", ["width"]], ["border-color", ["color"]],
    ...sides.flatMap(side => [["border-" + side + "-width", ["width", side]], ["border-" + side + "-color", ["color", side]]])]);
const ordered = new Set(["margin", "border", "inset", "border-style", ...borderParts.keys(), ...sidesByProperty.keys()]);
const decimal = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
const unitlessNumber = new RegExp(`^[+-]?${decimal}$`);
const pixels = new RegExp(`^[+-]?${decimal}px$`);
const variable = String.raw`var\(\s*(--[\w-]+)\s*\)`;
const reference = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]+))?\)$/u;
const arithmetic = new RegExp(`^calc\\(\\s*${variable}\\s+([+-])\\s+(${decimal})(px)?\\s*\\)$`);

function numberIn(value, unit) {
    const length = unit === "px" && pixels.test(value);
    if (!length && !unitlessNumber.test(value)) return;
    const number = Number(length ? value.slice(0, -2) : value);
    if (Number.isFinite(number) && (unit === "" || length || number === 0)) return number;
}

function numeric(kind, unit, accepts, values, alias) {
    return {
        kind, unit, values, accepts,
        parse(value) {
            const number = alias?.(value) ?? numberIn(value, unit);
            if (number !== undefined && accepts(number)) return number;
        },
    };
}

const length = numeric("length", "px", value => value >= 0);
const signedLength = numeric("signedLength", "px", () => true);
const { cssAnchorPoint } = await sdkDataModule(ts, "../src/css-anchor.ts");
const anchorPoint = { kind: "anchorPoint", parse: cssAnchorPoint };
const anchorConflict = /^(?:position|inset|top|right|bottom|left|transform|margin(?:-.*)?)$/;

// Validate the grammar in the editor even when the file imports its variable defaults.
export function parseAnchor(source) {
    const [point, x, y, extra] = pieces(source);
    if ((!cssAnchorPoint(point) && !reference.test(point)) || extra !== undefined || (x === undefined) !== (y === undefined))
        throw new Error("Expected -kumi-anchor: <point> [<x> <y>] (for example center 0 120px)");
    for (const offset of [x, y]) {
        if (offset !== undefined && signedLength.parse(offset) === undefined && !reference.test(offset) && !arithmetic.test(offset))
            throw new Error("Anchor offsets require px, zero or a CSS length variable");
    }
    return { point, x, y };
}
const positiveLength = numeric("positiveLength", "px", value => value > 0);
const percent = new RegExp(`^${decimal}%$`);
const insetLength = { ...signedLength, kind: "insetLength", parse: value =>
    percent.test(value.replace(/^[+-]/, "")) ? value : signedLength.parse(value) };
// Keep percentages as authored strings until there is a containing box to resolve them against.
const dimension = { ...length, kind: "size", parse(value) {
    if (percent.test(value)) {
        const ratio = Number(value.slice(0, -1));
        return Number.isFinite(ratio) && ratio >= 0 ? value : undefined;
    }
    return length.parse(value);
} };
const size = { ...dimension, parse: value => value === "auto" ? value : dimension.parse(value) };
const width = { ...size, parse: value => ["fit-content", "min-content", "max-content"].includes(value) ? value : size.parse(value) };
const number = numeric("number", "", value => value >= 0);
const integer = numeric("integer", "", Number.isInteger);
const opacity = numeric("opacity", "", value => value >= 0 && value <= 1);
const columns = Array.from({ length: 10 }, (_, index) => index + 1);
const columnCount = numeric("integer", "", value => columns.includes(value), columns);
const color = { kind: "color", parse: parseStyleColor };
function position(value) {
    let [x, y, extra] = value.split(/\s+/);
    if (extra) return;
    if (x === "top" || x === "bottom" || y === "left" || y === "right") [x, y] = [y, x];
    function unit(part, start, end) {
        if (!part || part === "center") return 0.5;
        if (part === start) return 0;
        if (part === end) return 1;
        return percent.test(part) ? parseFloat(part) / 100 : NaN;
    }
    const point = [unit(x, "left", "right"), unit(y, "top", "bottom")];
    if (point.every(Number.isFinite)) return point;
}
const gradientColor = { kind: "color", parse: value => {
    if (value === "transparent") return "#00000000";
    if (value === "black") return "#000000";
    if (value === "white") return "#ffffff";
    return parseStyleColor(value);
} };
const image = {
    kind: "backgroundImage",
    parse(value) {
        try { return parseStateDeclaration("background-image", value)[1]; }
        catch { return undefined; }
    },
};

const keywords = (...values) => ({ kind: "enum", values, parse: value => values.includes(value) ? value : undefined });
const distribution = ["flex-start", "start", "center", "end", "flex-end", "space-between", "space-around", "space-evenly", "stretch"];
const alignment = ["flex-start", "center", "flex-end", "stretch"];
const scalarProperties = {
    "font-family": ["fontFamily", { parse: value => /^["']?([\w -]+)["']?$/.exec(value)?.[1] }],
    "line-height": ["lineHeight", { parse(value) {
        const px = positiveLength.parse(value);
        if (px !== undefined) return { px };
        const factor = number.parse(value);
        if (factor > 0) return { factor };
    } }],
    "line-clamp": ["lineClamp", { parse: value => /^[1-9]\d*$/.test(value) ? Number(value) : undefined }],
    "text-outline": ["textOutline", keywords("none", "outline", "thick")],
    color: ["color", color],
    "background-color": ["backgroundColor", color],
    "object-fit": ["objectFit", keywords("fill", "contain", "cover")],
    "object-position": ["objectPosition", { parse: position }],
    "background-size": ["backgroundSize", keywords("cover", "contain")],
    "background-position": ["backgroundPosition", { parse: position }],
    "mix-blend-mode": ["blendMode", { parse: value => ({ normal: "BLEND", "plus-lighter": "ADD", multiply: "MOD" })[value] }],
    filter: ["grayscale", { parse: value => /^(?:none|grayscale\(0%?\))$/.test(value) ? false
        : /^grayscale\((?:100%|1)?\)$/.test(value) ? true : undefined }],
    "-kumi-tint": ["color", color],
    "-kumi-mirror": ["mirror", keywords("x", "y", "both")],
    "background-image": ["backgroundImage", image],
    opacity: ["opacity", opacity],
    position: ["position", keywords("static", "relative", "absolute")],
    width: ["width", width],
    height: ["height", size],
    "min-width": ["minWidth", dimension],
    "max-width": ["maxWidth", dimension],
    "min-height": ["minHeight", dimension],
    "max-height": ["maxHeight", dimension],
    "font-size": ["fontSize", positiveLength],
    "text-align": ["textAlign", keywords("left", "center", "right")],
    "text-transform": ["textTransform", keywords("none", "uppercase", "lowercase", "capitalize")],
    "text-overflow": ["textOverflow", keywords("ellipsis")],
    "white-space": ["whiteSpace", keywords("nowrap")],
    display: ["display", keywords("block", "inline", "inline-block", "flex", "grid", "none")],
    overflow: ["overflow", keywords("hidden", "scroll")],
    gap: ["gap", length],
    columns: ["columns", columnCount],
    "max-scale": ["maxScale", number],
    "z-index": ["zIndex", integer],
    "flex-direction": ["flexDirection", keywords("row", "column", "row-reverse", "column-reverse")],
    order: ["order", integer],
    "grid-template-areas": ["gridTemplateAreas", { parse: gridAreas }],
    "grid-area": ["gridArea", { parse: areaName }],
    "container-type": ["containerType", keywords("inline-size")],
    "container-name": ["containerName", { parse: value => /^[a-zA-Z_][\w-]*$/.test(value) ? value : undefined }],
    "aspect-ratio": ["aspectRatio", { parse: source => {
        const parts = source.split("/");
        if (parts.length > 2) return;
        const width = numberIn(parts[0].trim(), "");
        const height = numberIn(parts[1]?.trim() ?? "1", "");
        if (width > 0 && height > 0 && Number.isFinite(width / height)) return width / height;
    } }],
    "flex-wrap": ["flexWrap", keywords("nowrap", "wrap")],
    "justify-content": ["justifyContent", keywords(...distribution)],
    "align-items": ["alignItems", keywords(...alignment, "start", "end")],
    "align-self": ["alignSelf", keywords("auto", ...alignment, "start", "end")],
    "align-content": ["alignContent", keywords(...distribution)],
    "justify-self": ["justifySelf", keywords("auto", "start", "center", "end", "stretch")],
    "flex-grow": ["flexGrow", number],
    "flex-shrink": ["flexShrink", number],
    "flex-basis": ["flexBasis", size],
    "row-gap": ["rowGap", length],
    "column-gap": ["columnGap", length],
    "justify-items": ["justifyItems", keywords("start", "center", "end", "stretch")],
};

function pieces(source) {
    const words = [];
    let start = 0;
    let quote;
    let depth = 0;
    for (let index = 0; index < source.length; index++) {
        const char = source[index];
        if (quote !== undefined) {
            if (char === quote) quote = undefined;
        } else if (char === '"' || char === "'") quote = char;
        else if (char === "(") depth++;
        else if (char === ")") {
            if (--depth < 0) return [];
        } else if (depth === 0 && /\s/.test(char)) {
            if (index > start) words.push(source.slice(start, index));
            start = index + 1;
        }
    }
    if (depth !== 0 || quote !== undefined) return [];
    if (source.length > start) words.push(source.slice(start));
    return words;
}

// The same parser validates runtime variables and prepares static styles.
const { parseGridTracks, parseGridPlacement } = await sdkDataModule(ts, "../src/grid-tracks.ts");
const gridTracks = { kind: "gridTracks", parse: value => parseGridTracks(value) ? value : undefined };
const gridColumns = { kind: "gridTracks", parse: value => parseGridTracks(value, true) ? value : undefined };
const placement = { kind: "gridColumn", parse: value => parseGridPlacement(value) ? value : undefined };

function flexParts(source, tokens) {
    if (source === "none") return ["0", "0", "auto"];
    if (source === "auto") return ["1", "1", "auto"];
    if (source === "initial") return ["0", "1", "auto"];
    const parts = pieces(source);
    if (!parts.length || parts.length > 3) return;
    let basis;
    if (!bind(parts[0], number, tokens)) basis = parts.shift();
    else if (parts.length === 3 || (parts.length === 2 && !bind(parts[1], number, tokens))) basis = parts.pop();
    if (parts.length > 2) return;
    return [parts[0] ?? "1", parts[1] ?? "1", basis ?? "0%"];
}

function resolveToken(tokens, name, fallback, chain) {
    const raw = chain.has(name) ? undefined : tokens.get(name)?.trim();
    if (raw !== undefined) {
        const alias = reference.exec(raw);
        if (!alias) return raw;
        chain.add(name);
        const value = resolveToken(tokens, alias[1], alias[2], chain);
        chain.delete(name);
        if (value !== undefined) return value;
    }
    if (fallback === undefined) return;
    const alias = reference.exec(fallback.trim());
    return alias ? resolveToken(tokens, alias[1], alias[2], chain) : fallback.trim();
}

function tokenValue(tokens, name, fallback) {
    const value = resolveToken(tokens, name, fallback, new Set());
    if (value === undefined) throw new Error(`Unknown token ${name} or unresolved reference`);
    return value;
}

function bind(input, spec, tokens) {
    if ((spec.kind === "size" || spec.kind === "insetLength") && /^(calc|min|max|clamp)\(/.test(input) && !arithmetic.test(input)) {
        let plan;
        try { plan = lengthMath(input, (name, fallback) => tokenValue(tokens, name, fallback)); }
        catch (error) {
            if (error.message.startsWith("Unknown token")) throw error;
            return;
        }
        if (typeof plan?.value === "number" && spec.kind === "size" && plan.value < 0) return;
        return plan;
    }
    const [, token, fallback] = reference.exec(input) ?? [];
    const calc = arithmetic.exec(input);
    if (calc) {
        const [, name, operation, amount, unit = ""] = calc;
        const raw = tokenValue(tokens, name);
        if (spec.unit === undefined || unit !== spec.unit) return;
        const base = numberIn(raw, unit);
        if (base === undefined) return;
        const add = Number(amount) * (operation === "+" ? 1 : -1);
        const value = base + add;
        if (!Number.isFinite(value) || !spec.accepts(value)) return;
        return { value, token: name, source: raw, kind: spec.kind, add, values: spec.values };
    }
    const source = token === undefined ? input : tokenValue(tokens, token, fallback);
    if (spec.kind === "color") {
        if (source.toLowerCase() === "currentcolor") return { value: "#ffffff", token: "--kumi-current-color", kind: "color" };
        if (source.startsWith("color-mix(")) {
            return colorMix(source, text => {
                if (text.startsWith("color-mix(")) return;
                const ref = reference.exec(text);
                if (ref && tokenValue(tokens, ref[1], ref[2]).startsWith("color-mix(")) return;
                return bind(text, spec, tokens);
            });
        }
    }
    const value = spec.parse(source);
    if (value === undefined) return;
    return token === undefined || spec.kind === undefined ? { value }
        : { value, token, source, fallbackExpression: fallback?.trim(), kind: spec.kind, values: spec.values };
}

function rectangle(values) {
    const [top, right = top, bottom = top, left = right] = values;
    return [top, right, bottom, left];
}

function readInsets(source, read) {
    const words = pieces(source);
    if (words.length < 1 || words.length > 4) return;
    const resolved = words.map(read);
    if (resolved.every(value => value !== undefined)) return resolved;
}

function readBorder(source, read) {
    const words = pieces(source);
    if (words.length < 2 || words.length > 3) return;
    let width;
    let paint;
    let solid = false;
    for (const word of words) {
        if (width === undefined && (width = read(word, length)) !== undefined) continue;
        if (paint === undefined && (paint = read(word, color)) !== undefined) continue;
        if (!solid && read(word, solidKeyword) !== undefined) { solid = true; continue; }
        return;
    }
    if (width !== undefined && paint !== undefined) return { width, color: paint };
}

const solidKeyword = keywords("solid");

function readShadow(source, read) {
    const words = pieces(source);
    if (words.length !== 3) return;
    const colorLast = read(words[2], color);
    const paint = colorLast ?? read(words[0], color);
    const x = read(words[colorLast === undefined ? 1 : 0], signedLength);
    const y = read(words[colorLast === undefined ? 2 : 1], signedLength);
    if (paint !== undefined && x !== undefined && y !== undefined) return { x, y, color: paint };
}

function compound(source, kind, parse, keys, tokens) {
    const [, token, fallback] = reference.exec(source) ?? [];
    if (token === undefined) return parse(source, (input, spec) => bind(input, spec, tokens));
    const resolved = tokenValue(tokens, token, fallback);
    const value = parse(resolved, (input, spec) => spec.parse(input));
    if (value === undefined) return;
    return Object.fromEntries(keys.map(part => [part, {
        value: value[part], token, source: resolved, fallbackExpression: fallback?.trim(), kind, part,
    }]));
}

function compileInsets(source, property, spec, tokens) {
    const [, token, fallback] = reference.exec(source) ?? [];
    if (token === undefined) return readInsets(source, input => bind(input, spec, tokens));
    const resolved = tokenValue(tokens, token, fallback);
    const values = readInsets(resolved, input => spec.parse(input));
    if (values === undefined) return;
    const binding = { token, source: resolved, fallbackExpression: fallback?.trim(), kind: property };
    if (property === "padding" && values.length === 1) return [{ ...binding, value: values[0] }];
    return rectangle(values).map((value, part) => ({ ...binding, value, part }));
}

function declarationError(declaration, message) {
    return typeof declaration.error === "function" ? declaration.error(message) : new Error(message);
}

const weightAlias = value => value === "normal" ? 400 : value === "bold" ? 700 : undefined;

export class UnsupportedProperty extends Error {}

/** Compile PostCSS-style ordered {prop, value, error?} records to one native style or state paint. */
export function compileCssDeclarations(declarations, {
    tokens = new Map(), legacyProperties = {}, radii = cssRadii, fontWeights = cssFontWeights, state = false, reactive = false,
} = {}) {
    const allowedRadii = [...radii];
    const allowedWeights = [...fontWeights];
    const bounds = new Map();
    const recipes = new Map();
    const seen = new Set();
    const output = {};

    function write(path, resolved, live = true) {
        let parent = output;
        for (let index = 0; index < path.length - 1; index++) {
            const key = path[index];
            parent = parent[key] ??= typeof path[index + 1] === "number" ? [] : {};
        }
        const { value, token, source, fallbackExpression, kind, add, part, values } = resolved;
        parent[path.at(-1)] = value;
        const key = JSON.stringify(path);
        if (path.length === 1 && recipes.size) {
            for (const [k, old] of recipes) if (old.path[0] === path[0] && old.path.length > 1) recipes.delete(k);
        }
        if (resolved.operands) for (const operand of resolved.operands) {
            const fullPath = [...path, ...operand.path];
            recipes.set(JSON.stringify(fullPath), { ...operand, path: fullPath });
        }
        if (resolved.operands?.some(operand => !operand.path.length)) return;
        if (live && token !== undefined) {
            recipes.set(key, { path, token, kind, fallback: value, source,
                ...(resolved.mix === undefined ? {} : { mix: resolved.mix }),
                ...(fallbackExpression === undefined ? {} : { fallbackExpression }),
                ...(add === undefined ? {} : { add }), ...(part === undefined ? {} : { part }),
                ...(values === undefined ? {} : { values }) });
        } else recipes.delete(key);
    }

    function declare(property, source) {
        if (property === "-kumi-anchor") {
            const { point, x, y } = parseAnchor(source);
            const at = bind(point, anchorPoint, tokens);
            if (!at) return false;
            write(["anchor", "point"], at);
            if (x === undefined) return true;
            const horizontal = bind(x, signedLength, tokens), vertical = bind(y, signedLength, tokens);
            if (!horizontal || !vertical) return false;
            write(["anchor", "x"], horizontal);
            // CSS grows downwards. SetPoint and the cached fallback use native Y.
            write(["anchor", "y"], { ...vertical, kind: "anchorY", value: -vertical.value || 0 });
            return true;
        }
        if (property === "background-image") {
            const layers = argumentsOf("layers(" + source + ")", "layers");
            if (layers && layers.length > 1) {
                if (state || layers.length > 8) return false;
                const images = layers.map(value => compileCssDeclarations([{ prop: property, value }], { tokens }).backgroundImage);
                output.backgroundImage = images.pop();
                output.backgroundLayers = images.reverse();
                return true;
            }
        }
        if (property === "color" && source.toLowerCase() === "currentcolor") return true;
        if (property === "gap" || property === "place-items" || property === "place-self") {
            const parts = pieces(source);
            if (!parts.length || parts.length > 2) return false;
            if (property !== "gap") {
                const suffix = property.slice(5);
                return declare("align" + suffix, parts[0]) && declare("justify" + suffix, parts[1] ?? parts[0]);
            }
            if (parts.length === 2) return declare("row-gap", parts[0]) && declare("column-gap", parts[1]);
            for (const key of ["rowGap", "columnGap"]) {
                delete output[key];
                recipes.delete(JSON.stringify([key]));
            }
        }
        if (property === "flex") {
            const parts = flexParts(source, tokens);
            return !!parts && declare("flex-grow", parts[0]) && declare("flex-shrink", parts[1]) && declare("flex-basis", parts[2]);
        }
        if (property === "flex-flow") {
            const parts = pieces(source);
            if (!parts.length || parts.length > 2) return false;
            if (["wrap", "nowrap"].includes(parts[0])) parts.reverse();
            if (parts.length === 1 && ["wrap", "nowrap"].includes(parts[0])) parts.unshift("row");
            return declare("flex-direction", parts[0]) && declare("flex-wrap", parts[1] ?? "nowrap");
        }
        if (property === "mask-image" || property === "clip-path") {
            if (output.maskImage) throw new Error("Use one mask-image or clip-path per texture");
            const shape = property === "clip-path" ? clipShape(source) : undefined;
            const value = property === "mask-image" ? parseTexturePath(source) ?? rasterGradient(source, gradientColor.parse, true)
                : shape ? { raster: shape } : undefined;
            if (value === undefined) return false;
            write(["maskImage"], { value });
            return true;
        }
        if (property === "background-image" && /^(linear|radial)-gradient\(/.test(source)) {
            const value = parseLinearGradient(source, input => {
                const stop = bind(input, gradientColor, tokens);
                if (stop === undefined || stop.mix || stop.token === "--kumi-current-color") return;
                if (stop.token === undefined) return stop.value;
                return `var(${stop.token}, ${stop.fallbackExpression ?? stop.value})`;
            }) ?? rasterGradient(source, text => {
                const color = bind(text, gradientColor, tokens);
                return color?.token === undefined ? color?.value : undefined;
            });
            if (value === undefined) return false;
            write(["backgroundImage"], { value });
            return true;
        }
        if (state && property === "border-color") {
            const resolved = bind(source, color, tokens);
            if (resolved === undefined) return false;
            write(["borderColor"], resolved);
            return true;
        }
        const side = sidesByProperty.get(property);
        if ((property === "border" || side?.[0] === "border") && /^(none|0|0px)$/u.test(source)
            || property === "border-style" && source === "none") {
            // No border: zero widths need no color, and they replace a border from an earlier class.
            for (const edge of side ? [side[1]] : sides) {
                write(["border", edge, "width"], { value: 0 }, false);
                if (output.border[edge].color !== undefined) delete output.border[edge].color;
                recipes.delete(JSON.stringify(["border", edge, "color"]));
            }
            return true;
        }
        if (property === "border-style") return source === "solid";
        const part = borderParts.get(property);
        if (part !== undefined) {
            const [field, edge] = part;
            const spec = field === "width" ? length : color;
            const words = edge === undefined ? pieces(source) : [source];
            if (words.length < 1 || words.length > 4) return false;
            const values = words.map(word => bind(word, spec, tokens));
            if (values.some(value => value === undefined)) return false;
            if (edge !== undefined) write(["border", edge, field], values[0]);
            else rectangle(values).forEach((value, index) => write(["border", sides[index], field], value));
            return true;
        }
        if (property === "border" || side?.[0] === "border") {
            const fields = compound(source, "border", readBorder, ["width", "color"], tokens);
            if (fields === undefined) return false;
            for (const edge of side ? [side[1]] : sides) {
                write(["border", edge, "width"], fields.width);
                write(["border", edge, "color"], fields.color);
            }
            return true;
        }
        if (property === "box-shadow") {
            const parts = pieces(source);
            if (parts.length < 3 || parts.length > 5) return false;
            const paint = bind(parts.pop(), color, tokens);
            const [x, y, blur = 0, spread = 0] = parts.map(word => signedLength.parse(word));
            if (!paint || ![x, y, blur, spread].every(Number.isFinite) || blur < 0 || blur > 48 || Math.abs(spread) > 48) return false;
            output.boxShadow = { x, y, blur, spread };
            write(["boxShadow", "color"], paint);
            return true;
        }
        if (property === "outline") {
            const fields = readBorder(source, (word, spec) => bind(word, spec, tokens));
            if (!fields) return false;
            write(["outline", "width"], fields.width);
            write(["outline", "color"], fields.color);
            return true;
        }
        if (property === "outline-offset") {
            if (source.includes("%")) return false;
            const value = bind(source, insetLength, tokens);
            if (!value) return false;
            write(["outlineOffset"], value);
            return true;
        }
        if (property === "border-image") {
            const [url, slice, mode = "stretch", extra] = pieces(source);
            const image = parseTexturePath(url);
            if (!image || extra || mode !== "stretch" || !/^[1-9]\d*$/.test(slice) || Number(slice) > 512) return false;
            output.borderImage = { ...image, slice: Number(slice) };
            return true;
        }
        const corner = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"].indexOf(property);
        if (corner !== -1 || property === "border-radius" && pieces(source).length > 1) {
            const radii = pieces(source).map(word => length.parse(word));
            if (!radii.length || radii.length > (corner < 0 ? 4 : 1)
                || !radii.every(r => Number.isInteger(r) && r <= 48)) return false;
            if (recipes.has('["borderRadius"]')) throw new Error("Per-corner radii require static geometry");
            if (corner < 0) output.radii = rectangle(radii);
            else (output.radii ??= Array(4).fill(output.borderRadius ?? 0))[corner] = radii[0];
            delete output.borderRadius;
            return true;
        }
        if (property === "text-shadow") {
            const fields = compound(source, "textShadow", readShadow, ["x", "y", "color"], tokens);
            if (fields === undefined) return false;
            for (const field of ["x", "y", "color"]) write(["textShadow", field], fields[field]);
            return true;
        }
        if ((property === "margin" || side?.[0] === "margin") && /(^|\s)auto(\s|$)/.test(source.trim())) {
            // `auto` margins: the numeric sides stay margins, the auto ones are flags that center an absolute box.
            const words = source.trim().split(/\s+/);
            if (side?.[0] === "margin" ? words.length !== 1 : words.length < 1 || words.length > 4) return false;
            const flags = output.autoMargin ? [...output.autoMargin] : [false, false, false, false];
            const parts = side?.[0] === "margin" ? [[side[1], words[0]]] : rectangle(words).map((word, index) => [index, word]);
            for (const [index, word] of parts) {
                if (word === "auto") {
                    flags[index] = true;
                    continue;
                }
                const resolved = bind(word, signedLength, tokens);
                if (resolved === undefined) return false;
                flags[index] = false;
                output.margin ??= [0, 0, 0, 0];
                write(["margin", index], resolved);
            }
            write(["autoMargin"], { value: flags }, false);
            return true;
        }
        if (property === "margin" || property === "padding" || property === "inset") {
            const values = compileInsets(source, property, property === "padding" ? length : property === "inset" ? insetLength : signedLength, tokens);
            if (values === undefined) return false;
            if (property === "padding") {
                if (values.length === 1) write(["padding"], values[0]);
                else values.forEach((value, index) => write(["padding", index], value));
            } else rectangle(values).forEach((value, index) => write(property === "inset" ? [sides[index]] : ["margin", index], value));
            return true;
        }
        if (side) {
            const resolved = bind(source, side[0] === "margin" ? signedLength : insetLength, tokens);
            if (resolved === undefined) return false;
            if (side[0] === "margin") output.margin ??= [0, 0, 0, 0];
            write(side, resolved);
            return true;
        }

        let entry;
        if (property === "border-radius") {
            delete output.radii;
            entry = ["borderRadius", numeric("radius", "px", value => allowedRadii.includes(value), allowedRadii)];
        } else if (property === "font-weight") {
            entry = ["fontWeight", numeric("fontWeight", "", value => allowedWeights.includes(value), allowedWeights, weightAlias)];
        } else if (Object.hasOwn(scalarProperties, property)) entry = scalarProperties[property];
        else if (Object.hasOwn(legacyProperties, property)) {
            const [key, parse] = legacyProperties[property];
            const kind = property === "grid-column" ? "gridColumn" : property.startsWith("grid-template-") ? "gridTracks" : undefined;
            entry = [key, { kind, parse }];
        } else if (property === "grid-template-columns") entry = ["gridTemplateColumns", gridColumns];
        else if (property === "grid-template-rows") entry = ["gridTemplateRows", gridTracks];
        else if (property === "grid-auto-rows") entry = ["gridAutoRows", gridTracks];
        else if (property === "grid-column") entry = ["gridColumn", placement];
        else if (property === "grid-row") entry = ["gridRow", { ...placement, kind: "gridRow" }];
        if (!entry) throw new UnsupportedProperty(`Unsupported property ${property}`);
        const [key, spec] = entry;
        const resolved = bind(source, spec, tokens);
        if (resolved === undefined) return false;
        const { value, token, fallbackExpression } = resolved;
        if ((key === "color" || key === "backgroundColor") && token !== undefined && !resolved.mix && token !== "--kumi-current-color") {
            write([key], { value: `var(${token}, ${fallbackExpression ?? value})` });
        }
        else write([key], resolved, key !== "overflow");
        if (spec === gridTracks || spec === gridColumns) {
            output[key + "Plan"] = { source: value, tracks: parseGridTracks(value, spec === gridColumns) };
        }
        return true;
    }

    let borderDeclaration;
    let centered;
    for (const declaration of declarations) {
        const { prop } = declaration;
        if (prop.startsWith("border") && prop !== "border-radius") borderDeclaration = declaration;
        try {
            if (state && !supportsStateProperty(prop)) throw new Error(`Unsupported property ${prop} in a style state`);
            if (reactive && prop === "overflow") throw new Error("Overflow is fixed at mount");
            if (seen.has(prop) && !ordered.has(prop)) throw new Error(`Duplicate property ${prop}`);
            if (prop === "transform" && /^translate\(\s*-50%\s*,\s*-50%\s*\)$/.test(declaration.value.trim())) {
                centered = declaration;
                seen.add(prop);
                continue;
            }
            if (!declare(prop, declaration.value.trim())) {
                const hint = prop === "border-radius" ? ` (allowed radii: ${allowedRadii.map(value => `${value}px`).join(", ")})`
                    : prop === "font-weight" ? ` (allowed weights: ${allowedWeights.join(", ")})` : "";
                throw new Error(`Invalid value for ${prop}: ${declaration.value}${hint}`);
            }
        } catch (error) {
            if (typeof declaration.error !== "function") throw error;
            throw declarationError(declaration, error.message);
        }
        seen.add(prop);
        if (/^(min|max)-(width|height)$/.test(prop)) bounds.set(prop, declaration);
    }

    for (const [axis, min, max] of [["width", output.minWidth, output.maxWidth], ["height", output.minHeight, output.maxHeight]]) {
        const invertedPixels = typeof min === "number" && typeof max === "number" && min > max;
        const invertedPercent = typeof min === "string" && typeof max === "string" && Number(min.slice(0, -1)) > Number(max.slice(0, -1));
        if (!invertedPixels && !invertedPercent) continue;
        const unit = invertedPixels ? "px" : "";
        throw declarationError(bounds.get(`max-${axis}`), `min-${axis} (${min}${unit}) exceeds max-${axis} (${max}${unit})`);
    }
    if (output.anchor) {
        const conflict = declarations.find(field => anchorConflict.test(field.prop)
            && !(field.prop === "position" && output.position === "absolute"));
        if (conflict) throw declarationError(conflict, `Cannot combine -kumi-anchor with ${conflict.prop}`);
    }
    if (centered) {
        if (output.position !== "absolute" || output.top !== "50%" || output.left !== "50%"
            || output.right !== undefined || output.bottom !== undefined || output.margin || output.autoMargin
            || recipes.has('["top"]') || recipes.has('["left"]')) {
            throw declarationError(centered, "Centered translation requires absolute positioning, static top and left of 50% and no other insets or margins");
        }
        output.top = output.right = output.bottom = output.left = 0;
        output.autoMargin = [true, true, true, true];
    }
    if (output.outlineOffset !== undefined && !output.outline) throw new Error("outline-offset needs an outline");
    const border = output.border;
    if (border !== undefined && !state) {
        for (const side of sides) {
            const edge = border[side];
            if (edge === undefined) continue;
            if (edge.width === undefined) {
                throw declarationError(borderDeclaration, `border-${side}-color needs a width in the same rule. Use the border shorthand or add border-width`);
            }
            if (edge.width > 0 && edge.color === undefined) {
                throw declarationError(borderDeclaration, `border-${side}-width needs a color in the same rule. Use the border shorthand or add border-color`);
            }
        }
    }
    const top = border?.top;
    if (top?.width > 0 && sides.every(side => {
        const edge = border[side];
        return edge?.width === top.width && edge.color === top.color
            && !recipes.has(JSON.stringify(["border", side, "width"]))
            && !recipes.has(JSON.stringify(["border", side, "color"]));
    })) {
        const { width, color: literal } = top;
        const rgba = [1, 3, 5].map(offset => Number.parseInt(literal.slice(offset, offset + 2), 16) / 255);
        rgba.push(literal.length === 9 ? Number.parseInt(literal.slice(7, 9), 16) / 255 : 1);
        output.borderPaint = { width, literal, rgba };
    }
    if (recipes.size > 0) output.styleTokens = [...recipes.values()];
    return output;
}
