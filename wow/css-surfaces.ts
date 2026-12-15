import type { CssBorder, CssBorderPaintPlan, CssSide, CssV1Style } from "../src/css-v1";
import type { OwnedArray, OwnedReadonlyArray } from "../src/owned-collections";
import { ref } from "../src/reactivity";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { StatePaint } from "../src/style-states";
import { resolveStyleValue, type StyleEnvironment } from "../src/style-variables";
import type { RGBA } from "../utils/colors";
import { createBackgroundPainter } from "./css-background-image";
import { readCssColor } from "./css-color";
import { mountImageMask } from "./css-image-mask";
import { fitStandalone, imageFit } from "./css-image-fit";
import type { Frame, MaskTexture, Texture } from "./frames";
import { isSecret, reveal } from "./native";
import { physicalPixelScale, snapPixel } from "./pixel";
import type { RoundedBorderCorner, RoundedTextures } from "./rounded-texture";

type Insets = readonly [top: number, right: number, bottom: number, left: number];
type BackgroundImage = StatePaint["backgroundImage"];
type Point = "TOPLEFT" | "TOPRIGHT" | "BOTTOMRIGHT" | "BOTTOMLEFT";

interface SurfaceTexture {
    texture: Texture;
    shown: boolean;
    masked: boolean;
    cutout?: RoundedBorderCorner["asset"];
    red?: number;
    green?: number;
    blue?: number;
    alpha?: number;
}

interface NativeBorder {
    insets: Insets;
    colors: Partial<Record<CssSide, { literal: string; rgba: RGBA }>>;
}

export interface CssSurfaceOptions {
    readonly rounded?: Pick<RoundedTextures, "applyMask"> & Partial<Pick<RoundedTextures, "apply" | "applyExactFill" | "resolveBorderCorner" | "borderOutline">>;
    readonly nativeRoundedArt?: boolean;
    readonly environment?: StyleEnvironment;
    readonly color?: boolean;
    readonly image?: boolean;
    readonly layers?: CssV1Style["backgroundLayers"];
    readonly dimensions?: CssV1Style["backgroundDimensions"];
    readonly backgroundSize?: CssV1Style["backgroundSize"];
    readonly backgroundPosition?: CssV1Style["backgroundPosition"];
    readonly maskImage?: CssV1Style["maskImage"];
    readonly cornerMask?: CssV1Style["cornerMask"];
    readonly borderState?: boolean;
    /** Fixed authored border. Its widths still follow the physical display scale. */
    readonly fixedBorder?: CssBorder;
    /** Immutable solid fill, without an image or a border to clip. */
    readonly fixedFillRadius?: number;
    readonly fixedBorderRadius?: number;
    /** A live style can select sliced art whenever its current border is uniform. */
    readonly liveOutline?: boolean;
    readonly borderPaint?: CssBorderPaintPlan;
    readonly pixelSize?: (this: void) => number;
}

export interface CssSurface {
    readonly responsiveBorder?: {
        resize(this: void, width: number, height: number): boolean;
        useFallback(this: void): void;
    };
    setBorder(this: void, border?: CssBorder, radius?: number): Result<void>;
    readonly borderPaint?: {
        readonly sides?: readonly CssSide[];
        read(this: void, side: CssSide): string | undefined;
        write(this: void, side: CssSide, red: number, green: number, blue: number, alpha: number): void;
    };
    setBackgroundColor(this: void, r: number, g: number, b: number, a: number): void;
    setBackgroundImage(this: void, image?: BackgroundImage): Result<void>;
}

export const borderSides = ["top", "right", "bottom", "left"] as const;
const singlePaintSide: readonly CssSide[] = ["top"];
const zeroInsets: Insets = [0, 0, 0, 0];
const onePixelInsets: Insets = [1, 1, 1, 1];
const white = "Interface\\Buttons\\WHITE8X8";
const maskWrap = "CLAMPTOBLACKADDITIVE";

