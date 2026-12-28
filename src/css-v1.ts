import type { RGBA } from "../utils/colors";
import type { Binding } from "./elements";
import type { StatePaint } from "./style-states";
import type { LayoutDisplay, LayoutPosition } from "./flex-layout";
import type { LayoutLength } from "./layout-length";

export type CssSide = "top" | "right" | "bottom" | "left";
export type CssOverflow = "hidden" | "scroll";
export type CssFontWeight = number;
export type CssTextAlign = "left" | "center" | "right";

export interface CssBorderEdge {
    readonly width: number;
    readonly color: string;
}

export type CssBorder = Readonly<Partial<Record<CssSide, CssBorderEdge>>>;

/** @internal Normalized paint for a compiled fixed uniform border. */
export interface CssBorderPaintPlan {
    readonly width: number;
    readonly literal: string;
    readonly rgba: RGBA;
}

export interface CssTextShadow {
    readonly x: number;
    readonly y: number;
    readonly color: string;
}

export interface CssTokenRecipe {
    readonly mix?: { from: string; to: string; left: number; right: number; key: string };
    readonly path: readonly (string | number)[];
    readonly token: `--${string}`;
    readonly kind: string;
    readonly fallback: unknown;
    /** @internal Exact compiler-validated token text whose decoded value is `fallback`. */
    readonly source?: string;
    /** @internal Optional CSS fallback evaluated when the named variable is missing. */
    readonly fallbackExpression?: string;
    readonly add?: number;
    readonly part?: string | number;
    readonly values?: readonly (string | number)[];
}

export interface CssSlice {
    readonly path: string;
    readonly slice: number;
}

export interface CssV1Style {
    outline?: { width: number; color: string; image?: CssSlice };
    outlineOffset?: LayoutLength;
    borderImage?: CssSlice;
    cornerMask?: CssSlice;
    cornerStroke?: CssSlice;
    boxShadow?: { pad: number; image: CssSlice; color: string };
    /** `static` (default), `relative` (shifted after layout) or `absolute` (out of flow, in the containing block). */
    position?: LayoutPosition;
    top?: Binding<LayoutLength>;
    right?: Binding<LayoutLength>;
    bottom?: Binding<LayoutLength>;
    left?: Binding<LayoutLength>;
    /** Sides whose margin is `auto` (top, right, bottom, left): an absolute box with both insets on an axis is centered
     *  between them, its own size or its content's (as `width: fit-content`). */
    autoMargin?: Binding<readonly [boolean, boolean, boolean, boolean]>;
    border?: CssBorder;
    /** @internal A hint for the final border after class and inline styles are combined. */
    borderPaint?: CssBorderPaintPlan;
    borderRadius?: number;
    /** @internal Automatically packed CSS geometry. A theme resolver takes precedence. */
    readonly roundedAssets?: { readonly directory: string; readonly limit: number; readonly exact: boolean; readonly outline: boolean };
    backgroundImage?: StatePaint["backgroundImage"];
    backgroundLayers?: readonly NonNullable<StatePaint["backgroundImage"]>[];
    backgroundSize?: "cover" | "contain";
    backgroundDimensions?: { width: number; height: number };
    backgroundPosition?: readonly [number, number];
    objectFit?: "fill" | "cover" | "contain";
    objectPosition?: readonly [number, number];
    mirror?: "x" | "y" | "both";
    blendMode?: "BLEND" | "ADD" | "MOD";
    grayscale?: boolean;
    maskImage?: Readonly<{ path: string }>;
    fontWeight?: CssFontWeight;
    fontFamily?: Readonly<Partial<Record<"400" | "600" | "700", string>>>;
    textOutline?: "none" | "outline" | "thick";
    lineHeight?: { px: number } | { factor: number };
    lineClamp?: number;
    textAlign?: CssTextAlign;
    textShadow?: CssTextShadow;
    textTransform?: "uppercase" | "lowercase" | "capitalize" | "none";
    textOverflow?: "ellipsis";
    whiteSpace?: "nowrap";
    overflow?: CssOverflow;
    styleTokens?: readonly CssTokenRecipe[];
    /** @internal The flow mode of a live CSS display binding. */
    layoutDisplay?: Binding<LayoutDisplay>;
}
