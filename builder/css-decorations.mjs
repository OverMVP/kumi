import { whiteTexture } from "./css-raster.mjs";

export function prepareDecorations(style, emit) {
    const { boxShadow, outline, borderImage, border, radii } = style;
    if (!boxShadow && !outline && !borderImage && !radii) return;
    if (borderImage) style.borderImage = emit(borderImage);
    const corners = radii ?? Array(4).fill(style.borderRadius ?? 0);
    const maximum = Math.max(...corners);
    function slice(pad, stroke, shadow) {
        const margin = Math.ceil(Math.max(1, maximum, stroke ?? 0) + pad + (shadow?.blur ?? 0));
        return emit({ slice: margin, raster: { margin, pad, corners, stroke, shadow } });
    }
    const live = (key, field) => style.styleTokens?.some(({ path }) => path[0] === key && (!field || path.at(-1) === field));
    if (boxShadow) {
        const { blur, spread, x, y } = boxShadow;
        const pad = Math.ceil(blur * 1.5 + Math.max(0, spread) + Math.max(Math.abs(x), Math.abs(y)));
        if (pad > 144) throw new Error("Shadow exceeds texture margins");
        style.boxShadow = { color: boxShadow.color, pad, image: slice(pad, undefined, { blur, spread, x, y }) };
    }
    if (outline && maximum > 0) {
        if (live("outline", "width") || live("outlineOffset") || typeof (style.outlineOffset ?? 0) !== "number") {
            throw new Error("Rounded outlines require static width and offset");
        }
        const pad = outline.width + (style.outlineOffset ?? 0);
        if (pad < 0 || pad > 96 || outline.width > 96) throw new Error("Rounded outline is outside slice bounds");
        outline.image = slice(pad, outline.width);
    }
    if (radii) {
        delete style.radii;
        style.cornerMask = slice(0);
        if (border && !borderImage) {
            const first = border.top;
            if (!first || live("border", "width") || first.width > 48 || !["right", "bottom", "left"].every(side =>
                border[side]?.width === first.width && border[side]?.color === first.color)) {
                throw new Error("Per-corner borders need a uniform, fixed width and one color");
            }
            if (first.width) style.cornerStroke = slice(0, first.width);
        }
    }
}

function distance(x, y, half, radius) {
    const dx = Math.abs(x) - half + radius, dy = Math.abs(y) - half + radius;
    return Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(Math.max(dx, dy), 0) - radius;
}

const coverage = d => Math.min(1, Math.max(0, 0.5 - d));

export function encodeDecoration({ margin, pad, corners, stroke, shadow }) {
    const size = 2 ** Math.ceil(Math.log2(2 * margin + 2));
    const data = whiteTexture(size, size);
    for (let i = 0; i < size * size; i++) {
        const x = i % size + 0.5 - size / 2, y = Math.floor(i / size) + 0.5 - size / 2;
        const radius = corners[y < 0 ? x < 0 ? 0 : 1 : x < 0 ? 3 : 2];
        const d = distance(x, y, size / 2 - pad, radius);
        let alpha = coverage(d - pad);
        if (shadow) {
            const delta = distance(x - shadow.x, y - shadow.y, size / 2 - pad, radius) - shadow.spread;
            const falloff = shadow.blur ? 1 / (1 + Math.exp(3.5 * delta / shadow.blur)) : coverage(delta);
            alpha = (1 - coverage(d)) * falloff;
        } else if (stroke !== undefined) alpha -= coverage(d - pad + stroke);
        data[18 + i * 4 + 3] = Math.round(alpha * 255);
    }
    return data;
}
