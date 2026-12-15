import { argumentsOf } from "./css-gradients.mjs";
import { sdkDataModule } from "./sdk-data.mjs";
import ts from "typescript";

const { mixCssHex, rgbaToHex } = await sdkDataModule(ts, "../utils/colors.ts");
const number = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
const percent = token => token.endsWith("%") && number.test(token.slice(0, -1)) ? parseFloat(token) / 100 : NaN;
const alpha = token => number.test(token) ? Number(token) : percent(token);

function degrees(token) {
    const unit = token.match(/(?:deg|grad|rad|turn)$/)?.[0] ?? "";
    const value = token.slice(0, token.length - unit.length);
    return number.test(value) ? Number(value) * ({ grad: 0.9, rad: 180 / Math.PI, turn: 360 }[unit] ?? 1) : NaN;
}

function encode(red, green, blue, opacity) {
    if ([red, green, blue, opacity].every(Number.isFinite) && opacity >= 0 && opacity <= 1) {
        return rgbaToHex(red, green, blue, opacity);
    }
}

function gamma(value) {
    return value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
}

export function extendedColor(value) {
    if (value === "transparent") return "#00000000";
    if (value === "black") return "#000000";
    if (value === "white") return "#ffffff";
    const match = /^(hsla?|oklch)\((.+)\)$/i.exec(value);
    if (!match) return;
    const oklch = match[1].toLowerCase() === "oklch";
    const parts = match[2].trim().split(/\s*\/\s*/);
    if (parts.length > 2) return;
    const comma = parts[0].includes(",");
    if (comma && (oklch || parts.length > 1)) return;
    const channels = parts[0].split(comma ? /\s*,\s*/ : /\s+/);
    const opacity = alpha((comma && channels.length === 4 ? channels.pop() : parts[1]) ?? "1");
    if (channels.length !== 3) return;
    const [a, b, c] = channels;
    if (!oklch) {
        const h = (degrees(a) % 360 + 360) % 360 / 30;
        const s = percent(b), l = percent(c);
        if (s < 0 || s > 1 || l < 0 || l > 1) return;
        function channel(n) {
            const k = (n + h) % 12;
            return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        }
        return encode(channel(0), channel(8), channel(4), opacity);
    }
    const l = alpha(a), chroma = number.test(b) ? Number(b) : percent(b) * 0.4;
    if (l < 0 || l > 1 || chroma < 0) return;
    const angle = degrees(c) * Math.PI / 180;
    const x = chroma * Math.cos(angle), y = chroma * Math.sin(angle);
    const r = (l + 0.3963377774 * x + 0.2158037573 * y) ** 3;
    const g = (l - 0.1055613458 * x - 0.0638541728 * y) ** 3;
    const z = (l - 0.0894841775 * x - 1.291485548 * y) ** 3;
    return encode(gamma(4.0767416621 * r - 3.3077115913 * g + 0.2309699292 * z),
        gamma(-1.2684380046 * r + 2.6097574011 * g - 0.3413193965 * z),
        gamma(-0.0041960863 * r - 0.7034186147 * g + 1.707614701 * z), opacity);
}

export function colorMix(source, read) {
    const fields = argumentsOf(source, "color-mix");
    if (fields?.length !== 3 || fields[0] !== "in srgb") return;
    const colors = fields.slice(1).map(text => {
        const weight = /\s+(\d*\.?\d+)%$/.exec(text);
        const binding = read(weight ? text.slice(0, weight.index).trim() : text);
        if (binding) return { ...binding, share: weight ? Number(weight[1]) / 100 : undefined };
    });
    const [a, b] = colors;
    if (!a || !b || a.mix || b.mix) return;
    const left = a.share ?? (1 - (b.share ?? 0.5)), right = b.share ?? (1 - left);
    if (left < 0 || right < 0 || left > 1 || right > 1 || left + right === 0) return;
    const value = mixCssHex(a.value, b.value, left, right);
    if (!value) return;
    if (!a.token && !b.token) return { value };
    const operand = entry => entry.token ? "var(" + entry.token + ", " + (entry.fallbackExpression ?? entry.value) + ")" : entry.value;
    return { value, token: a.token ?? b.token, kind: "color",
        mix: { from: operand(a), to: operand(b), left, right, key: source } };
}
