import { mergeCssTokens, resolveCssTokens } from "../src/css-tokens";
import type { CssTokenRecipe } from "../src/css-v1";
import type { Element, NativeStyle } from "../src/elements";
import type { MediaObserver } from "../src/media-query";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { ref } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { StyleEnvironment } from "../src/style-variables";
import { readLayoutValue } from "./layout-view";

type Layout = Pick<Element<"frame">["props"], "style" | "shown" | "opacity">;
type MediaStyle = NonNullable<NativeStyle["mediaStyles"]>[number];
type ActiveMediaStyle = { style: NativeStyle; active: ReturnType<MediaObserver<string>["matches"]> };
export type ReadCssStyle = (this: void) => NativeStyle;

const layoutValues = new Set<keyof NativeStyle>([
    "top", "right", "bottom", "left", "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight",
    "padding", "margin", "gap", "rowGap", "columnGap", "flexGrow", "flexShrink", "flexBasis", "flexDirection", "justifyContent",
    "alignItems", "alignSelf", "alignContent", "justifyItems", "justifySelf", "flexWrap",
    "gridTemplateColumns", "gridTemplateRows", "gridAutoRows", "gridColumn", "gridRow",
    "gridTemplateAreas", "gridArea", "order", "aspectRatio",
]);

/** Bind token-backed layout fields while leaving the renderer's topology fixed. */
export function prepareCssStyle<Props extends Layout>(this: void, scope: RuntimeScope, props: Props, environment?: StyleEnvironment,
    canContainLayout = false, media?: MediaObserver<string>):
    Result<{ readonly props: Props; readonly read: ReadCssStyle }> {
    const base = props.style!;
    let variants: OwnedArray<ActiveMediaStyle> | undefined;
    const mediaStyles = media === undefined ? undefined : base.mediaStyles;
    if (media !== undefined && mediaStyles !== undefined) {
        const observed = ownedArray<ActiveMediaStyle>();
        for (const variant of mediaStyles as OwnedReadonlyArray<MediaStyle>) {
            observed.push({ style: variant.style, active: media.matches(variant.when) });
        }
        variants = observed;
    }
    const roots = new Set<string>();
    function collectRoots(style: NativeStyle) {
        const recipes = style.styleTokens;
        if (recipes === undefined) return;
        for (const recipe of recipes as OwnedReadonlyArray<CssTokenRecipe>) {
            const field = (recipe.path as OwnedReadonlyArray<string | number>)[0];
            if (typeof field === "string") roots.add(field);
        }
    }
    collectRoots(base);
    if (variants !== undefined) {
        for (const variant of variants) {
            for (const field of Object.keys(variant.style)) roots.add(field);
            collectRoots(variant.style);
        }
    }
    function readStyle() {
        if (variants === undefined) return resolveCssTokens(base, environment);
        const current = { ...base as OwnedRecord<NativeStyle> };
        for (const variant of variants) {
            if (!variant.active.value) continue;
            const tokens = mergeCssTokens(current.styleTokens, variant.style);
            Object.assign(current, variant.style as OwnedRecord<NativeStyle>);
            current.styleTokens = tokens;
        }
        return resolveCssTokens(current, environment);
    }
    let initial: NativeStyle | undefined;
    const live = ref<NativeStyle>(base);
    const watched = scope.watchEffect(() => {
        const next = readStyle();
        if (!next.ok) return next;
        if (initial !== undefined && next.value.overflow !== initial.overflow) return fail("CSS overflow is fixed at mount");
        initial ??= next.value;
        live.value = next.value;
    });
    if (!watched.ok) return watched;
    const first = initial;
    if (first === undefined) return fail("CSS style did not initialize");
    const dynamicDisplay = canContainLayout && roots.has("display");
    let display = first.display;
    if (display === "none") {
        display = base.display;
        if (display === "none") display = undefined;
    }
    if (dynamicDisplay && display === undefined) display = "flex";
    const style: NativeStyle = { ...first as OwnedRecord<NativeStyle>, display };
    const rebound = style as Record<string, unknown>;
    for (const field of roots) {
        const key = field as keyof NativeStyle;
        if (!layoutValues.has(key)) continue;
        rebound[field] = scope.computedResult(() => readLayoutValue(live.value[key]), "CSS " + field);
    }
    const nextProps = { ...props as OwnedRecord<Props>, style };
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