function width(value: number | undefined): number {
    return !isSecret(value) && typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function borderInsets(this: void, border?: CssBorder): Insets {
    if (border === undefined) return zeroInsets;
    return [width(border.top?.width), width(border.right?.width), width(border.bottom?.width), width(border.left?.width)];
}

function readUniformBorder(border: CssBorder | undefined, plan: CssBorderPaintPlan | undefined): Result<NativeBorder> | undefined {
    if (border === undefined) return;
    const literal = reveal(border.top?.color);
    if (typeof literal !== "string") return;
    for (const side of borderSides) {
        const edge = border[side];
        if (edge === undefined || reveal(edge.color) !== literal) return;
    }
    const insets = borderInsets(border);
    if (insets[0] === 0 || insets[1] === 0 || insets[2] === 0 || insets[3] === 0) return;
    // The final style can override the compiled border. Reuse its decoded color only when it still matches.
    const matches = plan !== undefined && plan.literal === literal && insets[0] === plan.width
        && insets[1] === plan.width && insets[2] === plan.width && insets[3] === plan.width;
    const rgba = matches ? plan.rgba : readCssColor(literal);
    if (rgba === undefined) return;
    return ok({ insets, colors: { top: { literal, rgba } } });
}

function readBorder(border: CssBorder | undefined, environment: StyleEnvironment | undefined): Result<NativeBorder> {
    const colors: NativeBorder["colors"] = {};
    let previous: NativeBorder["colors"][CssSide];
    for (const side of borderSides) {
        const edge = border?.[side];
        if (edge === undefined) continue;
        const value = reveal(edge.width);
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return fail(`Invalid ${side} border width`);
        if (value === 0) continue;
        const color = reveal(edge.color);
        if (typeof color !== "string") return fail(`Invalid ${side} border color`);
        const resolved = resolveStyleValue(color, environment);
        if (!resolved.ok) return resolved;
        const literal = reveal(resolved.value);
        if (previous !== undefined && previous.literal === literal) {
            colors[side] = previous;
            continue;
        }
        const rgba = typeof literal === "string" ? readCssColor(literal) : undefined;
        if (literal === undefined || rgba === undefined) return fail(`Invalid ${side} border color`);
        previous = { literal, rgba };
        colors[side] = previous;
    }
    return ok({ insets: borderInsets(border), colors });
}

function sameInsets(left: Insets, right: Insets) {
    return left[0] === right[0] && left[1] === right[1] && left[2] === right[2] && left[3] === right[3];
}

/** Draw in the outer box. Only a border configuration touches native anchors. */
export function createCssSurface(this: void, scope: RuntimeScope, frame: Frame, options: CssSurfaceOptions = {}): Result<CssSurface> {
    if (!scope.isActive()) return fail("CSS surface requires an active scope");
    const artwork = options.nativeRoundedArt === true ? options.rounded?.apply : undefined;
    if (options.nativeRoundedArt === true && (artwork === undefined || options.color !== true || options.image === true)) {
        return fail("Native rounded art requires a host texture port and a CSS color fill");
    }
    const uniformBorder = artwork === undefined ? readUniformBorder(options.fixedBorder, options.borderPaint) : undefined;
    const combined = uniformBorder !== undefined;
    const paintSides = combined || artwork !== undefined ? singlePaintSide : undefined;
    const painted = (paintSides ?? borderSides) as OwnedReadonlyArray<CssSide>;
    const layers: SurfaceTexture[] = [];
    const edges: Record<CssSide, SurfaceTexture[]> = { top: [], right: [], bottom: [], left: [] };
    const used: Record<CssSide, number> = { top: 0, right: 0, bottom: 0, left: 0 };
    const borderState = options.borderState === true
        ? { base: ref<NativeBorder["colors"]>({}), drawn: {} as Partial<Record<CssSide, RGBA>> }
        : undefined;
    let color: SurfaceTexture | undefined;
    let image: SurfaceTexture | undefined;
    let outline: SurfaceTexture | undefined;
    let mask: MaskTexture | undefined;
    let maskRadius: number | undefined;
    let hasMaskAnchor = false;
    let previousInsets = zeroInsets;
    let previousRadius = 0;
    let artworkRadius: number | undefined;
    let slicedFill = false;
    const fixedOutline = options.fixedBorderRadius !== undefined && uniformBorder?.ok === true
        && sameInsets(uniformBorder.value.insets, onePixelInsets);
    const roundedOutline = options.rounded?.borderOutline;
    const canSliceImage = options.image !== true || (options.maskImage === undefined && options.layers === undefined
        && (options.fixedBorderRadius === 0 || options.liveOutline === true || roundedOutline?.resolveFill !== undefined));
    const nativeOutline = artwork === undefined && canSliceImage && options.pixelSize !== undefined
        && (fixedOutline || options.liveOutline === true) ? roundedOutline : undefined;
    let canSlice = nativeOutline !== undefined && canPlaceOutline() && typeof frame.GetSize === "function"
        && typeof frame.HasScript === "function" && typeof frame.HookScript === "function"
        && reveal(frame.HasScript("OnSizeChanged")) === true;
    let sliceUnavailable = false;
    let sliceActive = false;
    let sliceRadius: number | undefined, sliceScale: number | undefined;
    let sliceFillRadius: number | undefined;
    let imageMask: MaskTexture | undefined;
    let imageMaskRadius: number | undefined;
    let imageMaskAnchored = false;
    let imageMaskAttached = false;
    let lastSizeWidth: number | undefined, lastSizeHeight: number | undefined;
    let minOutlineSize: number | undefined;

    function outlineFits() {
        if (minOutlineSize === undefined || lastSizeWidth === undefined || lastSizeHeight === undefined) return "fallback";
        if (lastSizeWidth <= 0 || lastSizeHeight <= 0) return "pending";
        return lastSizeWidth >= minOutlineSize && lastSizeHeight >= minOutlineSize ? "ready" : "fallback";
    }

    function borderSizeChanged(this: void, width: number, height: number) {
        const previous = outlineFits();
        const shortSide = lastSizeWidth === undefined || lastSizeHeight === undefined ? undefined : Math.min(lastSizeWidth, lastSizeHeight);
        lastSizeWidth = reveal(width);
        lastSizeHeight = reveal(height);
        return !sliceUnavailable && minOutlineSize !== undefined && (outlineFits() !== previous
            || nativeOutline?.resolveFill !== undefined && lastSizeWidth !== undefined && lastSizeHeight !== undefined
                && Math.min(lastSizeWidth, lastSizeHeight) !== shortSide);
    }

    function canPlaceOutline() {
        if (typeof frame.IsProtected !== "function" || typeof frame.IsForbidden !== "function"
            || reveal(frame.IsForbidden()) !== false) return false;
        const [protectedState, explicit] = frame.IsProtected();
        return reveal(protectedState) === false && reveal(explicit) === false;
    }

    function shown(layer: SurfaceTexture, visible: boolean) {
        if (layer.shown === visible) return;
        layer.texture.SetShown(visible);
        layer.shown = visible;
    }

    function tint(layer: SurfaceTexture, red: number, green: number, blue: number, alpha: number) {
        if (layer.red === red && layer.green === green && layer.blue === blue && layer.alpha === alpha) return;
        layer.texture.SetVertexColor(red, green, blue, alpha);
        layer.red = red;
        layer.green = green;
        layer.blue = blue;
        layer.alpha = alpha;
    }

    function attach(layer: SurfaceTexture, next: MaskTexture) {
        if (!layer.masked) {
            layer.texture.AddMaskTexture(next);
            layer.masked = true;
        }
    }

    function detach(layer: SurfaceTexture, old: MaskTexture) {
        if (layer.masked) {
            layer.texture.RemoveMaskTexture(old);
            layer.masked = false;
        }
    }

    function makeLayer(layer: "BACKGROUND" | "BORDER", level: number, solid: boolean, maskable = true) {
        const texture = frame.CreateTexture(undefined, layer, undefined, level);
        const entry: SurfaceTexture = { texture, shown: true, masked: false };
        layers.push(entry);
        shown(entry, false);
        if (solid) texture.SetColorTexture(1, 1, 1, 1);
        if (maskable && mask !== undefined && maskRadius !== undefined) attach(entry, mask);
        return entry;
    }

    function applyMask(target: MaskTexture, radius: number) {
        if (radius > 0) return options.rounded?.applyMask(target, radius) === true;
        if (target.SetTexture(white, maskWrap, maskWrap) === false) return false;
        target.SetTextureSliceMargins?.(0, 0, 0, 0);
        return true;
    }

    function setMask(radius: number | undefined): Result<void> {
        if (maskRadius === radius) return ok(undefined);
        if (radius === undefined) {
            if (mask !== undefined) for (const layer of layers) detach(layer, mask);
            maskRadius = undefined;
            return ok(undefined);
        }
        if (typeof frame.CreateMaskTexture !== "function") {
            return radius === 0 ? ok(undefined) : fail(`CSS border radius ${radius} requires native masks`);
        }
        if (radius > 0 && options.rounded === undefined) return fail(`Unsupported CSS border radius ${radius}`);
        const target = mask ??= frame.CreateMaskTexture();
        const previous = maskRadius;
        const next = scope.protect(() => applyMask(target, radius));
        if (!next.ok || !next.value) {
            if (previous !== undefined) scope.protect(() => applyMask(target, previous));
            return next.ok ? fail(`Unsupported CSS border radius ${radius}`) : next;
        }
        if (!hasMaskAnchor) {
            target.SetAllPoints(frame);
            hasMaskAnchor = true;
        }
        for (const layer of layers) {
            if (layer === outline) continue;
            // A square background already fits the frame. Sampling a stretched mask softens its edges.
            if (radius === 0 && (layer === color || layer === image)) detach(layer, target);
            else attach(layer, target);
        }
        maskRadius = radius;
        return ok(undefined);
    }

    function nextPart(side: CssSide, solid = true): SurfaceTexture {
        const index = used[side]++;
        const parts = edges[side] as OwnedArray<SurfaceTexture>;
        let part = parts[index];
        if (part === undefined) {
            part = makeLayer("BORDER", -8, solid);
            if (options.pixelSize !== undefined) {
                part.texture.SetSnapToPixelGrid?.(false);
                part.texture.SetTexelSnappingBias?.(0);
            }
            parts.push(part);
        } else {
            part.texture.ClearAllPoints();
            if (solid && part.cutout !== undefined) {
                part.texture.SetColorTexture(1, 1, 1, 1);
                part.cutout = undefined;
                part.red = undefined;
            }
        }
        return part;
    }

    function band(side: CssSide, inset: number, start: Point, end: Point, first: number, last: number, horizontal: boolean) {
        if (inset === 0) return;
        const part = nextPart(combined ? "top" : side).texture;
        part.SetPoint(start, frame, start, horizontal ? first : 0, horizontal ? 0 : -first);
        part.SetPoint(end, frame, end, horizontal ? -last : 0, horizontal ? 0 : last);
        if (horizontal) part.SetHeight(inset);
        else part.SetWidth(inset);
    }

    function corner(point: Point, horizontal: CssSide, vertical: CssSide, height: number, width: number, radius: number) {
        if (radius === 0 || (height === 0 && width === 0)) return;
        const xSign = point === "TOPLEFT" || point === "BOTTOMLEFT" ? 1 : -1;
        const ySign = point === "TOPLEFT" || point === "TOPRIGHT" ? -1 : 1;
        const outerX = Math.max(radius, width);
        const outerY = Math.max(radius, height);
        const innerX = outerX - width;
        const innerY = outerY - height;

        function patch(side: CssSide, x: number, y: number, w: number, h: number) {
            if (w <= 0 || h <= 0) return;
            const part = nextPart(side).texture;
            part.SetPoint(point, frame, point, x * xSign, y * ySign);
            part.SetSize(w, h);
        }

        function paint(top: number, bottom: number, limit: number) {
            // The neighboring spans share a tint and sum to the same masked row.
            if (combined) {
                patch("top", 0, top, limit, bottom - top);
                return;
            }
            const split = height === 0 ? limit : Math.min(limit, (top + bottom) * width / (2 * height));
            patch(vertical, 0, top, split, bottom - top);
            patch(horizontal, split, top, limit - split, bottom - top);
        }

        paint(0, height, outerX);
        // The mask draws the outer arc. Sample the inner curve in a bounded number of strips so thin borders
        // continue around the corner even when their thickness is smaller than the radius.
        const strips = Math.min(5, Math.ceil(innerY));
        for (let index = 0; index < strips; index++) {
            const top = height + innerY * index / strips;
            const bottom = height + innerY * (index + 1) / strips;
            const progress = 1 - index / strips;
            paint(top, bottom, outerX - innerX * Math.sqrt(1 - progress * progress));
        }
    }

    function bakedCorner(point: Point, radius: number, art: RoundedBorderCorner): boolean {
        const part = nextPart("top", false);
        const texture = part.texture;
        if (part.cutout !== art.asset) {
            part.cutout = art.asset;
            part.red = undefined;
            if (texture.SetTexture(art.asset) === false) return false;
        }
        const { extent } = art;
        const right = point === "TOPRIGHT" || point === "BOTTOMRIGHT";
        const bottom = point === "BOTTOMLEFT" || point === "BOTTOMRIGHT";
        texture.SetTexCoord(right ? extent : 0, right ? 0 : extent, bottom ? extent : 0, bottom ? 0 : extent);
        texture.SetPoint(point, frame, point, 0, 0);
        texture.SetSize(radius, radius);
        return true;
    }

    function geometry(insets: Insets, radius: number, art?: RoundedBorderCorner) {
        const [top, right, bottom, left] = insets;
        const startX = radius > 0 ? Math.max(radius, left) : 0;
        const endX = radius > 0 ? Math.max(radius, right) : 0;
        const startY = Math.max(radius, top);
        const endY = Math.max(radius, bottom);
        for (const side of borderSides) used[side] = 0;
        band("top", top, "TOPLEFT", "TOPRIGHT", startX, endX, true);
        band("bottom", bottom, "BOTTOMLEFT", "BOTTOMRIGHT", startX, endX, true);
        band("left", left, "TOPLEFT", "BOTTOMLEFT", startY, endY, false);
        band("right", right, "TOPRIGHT", "BOTTOMRIGHT", startY, endY, false);
        if (art !== undefined) {
            const bands = used.top;
            if (bakedCorner("TOPLEFT", radius, art) && bakedCorner("TOPRIGHT", radius, art)
                && bakedCorner("BOTTOMLEFT", radius, art) && bakedCorner("BOTTOMRIGHT", radius, art)) return;
            used.top = bands;
        }
        corner("TOPLEFT", "top", "left", top, left, radius);
        corner("TOPRIGHT", "top", "right", top, right, radius);
        corner("BOTTOMLEFT", "bottom", "left", bottom, left, radius);
        corner("BOTTOMRIGHT", "bottom", "right", bottom, right, radius);
    }

    function supportsPixelOutline(texture: Texture | MaskTexture) {
        return typeof texture.SetTextureSliceMargins === "function" && typeof texture.SetTextureSliceMode === "function"
            && typeof texture.SetIgnoreParentScale === "function" && typeof texture.SetScale === "function"
            && typeof texture.SetSnapToPixelGrid === "function" && typeof texture.SetTexelSnappingBias === "function";
    }

    function configurePixelSlice(texture: Texture | MaskTexture, radius: number, mode: number) {
        const margin = Math.max(1, radius);
        texture.SetIgnoreParentScale(true);
        texture.SetTexelSnappingBias(0);
        texture.SetSnapToPixelGrid(true);
        texture.SetTextureSliceMargins(margin, margin, margin, margin);
        texture.SetTextureSliceMode(mode);
    }

    function showPixelImageMask(visible: boolean) {
        if (image === undefined || imageMask === undefined || imageMaskAttached === visible) return;
        if (visible) image.texture.AddMaskTexture(imageMask);
        else image.texture.RemoveMaskTexture(imageMask);
        imageMaskAttached = visible;
    }

    function setPixelImageMask(deviceRadius: number, scale: number) {
        if (image === undefined) return true;
        if (nativeOutline === undefined || typeof frame.CreateMaskTexture !== "function") return false;
        const target = imageMask ??= frame.CreateMaskTexture();
        if (!supportsPixelOutline(target)) return false;
        if (imageMaskRadius !== deviceRadius) {
            const asset = nativeOutline.resolveFill?.(deviceRadius);
            if (asset === undefined) return false;
            imageMaskRadius = undefined;
            if (target.SetTexture(asset, maskWrap, maskWrap) === false) return false;
            if (!imageMaskAnchored) {
                target.SetAllPoints(frame);
                imageMaskAnchored = true;
            }
            configurePixelSlice(target, deviceRadius, nativeOutline.stretched);
        }
        if (imageMaskRadius !== deviceRadius || sliceScale !== scale) target.SetScale(scale);
        imageMaskRadius = deviceRadius;
        return true;
    }

    function restoreFill() {
        if (color === undefined || sliceFillRadius === undefined) return;
        const texture = color.texture;
        texture.SetIgnoreParentScale(false);
        texture.SetScale(1);
        texture.SetTextureSliceMargins(0, 0, 0, 0);
        texture.SetColorTexture(1, 1, 1, 1);
        if (colorR !== undefined && colorG !== undefined && colorB !== undefined && colorA !== undefined) {
            texture.SetVertexColor(colorR, colorG, colorB, colorA);
        }
        sliceFillRadius = undefined;
    }

    function setPixelFill(deviceRadius: number, scale: number) {
        if (color === undefined || nativeOutline === undefined) return;
        const texture = color.texture;
        if (sliceFillRadius !== deviceRadius) {
            const asset = nativeOutline.resolveFill?.(deviceRadius);
            if (asset === undefined || texture.SetTexture(asset) === false) return restoreFill();
            configurePixelSlice(texture, deviceRadius, nativeOutline.stretched);
            if (colorR !== undefined && colorG !== undefined && colorB !== undefined && colorA !== undefined) {
                texture.SetVertexColor(colorR, colorG, colorB, colorA);
            }
        }
        if (sliceFillRadius !== deviceRadius || sliceScale !== scale) texture.SetScale(scale);
        sliceFillRadius = deviceRadius;
    }

    function setPixelOutline(pixel: number, radius: number) {
        minOutlineSize = undefined;
        const hasRadius = radius > 0;
        if (nativeOutline === undefined || sliceUnavailable || !canPlaceOutline()) return false;
        if (hasRadius && (radius <= pixel || (image !== undefined && nativeOutline.resolveFill === undefined))) return false;
        const scale = physicalPixelScale();
        if (scale === undefined) return false;
        let deviceRadius = Math.round(radius / pixel);
        if (lastSizeWidth === undefined || lastSizeHeight === undefined) {
            const [width, height] = frame.GetSize();
            lastSizeWidth = reveal(width);
            lastSizeHeight = reveal(height);
        }
        // A small surface can share a slightly smaller radius between fill and outline.
        if (hasRadius && nativeOutline.resolveFill !== undefined && lastSizeWidth !== undefined && lastSizeHeight !== undefined
            && lastSizeWidth > 0 && lastSizeHeight > 0) {
            const shortSide = Math.min(lastSizeWidth, lastSizeHeight);
            deviceRadius = Math.max(1, Math.min(deviceRadius, Math.floor((shortSide / pixel - 1) / 2)));
        }
        // Both caps must fit even after the client rounds the vertices to display pixels.
        minOutlineSize = (deviceRadius === 0 ? 3 : 2 * Math.max(2, deviceRadius) + 1) * pixel;
        const fit = outlineFits();
        if (fit !== "ready") return fit === "pending";
        const asset = nativeOutline.resolve(deviceRadius);
        if (asset === undefined || (hasRadius && !setPixelImageMask(deviceRadius, scale))) return false;

        if (outline === undefined) {
            outline = makeLayer("BORDER", -8, false, false);
            const texture = outline.texture;
            if (!supportsPixelOutline(texture)) {
                sliceUnavailable = true;
                return false;
            }
            texture.SetAllPoints(frame);
        }
        const texture = outline.texture;
        if (sliceRadius !== deviceRadius) {
            sliceRadius = undefined;
            if (texture.SetTexture(asset) === false) return false;
            configurePixelSlice(texture, deviceRadius, nativeOutline.stretched);
            sliceRadius = deviceRadius;
        }
        if (hasRadius) {
            setPixelFill(deviceRadius, scale);
            if (image !== undefined && color !== undefined && sliceFillRadius !== deviceRadius) return false;
        }
        if (sliceScale !== scale) {
            texture.SetScale(scale);
            sliceScale = scale;
        }
        return true;
    }

    function setBorder(border?: CssBorder, authoredRadius?: number): Result<void> {
        const radius = authoredRadius ?? 0;
        if (!scope.isActive()) return fail("CSS surface scope is disposed");
        if (isSecret(radius) || !Number.isFinite(radius) || radius < 0) return fail("Invalid CSS border radius");
        if (slicedFill) {
            return border === undefined && radius === options.fixedFillRadius ? ok(undefined) : fail("A fixed CSS fill cannot change shape");
        }
        const read = uniformBorder ?? readBorder(border, options.environment);
        if (!read.ok) return read;
        const { insets: logical, colors } = read.value;
        if (artwork !== undefined) {
            const edge = colors.top;
            if (border !== undefined && (!logical.every(amount => amount === 1) || edge === undefined
                || !borderSides.every(side => colors[side]?.literal === edge.literal))) {
                return fail("Native rounded art requires a uniform 1px CSS border");
            }
            const configured = scope.protect(() => {
                const changed = artworkRadius !== radius;
                if (changed && color !== undefined) artwork(color.texture, radius, false);
                if (edge === undefined) {
                    if (outline !== undefined) shown(outline, false);
                    if (borderState !== undefined) borderState.drawn.top = undefined;
                } else {
                    if (outline === undefined) {
                        outline = makeLayer("BORDER", -8, false);
                        outline.texture.SetAllPoints(frame);
                    }
                    if (changed || !outline.shown) artwork(outline.texture, radius, true);
                    const drawn = borderState === undefined ? undefined : borderState.drawn.top;
                    const [r, g, b, a] = drawn ?? edge.rgba;
                    tint(outline, r, g, b, a);
                    shown(outline, true);
                }
                artworkRadius = radius;
                if (borderState !== undefined) borderState.base.value = colors;
            });
            return configured;
        }
        const pixel = border === undefined && uniformBorder === undefined ? undefined : options.pixelSize?.();
        const snap = (value: number) => value === 0 || pixel === undefined ? value
            : value === 1 ? pixel : Math.max(pixel, snapPixel(value, pixel));
        const insets: Insets = pixel === undefined ? logical : [snap(logical[0]), snap(logical[1]), snap(logical[2]), snap(logical[3])];
        const configured = scope.protect(() => {
            const edge = colors.top;
            const uniform = edge !== undefined && (combined
                || borderSides.every(side => colors[side]?.literal === edge.literal));
            if (canSlice && authoredRadius !== undefined && pixel !== undefined && edge !== undefined
                && uniform && sameInsets(logical, onePixelInsets)) {
                const sliced = scope.protect(() => setPixelOutline(pixel, radius));
                if (!sliced.ok) sliceUnavailable = true;
                if (sliced.ok && sliced.value) {
                    if (radius === 0) {
                        restoreFill();
                        imageMaskRadius = undefined;
                    }
                    const clippedImage = imageMaskRadius !== undefined && outlineFits() === "ready";
                    if (!clippedImage) showPixelImageMask(false);
                    const needsMask = (color !== undefined && sliceFillRadius === undefined)
                        || (image !== undefined && !clippedImage);
                    const masked = setMask(needsMask && radius > 0 ? radius : undefined);
                    if (!masked.ok) return masked;
                    if (clippedImage) showPixelImageMask(true);
                    if (!sliceActive) {
                        for (const side of borderSides) for (const part of edges[side] as OwnedArray<SurfaceTexture>) shown(part, false);
                    }
                    sliceActive = true;
                    if (outline !== undefined) {
                        const [r, g, b, a] = borderState?.drawn.top ?? edge.rgba;
                        tint(outline, r, g, b, a);
                        shown(outline, true);
                    }
                    if (borderState !== undefined) borderState.base.value = colors;
                    return ok(undefined);
                }
            }
            const switching = sliceActive;
            if (switching && outline !== undefined) shown(outline, false);
            showPixelImageMask(false);
            restoreFill();
            sliceActive = false;
            const canOverflow = logical.some(width => width > 1);
            const masked = setMask(radius > 0 ? radius : canOverflow ? 0 : undefined);
            if (!masked.ok) return masked;
            if (switching || radius !== previousRadius || !sameInsets(previousInsets, insets)) {
                // A rounded corner texture provides only the inner cutout. The mask defines the outer edge.
                const onePixel = pixel !== undefined && pixel > 0 && radius > pixel && combined && options.borderPaint?.width === 1
                    && logical[0] === 1 && logical[1] === 1 && logical[2] === 1 && logical[3] === 1;
                const art = onePixel ? options.rounded?.resolveBorderCorner?.(Math.round(radius / pixel)) : undefined;
                geometry(insets, radius, art);
                previousRadius = radius;
                previousInsets = insets;
            }
            for (const side of painted) {
                const base = colors[side];
                if (base === undefined && borderState !== undefined) borderState.drawn[side] = undefined;
                const drawn = base === undefined || borderState === undefined ? undefined : borderState.drawn[side];
                const paint = drawn ?? base?.rgba;
                const parts = edges[side] as OwnedArray<SurfaceTexture>;
                for (let index = 0; index < parts.length; index++) {
                    const part = parts[index];
                    if (paint === undefined || index >= used[side]) shown(part, false);
                    else {
                        tint(part, paint[0], paint[1], paint[2], paint[3]);
                        shown(part, true);
                    }
                }
            }
            if (borderState !== undefined) borderState.base.value = colors;
            return ok(undefined);
        });
        return configured.ok ? configured.value : configured;
    }

    const borderPaint: CssSurface["borderPaint"] = borderState === undefined ? undefined : {
        sides: paintSides,
        read: side => borderState.base.value[side]?.literal,
        write(this: void, side, red, green, blue, alpha) {
            if (!scope.isActive() || borderState.base.value[side] === undefined) return;
            const drawn = borderState.drawn[side] ??= [red, green, blue, alpha];
            drawn[0] = red;
            drawn[1] = green;
            drawn[2] = blue;
            drawn[3] = alpha;
            if (sliceActive || artwork !== undefined) {
                if (outline !== undefined && side === "top") tint(outline, red, green, blue, alpha);
                return;
            }
            const parts = edges[side] as OwnedArray<SurfaceTexture>;
            for (let index = 0; index < used[side]; index++) tint(parts[index], red, green, blue, alpha);
        },
    };

    let colorR: number | undefined, colorG: number | undefined, colorB: number | undefined, colorA: number | undefined;
    function setBackgroundColor(r: number, g: number, b: number, a: number) {
        if (!scope.isActive() || color === undefined || (r === colorR && g === colorG && b === colorB && a === colorA)) return;
        color.texture.SetVertexColor(r, g, b, a);
        shown(color, a > 0);
        colorR = r;
        colorG = g;
        colorB = b;
        colorA = a;
    }

    function release() {
        showPixelImageMask(false);
        for (const layer of layers) {
            shown(layer, false);
            if (mask !== undefined) detach(layer, mask);
        }
        mask?.Hide();
        imageMask?.Hide();
    }

    const created = scope.protect(() => {
        if (options.color === true) {
            const fill = options.fixedFillRadius;
            color = makeLayer("BACKGROUND", -8, artwork === undefined && fill === undefined);
            color.texture.SetAllPoints(frame);
            if (canSlice && !supportsPixelOutline(color.texture)) canSlice = false;
            if (fill !== undefined) {
                slicedFill = options.rounded?.applyExactFill?.(color.texture, fill) === true;
                if (!slicedFill) color.texture.SetColorTexture(1, 1, 1, 1);
            }
        }
        if (options.image === true) {
            image = makeLayer("BACKGROUND", -7, false);
            image.texture.SetAllPoints(frame);
        }
    });
    if (!created.ok) {
        scope.protect(release);
        return created;
    }
    const cleanup = scope.onDispose(release);
    if (!cleanup.ok) {
        scope.protect(release);
        return cleanup;
    }
    const background = image;
    if (background !== undefined && options.backgroundSize !== undefined && options.dimensions !== undefined) {
        const fit = imageFit(background.texture, { path: "", width: options.dimensions.width, height: options.dimensions.height },
            options.backgroundSize, options.backgroundPosition);
        const fitted = fitStandalone(scope, background.texture, frame, fit, options.backgroundSize === "contain", true);
        if (fitted !== undefined) return fitted;
    }
    if (options.layers !== undefined) {
        let level = -6;
        for (const source of options.layers as OwnedReadonlyArray<NonNullable<BackgroundImage>>) {
            const entry = makeLayer("BACKGROUND", level++, false);
            entry.texture.SetAllPoints(frame);
            const draw = createBackgroundPainter(entry.texture, visible => shown(entry, visible), options.environment);
            const clip = options.cornerMask ?? options.maskImage;
            if (clip !== undefined) {
                const applied = mountImageMask(scope, frame, entry.texture, clip);
                if (!applied.ok) return applied;
            }
            const installed = scope.watchEffect(() => {
                const result = draw(source);
                if (!result.ok) return result;
            });
            if (!installed.ok) return installed;
        }
    }
    if (options.cornerMask !== undefined) {
        if (color !== undefined) {
            const fill = mountImageMask(scope, frame, color.texture, options.cornerMask);
            if (!fill.ok) return fill;
        }
        if (background !== undefined) {
            const clip = mountImageMask(scope, frame, background.texture, options.cornerMask);
            if (!clip.ok) return clip;
        }
    }
    const paintImage = background === undefined ? undefined
        : createBackgroundPainter(background.texture, visible => shown(background, visible), options.environment);
    if (background !== undefined && options.maskImage !== undefined) {
        const applied = mountImageMask(scope, frame, background.texture, options.maskImage);
        if (!applied.ok) return applied;
    }
    function setBackgroundImage(next?: BackgroundImage): Result<void> {
        return scope.isActive() && paintImage !== undefined ? paintImage(next) : ok(undefined);
    }
    const responsiveBorder = canSlice ? {
        resize: borderSizeChanged,
        useFallback: () => { canSlice = false; },
    } : undefined;
    return ok({ responsiveBorder, setBorder, borderPaint, setBackgroundColor, setBackgroundImage });
}
