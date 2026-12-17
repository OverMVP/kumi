import type { CssSide } from "../src/css-v1";
import type { Frame } from "./frames";
import type { RoundedBorderCorner } from "./rounded-texture";
import { type SurfaceTexture } from "./css-surface-layers";

export type Insets = readonly [top: number, right: number, bottom: number, left: number];
type Point = "TOPLEFT" | "TOPRIGHT" | "BOTTOMRIGHT" | "BOTTOMLEFT";

export const borderSides = ["top", "right", "bottom", "left"] as const;

export function createBorderGeometry(frame: Frame, combined: boolean, used: Record<CssSide, number>,
    nextPart: (this: void, side: CssSide, solid?: boolean) => SurfaceTexture) {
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

    return geometry;
}
