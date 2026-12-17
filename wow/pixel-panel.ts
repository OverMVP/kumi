import { ownedArray, type OwnedArray } from "../src/owned-collections";
import type { RGB } from "../utils";
import type { Frame, Texture } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { physicalPixel, snapPixel } from "./pixel";
import { setTextureFill } from "./texture-fill";

export interface PixelPanelCorner {
    readonly fill: string | number;
    readonly outline: string | number;
    /** Fraction of the atlas edge occupied by the top-left corner. */
    readonly extent: number;
}

export interface PixelPanelStyle {
    readonly width: number;
    readonly height: number;
    readonly radius?: number;
    /** Local units per physical pixel. Defaults to the frame's effective display scale. */
    readonly pixel?: number;
    readonly fill: RGB;
    /** Separate fill from the top edge to a pixel-snapped seam between the corner bands. */
    readonly topFill?: { readonly height: number; readonly color: RGB; readonly opacity?: number };
    readonly border: RGB;
    /** Draw only the bottom edge of a square panel. */
    readonly borderEdge?: "bottom";
    readonly opacity?: number;
    /** Opacity of the one-pixel outline. Defaults to `opacity`. */
    readonly borderOpacity?: number;
}

const corners = [
    { right: false, bottom: false },
    { right: true, bottom: false },
    { right: false, bottom: true },
    { right: true, bottom: true },
] as const;

function layer(this: void, frame: Frame, stroke: boolean): Texture {
    const region = frame.CreateTexture(undefined, stroke ? "BORDER" : "BACKGROUND");
    // A native ResizeLayoutFrame measures its own regions when computing its bounds.
    setRawField(region, "ignoreInLayout", true);
    region.SetSnapToPixelGrid?.(true);
    region.SetTexelSnappingBias?.(0);
    region.Hide();
    return region;
}

function place(this: void, region: Texture, host: Frame, x: number, y: number, width: number, height: number) {
    region.ClearAllPoints();
    region.SetPoint("TOPLEFT", host, "TOPLEFT", x, -y);
    if (width <= 0 || height <= 0) {
        region.Hide();
        return;
    }
    region.SetSize(width, height);
    region.Show();
}

interface PanelLayers {
    readonly body: Texture;
    top?: Texture;
    readonly edges: OwnedArray<Texture>;
    rounded?: {
        readonly bands: OwnedArray<Texture>;
        readonly fill: OwnedArray<Texture>;
        readonly outline: OwnedArray<Texture>;
    };
}

function createLayers(host: Frame): PanelLayers {
    const body = layer(host, false);
    const edges = ownedArray<Texture>();
    for (let index = 0; index < 4; index += 1) edges.push(layer(host, true));
    return { body, edges };
}

