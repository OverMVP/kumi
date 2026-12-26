import { bindingComputed } from "../src/reactivity";
import { mergeCssTokens, resolveCssTokens } from "../src/css-tokens";
import type { CssTokenRecipe } from "../src/css-v1";
import type { Element, NativeStyle } from "../src/elements";
import type { MediaObserver } from "../src/media-query";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { ref } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { resolveStyleValue, type StyleEnvironment } from "../src/style-variables";
import { readLayoutValue } from "./layout-view";
import { observeCssParent, type CssParentSize } from "./css-parent";
import type { Frame } from "./frames";

type Layout = Pick<Element<"frame">["props"], "style" | "shown" | "opacity" | "anchor">;
type MediaStyle = NonNullable<NativeStyle["mediaStyles"]>[number];
type ActiveMediaStyle = { style: NativeStyle; active: ReturnType<MediaObserver<string>["matches"]> };
export type ReadCssStyle = (this: void) => NativeStyle;

export interface CssContainer {
    name?: string;
    parent?: CssContainer;
    frame: Frame;
    owner: RuntimeScope;
    size?: CssParentSize;
    queries?: Record<string, ActiveMediaStyle["active"]>;
}

export function needsMedia(this: void, style?: NativeStyle): boolean {
    if (style?.mediaStyles === undefined) return false;
    for (const variant of style.mediaStyles as OwnedReadonlyArray<MediaStyle>) {
        if (!("container" in variant.when)) return true;
    }
    return false;
}

function containerMatch(container: CssContainer | undefined, query: Extract<MediaStyle["when"], { container: string }>):
    Result<ActiveMediaStyle["active"] | undefined> {
    while (container !== undefined && query.container !== "" && query.container !== container.name) container = container.parent;
    if (container === undefined) return ok(undefined);
    if (container.size === undefined) {
        const observed = observeCssParent(container.frame, container.owner);
        if (!observed.ok) return observed;
        if (observed.value === undefined) return fail("CSS container has no measurable width");
        container.size = observed.value;
    }
    const width = container.size.width;
    const min = query.minPixels;
    const max = query.maxPixels;
    const key = min !== undefined ? "min" + String(min) : "max" + String(max);
    const queries = container.queries ??= {};
    const cached = queries[key];
    if (cached !== undefined) return ok(cached);
    const active = ref(false);
    const watched = container.owner.watchEffect(() => {
        const current = width.value;
        active.value = current !== undefined && (min === undefined || current >= min) && (max === undefined || current <= max);
    });
    if (!watched.ok) return watched;
    queries[key] = active;
    return ok(active);
}

const layoutValues = new Set<keyof NativeStyle>([
    "top", "right", "bottom", "left", "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight",
    "padding", "margin", "gap", "rowGap", "columnGap", "flexGrow", "flexShrink", "flexBasis", "flexDirection", "justifyContent",
    "alignItems", "alignSelf", "alignContent", "justifyItems", "justifySelf", "flexWrap",
    "gridTemplateColumns", "gridTemplateRows", "gridAutoRows", "gridColumn", "gridRow",
    "gridTemplateAreas", "gridArea", "order", "aspectRatio",
]);

/** Bind token-backed layout fields while leaving the renderer's topology fixed. */
export function prepareCssStyle<Props extends Layout>(this: void, scope: RuntimeScope, props: Props, environment?: StyleEnvironment,
    canContainLayout = false, media?: MediaObserver<string>, container?: CssContainer, inheritedColor?: (this: void) => Result<string | undefined>):
    Result<{ readonly props: Props; readonly read: ReadCssStyle }> {
    const base = props.style!;
    let variants: OwnedArray<ActiveMediaStyle> | undefined;
    const mediaStyles = base.mediaStyles;
    if (mediaStyles !== undefined) {
        const observed = ownedArray<ActiveMediaStyle>();
        for (const variant of mediaStyles as OwnedReadonlyArray<MediaStyle>) {
            if ("container" in variant.when) {
                const match = containerMatch(container, variant.when);
                if (!match.ok) return match;
                if (match.value !== undefined) observed.push({ style: variant.style, active: match.value });
            } else if (media !== undefined) observed.push({ style: variant.style, active: media.matches(variant.when) });
        }
        variants = observed;
    }
    const roots = new Set<string>();
    let usesCurrent = false;
    function collectRoots(style: NativeStyle) {
        const recipes = style.styleTokens;
        if (recipes === undefined) return;
        for (const recipe of recipes as OwnedReadonlyArray<CssTokenRecipe>) {
            if (recipe.token === "--kumi-current-color" || recipe.mix?.to.startsWith("var(--kumi-current-color,")) usesCurrent = true;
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
    let colorSource = base.color;
    const lookup: StyleEnvironment | undefined = !usesCurrent ? environment : name => {
        if (name !== "--kumi-current-color") return environment?.(name) ?? ok(undefined);
        if (colorSource !== undefined) return resolveStyleValue(colorSource, environment);
        return inheritedColor?.() ?? ok(undefined);
    };
    function readStyle() {
        if (variants === undefined) return resolveCssTokens(base, lookup);
        const current = { ...base as OwnedRecord<NativeStyle> };
        for (const variant of variants) {
            if (!variant.active.value) continue;
            const tokens = mergeCssTokens(current.styleTokens, variant.style);
            Object.assign(current, variant.style as OwnedRecord<NativeStyle>);
            current.styleTokens = tokens;
        }
        colorSource = current.color;
        return resolveCssTokens(current, lookup);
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
        rebound[field] = bindingComputed(scope, () => readLayoutValue(live.value[key]), "CSS " + field);
    }
    const nextProps = { ...props as OwnedRecord<Props>, style };
    if (props.anchor === undefined && first.anchor !== undefined) {
        const fallback = first.anchor;
        nextProps.anchor = roots.has("anchor")
            ? bindingComputed(scope, () => ok(live.value.anchor ?? fallback), "CSS anchor")
            : fallback;
    }
    if (roots.has("opacity") && props.opacity === undefined) {
        nextProps.opacity = bindingComputed(scope, () => ok(live.value.opacity ?? 1), "CSS opacity");
    }
    if (roots.has("display")) {
        if (dynamicDisplay) {
            const fallback = display === "grid" ? "grid" : "flex";
            style.layoutDisplay = bindingComputed(scope, () => {
                const mode = live.value.display;
                return ok(mode === undefined || mode === "none" ? fallback : mode);
            }, "CSS layout mode");
        }
        nextProps.shown = bindingComputed(scope, () => {
            if (live.value.display === "none") return ok(false);
            const value = readLayoutValue(props.shown);
            return value.ok ? ok(value.value !== false) : value;
        }, "CSS display");
    }
    return ok({ props: nextProps, read: () => live.value });
}
