import { resolveCssTokens } from "../src/css-tokens";
import type { Element, NativeStyle } from "../src/elements";
import { ref } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { StyleEnvironment } from "../src/style-variables";
import { readLayoutValue } from "./layout-view";

type Layout = Pick<Element<"frame">["props"], "style" | "shown" | "opacity">;
export type ReadCssStyle = (this: void) => NativeStyle;

const layoutValues = new Set<keyof NativeStyle>([
    "top", "right", "bottom", "left", "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight",
    "padding", "margin", "gap", "rowGap", "columnGap", "flexGrow", "flexShrink", "flexBasis", "flexDirection", "justifyContent",
    "alignItems", "alignSelf", "justifyItems", "gridTemplateColumns", "gridTemplateRows", "gridColumn",
]);

/** Bind token-backed layout fields while leaving the renderer's topology fixed. */
export function prepareCssStyle<Props extends Layout>(this: void, scope: RuntimeScope, props: Props, environment?: StyleEnvironment,
    canContainLayout = false):
    Result<{ readonly props: Props; readonly read: ReadCssStyle }> {
    const base = props.style!;
    const initial = resolveCssTokens(base, environment);
    if (!initial.ok) return initial;
    const first = initial.value;
    const dynamicDisplay = canContainLayout && base.styleTokens?.some(recipe => recipe.path[0] === "display") === true;
    let display = first.display;
    if (display === "none") {
        display = base.display;
        if (display === "none") display = dynamicDisplay ? "flex" : undefined;
    }
    const live = ref(first);
    const watched = scope.watchEffect(() => {
        const next = resolveCssTokens(base, environment);
        if (!next.ok) return next;
        if (next.value.overflow !== first.overflow) return fail("CSS overflow is fixed at mount");
        live.value = next.value;
    });
    if (!watched.ok) return watched;

    const style: NativeStyle = { ...first, display };
    const rebound = style as Record<string, unknown>;
    const roots = new Set<string>();
    for (const recipe of base.styleTokens ?? []) {
        const field = recipe.path[0];
        if (typeof field === "string") roots.add(field);
    }
    for (const field of roots) {
        const key = field as keyof NativeStyle;
        if (!layoutValues.has(key)) continue;
        rebound[field] = scope.computedResult(() => readLayoutValue(live.value[key]), "CSS " + field);
    }
    const nextProps = { ...props, style };
    if (roots.has("opacity") && props.opacity === undefined) {
        nextProps.opacity = scope.computedResult(() => ok(live.value.opacity ?? 1), "CSS opacity");
    }
    if (roots.has("display")) {
        if (dynamicDisplay) {
            const fallback = display === "grid" ? "grid" : "flex";
            style.layoutDisplay = scope.computedResult(() => {
                const mode = live.value.display;
                return ok(mode === undefined || mode === "none" ? fallback : mode);
            }, "CSS layout mode");
        }
        nextProps.shown = scope.computedResult(() => {
            if (live.value.display === "none") return ok(false);
            const value = readLayoutValue(props.shown);
            return value.ok ? ok(value.value !== false) : value;
        }, "CSS display");
    }
    return ok({ props: nextProps, read: () => live.value });
}