function bindLayers(
    host: Frame,
    layers: PanelLayers,
    resolveCorner?: (this: void, deviceRadius: number) => PixelPanelCorner | undefined,
) {
    let disposed = false;
    const { body, edges } = layers;

    function solid(
        this: void,
        texture: Texture,
        color: RGB,
        opacity: number,
        x: number,
        y: number,
        width: number,
        height: number,
    ) {
        texture.SetColorTexture(color[0], color[1], color[2], opacity);
        place(texture, host, x, y, width, height);
    }

    function apply(this: void, options: PixelPanelStyle) {
        if (disposed) return;
        const { width, height, radius = 0, pixel = physicalPixel(host), fill, border, opacity = 1 } = options;
        const borderOpacity = options.borderOpacity ?? opacity;
        const topOpacity = options.topFill?.opacity ?? opacity;
        if (
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            !Number.isFinite(pixel) ||
            !Number.isFinite(radius) ||
            !Number.isFinite(opacity) ||
            !Number.isFinite(topOpacity) ||
            !Number.isFinite(borderOpacity) ||
            width <= 0 ||
            height <= 0 ||
            pixel <= 0 ||
            radius < 0
        ) {
            hide();
            return;
        }
        const alpha = Math.max(0, Math.min(1, opacity));
        const lineAlpha = Math.max(0, Math.min(1, borderOpacity));
        const w = snapPixel(width, pixel);
        const h = snapPixel(height, pixel);
        const deviceRadius = Math.min(Math.floor(Math.min(w, h) / (2 * pixel)), Math.round(radius / pixel));
        const bottomOnly = options.borderEdge === "bottom";
        const cornerArt = !bottomOnly && deviceRadius > 0 ? resolveCorner?.(deviceRadius) : undefined;
        const r = cornerArt === undefined ? 0 : deviceRadius * pixel;
        const spanX = w - 2 * r;
        const top = options.topFill;
        const split = top !== undefined && top.height > 0
            ? Math.max(r, Math.min(h - r, snapPixel(top.height, pixel))) : 0;
        const topColor = split > 0 && top !== undefined ? top.color : fill;
        const topAlpha = split > 0 ? Math.max(0, Math.min(1, topOpacity)) : alpha;
        if (split > r) {
            layers.top ??= layer(host, false);
            solid(layers.top, topColor, topAlpha, 0, r, w, split - r);
        } else layers.top?.Hide();
        const start = Math.max(r, split);
        solid(body, fill, alpha, 0, start, w, h - r - start);
        solid(edges[1], border, lineAlpha, r, h - pixel, spanX, pixel);
        if (bottomOnly) {
            edges[0].Hide();
            edges[2].Hide();
            edges[3].Hide();
        } else {
            solid(edges[0], border, lineAlpha, r, 0, spanX, pixel);
            const insetY = Math.max(pixel, r);
            solid(edges[2], border, lineAlpha, 0, insetY, pixel, h - 2 * insetY);
            solid(edges[3], border, lineAlpha, w - pixel, insetY, pixel, h - 2 * insetY);
        }

        let rounded = layers.rounded;
        if (cornerArt === undefined) {
            if (rounded !== undefined) {
                for (const texture of rounded.bands) texture.Hide();
                for (const texture of rounded.fill) texture.Hide();
                for (const texture of rounded.outline) texture.Hide();
            }
            return;
        }
        if (rounded === undefined) {
            const bands = ownedArray<Texture>();
            const cornerFill = ownedArray<Texture>();
            const outline = ownedArray<Texture>();
            bands.push(layer(host, false), layer(host, false));
            for (let index = 0; index < corners.length; index += 1) {
                cornerFill.push(layer(host, false));
                outline.push(layer(host, true));
            }
            rounded = { bands, fill: cornerFill, outline };
            layers.rounded = rounded;
        }
        solid(rounded.bands[0], topColor, topAlpha, r, 0, spanX, r);
        solid(rounded.bands[1], fill, alpha, r, h - r, spanX, r);
        const uv = cornerArt.extent;
        for (let index = 0; index < corners.length; index += 1) {
            const corner = corners[index];
            const x = corner.right ? w - r : 0;
            const y = corner.bottom ? h - r : 0;
            const fillPiece = rounded.fill[index];
            const linePiece = rounded.outline[index];
            setTextureFill(fillPiece, cornerArt.fill);
            setTextureFill(linePiece, cornerArt.outline);
            for (const piece of [fillPiece, linePiece]) {
                piece.SetTexCoord(
                    corner.right ? uv : 0,
                    corner.right ? 0 : uv,
                    corner.bottom ? uv : 0,
                    corner.bottom ? 0 : uv,
                );
                place(piece, host, x, y, r, r);
            }
            const color = corner.bottom ? fill : topColor;
            fillPiece.SetVertexColor(color[0], color[1], color[2], corner.bottom ? alpha : topAlpha);
            linePiece.SetVertexColor(border[0], border[1], border[2], lineAlpha);
        }
    }

    function hide(this: void) {
        body.Hide();
        layers.top?.Hide();
        for (const edge of edges) edge.Hide();
        const rounded = layers.rounded;
        if (rounded !== undefined) {
            for (const part of rounded.bands) part.Hide();
            for (const part of rounded.fill) part.Hide();
            for (const part of rounded.outline) part.Hide();
        }
    }

    function dispose(this: void) {
        hide();
        disposed = true;
    }

    return { apply, hide, dispose };
}

/** Separate solid strips from the four small corner patches so the client never stretches the stroke. */
export function attachPixelPanel(
    this: void,
    host: Frame,
    resolveCorner?: (this: void, deviceRadius: number) => PixelPanelCorner | undefined,
) {
    return bindLayers(host, createLayers(host), resolveCorner);
}

const retainedLayers = weakKeys({});

export function isRetainedPanelTexture(this: void, host: Frame, texture: Texture): boolean {
    const layers = rawField<PanelLayers>(retainedLayers, host);
    if (layers === undefined) return false;
    if (layers.body === texture || layers.top === texture || layers.edges.includes(texture)) return true;
    const rounded = layers.rounded;
    return rounded !== undefined && (rounded.bands.includes(texture) || rounded.fill.includes(texture)
        || rounded.outline.includes(texture));
}

/** Reuse the host's pixels across skin leases. Keep host-capturing closures out of the weak table. */
export function reusePixelPanel(
    this: void,
    host: Frame,
    resolveCorner?: (this: void, deviceRadius: number) => PixelPanelCorner | undefined,
) {
    return bindLayers(host, retainedPanel(host), resolveCorner);
}

/** Allocate hidden native skin textures without claiming the host or touching any active lease. */
export function prepareNativePanel(this: void, host: Frame): void {
    retainedPanel(host);
}

function retainedPanel(host: Frame): PanelLayers {
    let layers = rawField<PanelLayers>(retainedLayers, host);
    if (layers === undefined) {
        layers = createLayers(host);
        setRawField(retainedLayers, host, layers);
    }
    return layers;
}
