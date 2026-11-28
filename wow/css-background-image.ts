import { fail, ok, type Result } from "../src/result";
import { sameBackgroundImage, type StatePaint } from "../src/style-states";
import { resolveStyleValue, type StyleEnvironment } from "../src/style-variables";
import type { RGBA } from "../utils/colors";
import { readCssColor } from "./css-color";
import type { Texture } from "./frames";
import { api, reveal } from "./native";

type BackgroundImage = StatePaint["backgroundImage"];

export function cssTexturePath(path: string): string {
    const local = path.startsWith("./") ? path.slice(2) : path;
    return local.split("/").join("\\");
}

function gradientStop(input: string, environment: StyleEnvironment | undefined): Result<RGBA> {
    const resolved = resolveStyleValue(input, environment);
    if (!resolved.ok) return resolved;
    const literal = reveal(resolved.value);
    const color = literal === "transparent" ? [0, 0, 0, 0] as RGBA
        : literal === "black" ? [0, 0, 0, 1] as RGBA
        : literal === "white" ? [1, 1, 1, 1] as RGBA
        : literal === undefined ? undefined : readCssColor(literal);
    return color === undefined ? fail(`Invalid CSS gradient color ${input}`) : ok(color);
}

function sameColor(previous: RGBA | undefined, next: RGBA) {
    return previous !== undefined && previous[0] === next[0] && previous[1] === next[1]
        && previous[2] === next[2] && previous[3] === next[3];
}

export function createBackgroundPainter(texture: Texture, show: (this: void, visible: boolean) => void, environment?: StyleEnvironment) {
    let previous: BackgroundImage;
    let minColor: RGBA | undefined;
    let maxColor: RGBA | undefined;

    return function paint(this: void, image?: BackgroundImage): Result<void> {
        if (image !== undefined && "gradient" in image) {
            const { axis, min, max } = image.gradient;
            const low = gradientStop(min, environment);
            if (!low.ok) return low;
            const high = gradientStop(max, environment);
            if (!high.ok) return high;
            const a = low.value, b = high.value;
            if (sameBackgroundImage(previous, image) && sameColor(minColor, a) && sameColor(maxColor, b)) return ok(undefined);

            const createColor = api.CreateColor;
            if (typeof createColor !== "function" || typeof texture.SetGradient !== "function") {
                return fail("CSS linear gradients require native texture gradients");
            }
            if (previous !== undefined && "atlas" in previous) texture.SetTexCoord(0, 1, 0, 1);
            texture.SetColorTexture(1, 1, 1, 1);
            // A fully transparent CSS stop takes the hue of its neighbor.
            const start = a[3] === 0 ? createColor(b[0], b[1], b[2], 0) : createColor(...a);
            const end = b[3] === 0 ? createColor(a[0], a[1], a[2], 0) : createColor(...b);
            texture.SetGradient(axis, start, end);
            minColor = a;
            maxColor = b;
            show(true);
        } else {
            if (sameBackgroundImage(previous, image)) return ok(undefined);
            if (previous !== undefined && "gradient" in previous) texture.SetVertexColor(1, 1, 1, 1);
            if (image === undefined) show(false);
            else if ("path" in image) {
                if (previous !== undefined && "atlas" in previous) texture.SetTexCoord(0, 1, 0, 1);
                show(texture.SetTexture(cssTexturePath(image.path)) !== false);
            } else {
                texture.SetAtlas(image.atlas, false);
                show(true);
            }
        }
        previous = image;
        return ok(undefined);
    };
}
