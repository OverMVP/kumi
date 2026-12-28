import { encodeDecoration } from "./css-decorations.mjs";
import { cssRadii } from "./css-v1.mjs";

// A class owning only the radius may be composed with a border in a different
// module. Package its matching stroke even if the border isn't on this rule.
const maxRadius = cssRadii.at(-1);
const folder = "KumiGenerated/Rounded/";

export function prepareRoundedAssets(style, root, assets) {
    const radius = style.borderRadius;
    const token = style.styleTokens?.find(recipe => recipe.path[0] === "borderRadius");
    if (!token && !(radius > 0)) return;
    const max = token ? Math.max(...(token.values ?? cssRadii)) : radius;
    if (!Number.isInteger(max) || max <= 0 || max > maxRadius) return;
    const outline = !style.borderImage && !style.cornerStroke;
    const limit = outline && style.border ? Math.min(maxRadius, max * 2) : max;
    const exact = !token && !(outline && style.border);
    style.roundedAssets = { directory: root + folder, limit, exact, outline };

    function append(value, edge) {
        const name = folder + (edge ? "Stroke" : "Fill") + value + ".tga";
        if (assets.has(name)) return;
        const margin = Math.max(2, value);
        const raster = { margin, pad: 0, corners: Array(4).fill(value), stroke: edge ? 1 : undefined };
        assets.set(name, encodeDecoration(raster));
    }
    // A live radius can become square while retaining its edge.
    if (outline && !exact) append(0, true);
    for (let value = exact ? max : 1; value <= limit; value++) {
        append(value, false);
        if (outline) append(value, true);
    }
}
