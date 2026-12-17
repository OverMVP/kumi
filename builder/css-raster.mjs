import { argumentsOf } from "./css-gradients.mjs";

const corners = { "top right": 45, "right top": 45, "bottom right": 135, "right bottom": 135,
    "bottom left": 225, "left bottom": 225, "top left": 315, "left top": 315 };
const unit = value => value === "0" ? 0 : /^(?:\d+(?:\.\d+)?|\.\d+)%$/.test(value) && parseFloat(value) <= 100 ? parseFloat(value) / 100 : NaN;

function point(value) {
    const parts = value.split(/\s+/);
    const x = ({ left: 0, right: 1, center: 0.5 })[parts[0]] ?? unit(parts[0]);
    const y = ({ top: 0, bottom: 1, center: 0.5 })[parts[1]] ?? unit(parts[1]);
    return parts.length === 2 && Number.isFinite(x) && Number.isFinite(y) ? [x, y] : undefined;
}

export function clipShape(value) {
    const circle = /^circle\((\d*\.?\d+%)?(?:\s+at\s+(.+))?\)$/.exec(value);
    if (circle) {
        const center = point(circle[2] ?? "50% 50%");
        const radius = unit(circle[1] ?? "50%");
        if (center && radius > 0) return { circle: center, radius };
    }
    const polygon = argumentsOf(value, "polygon")?.map(point);
    if (polygon?.length >= 3 && polygon.every(Boolean)) return { polygon };
    const inset = argumentsOf(value, "inset");
    if (inset?.length === 1) {
        const parts = inset[0].split(/\s+/).map(item => item === "0" ? 0 : unit(item));
        if (parts.length <= 4 && parts.every(Number.isFinite)) {
            const [t, r = t, b = t, l = r] = parts;
            return { inset: [t, r, b, l] };
        }
    }
}

export function rasterGradient(value, readColor, mask = false) {
    const radial = value.startsWith("radial-gradient(");
    const fields = argumentsOf(value, radial ? "radial-gradient" : "linear-gradient");
    if (!fields || fields.length < 2) return;
    const geometry = {};
    if (radial) {
        const match = /^(?:(circle|ellipse)\s*)?(?:at\s+(.+))?$/.exec(fields[0]);
        geometry.center = point(match?.[2] ?? "50% 50%");
        if (!geometry.center) return;
        geometry.circle = match?.[1] === "circle";
        if (match) fields.shift();
    } else {
        const direction = fields[0];
        let angle = direction.startsWith("to ") ? corners[direction.slice(3)] : undefined;
        if (/^[+-]?\d*\.?\d+deg$/.test(direction)) angle = parseFloat(direction);
        const axis = { "to top": 0, "to bottom": 180, "to right": 90, "to left": 270 }[direction];
        angle ??= axis;
        if (angle !== undefined) fields.shift();
        geometry.angle = ((angle ?? 180) % 360 + 360) % 360;
    }
    if (fields.length < 2) return;
    const stops = [];
    for (const field of fields) {
        const [, text, percent] = /^(.+?)(?:\s+(\d*\.?\d+%))?$/.exec(field) ?? [];
        if (!text) return;
        const color = readColor(text);
        const position = percent === undefined ? undefined : unit(percent);
        if (!color || !color.startsWith("#") || Number.isNaN(position)) return;
        const alpha = color.length === 9 ? parseInt(color.slice(7), 16) : 255;
        const rgb = mask ? [255, 255, 255] : [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
        stops.push({ position, rgb, alpha });
    }
    stops[0].position ??= 0;
    stops.at(-1).position ??= 1;
    let last = 0;
    for (let i = 1; i < stops.length; i++) {
        const stop = stops[i];
        if (stop.position === undefined) continue;
        const start = stops[last].position;
        stop.position = Math.max(start, stop.position);
        for (let j = last + 1; j < i; j++) stops[j].position = start + (stop.position - start) * (j - last) / (i - last);
        last = i;
    }
    return { raster: { ...geometry, stops } };
}

function inside(shape, x, y) {
    if (shape.inset) {
        const [t, r, b, l] = shape.inset;
        return x >= l && x <= 1 - r && y >= t && y <= 1 - b;
    }
    if (shape.circle) return Math.hypot(x - shape.circle[0], y - shape.circle[1]) <= shape.radius;
    let hit = false;
    let [a, b] = shape.polygon.at(-1);
    for (const [c, d] of shape.polygon) {
        if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) hit = !hit;
        a = c;
        b = d;
    }
    return hit;
}

function projection({ angle, center, circle }) {
    if (center) {
        const [x, y] = center;
        const rx = Math.max(x, 1 - x), ry = Math.max(y, 1 - y);
        const radius = Math.hypot(rx, ry);
        return circle ? (u, v) => Math.hypot(u - x, v - y) / radius
            : (u, v) => Math.hypot((u - x) / rx, (v - y) / ry) / Math.SQRT2;
    }
    const x = Math.sin(angle * Math.PI / 180), y = -Math.cos(angle * Math.PI / 180);
    const span = Math.abs(x) + Math.abs(y);
    return (u, v) => 0.5 + ((u - 0.5) * x + (v - 0.5) * y) / span;
}

function paint(data, offset, stops, position) {
    let n = 0;
    while (n < stops.length && stops[n].position <= position) n++;
    const a = stops[Math.max(0, n - 1)], b = stops[Math.min(n, stops.length - 1)];
    const amount = a === b ? 0 : (position - a.position) / (b.position - a.position);
    const wa = a.alpha * (1 - amount), wb = b.alpha * amount;
    for (let i = 0; i < 3; i++) {
        const mixed = wa + wb === 0 ? (b.alpha ? b.rgb[i] : a.rgb[i]) : (a.rgb[i] * wa + b.rgb[i] * wb) / (wa + wb);
        data[offset + 2 - i] = Math.round(mixed);
    }
    data[offset + 3] = Math.round(wa + wb);
}

export function whiteTexture(width, height) {
    const data = Buffer.alloc(18 + width * height * 4, 255);
    data.fill(0, 0, 18);
    data[2] = 2;
    data.writeUInt16LE(width, 12);
    data.writeUInt16LE(height, 14);
    data[16] = 32;
    data[17] = 0x28;
    return data;
}

export function encodeRaster(shape) {
    const project = shape.stops ? projection(shape) : undefined;
    const width = shape.angle % 180 === 0 ? 4 : 256;
    const height = Math.abs(shape.angle % 180) === 90 ? 4 : 256;
    const data = whiteTexture(width, height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const offset = 18 + (y * width + x) * 4;
            if (project) {
                paint(data, offset, shape.stops, project(x / (width - 1), y / (height - 1)));
                continue;
            }
            let samples = 0;
            for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
                if (inside(shape, (x + (i + 0.5) / 4) / width, (y + (j + 0.5) / 4) / height)) samples++;
            }
            data[offset + 3] = Math.round(255 * samples / 16);
        }
    }
    return data;
}
