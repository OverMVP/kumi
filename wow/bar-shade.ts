import { fail, ok, type Result } from "../src/result";
import type { StatusBar, Texture } from "./frames";
import { api } from "./native";
import { protect } from "./protect";

type Mask = Parameters<Texture["AddMaskTexture"]>[0];
type Side = "bottom" | "top" | "left" | "right";
type Color = readonly [red: number, green: number, blue: number];

export interface BarShadeOptions {
    readonly mask?: Mask;
    readonly sublevel?: number;
}

export interface BarShadeStyle {
    readonly shown: boolean;
    readonly side?: Side;
    readonly color?: Color;
    readonly opacity?: number;
}

export interface BarShade {
    readonly texture: Texture;
    setMask(this: void, mask?: Mask): void;
    follow(this: void, fill: Texture): void;
    paint(this: void, style: BarShadeStyle): void;
}

const white = "Interface\\Buttons\\WHITE8X8";
const black: Color = [0, 0, 0];

/** Shade a native fill using its moving edge as the anchor. */
export function createBarShade(bar: StatusBar, fill: Texture, options: BarShadeOptions = {}): Result<BarShade> {
    let allocated: Texture | undefined;
    const setup = protect((): Result<BarShade> => {
        const texture = bar.CreateTexture(undefined, "ARTWORK", undefined, options.sublevel ?? 7);
        allocated = texture;
        texture.Hide();
        if (texture.SetTexture(white) === false) return fail("The client could not set the bar shade texture");

        let mask = options.mask;
        if (mask !== undefined) texture.AddMaskTexture(mask);
        let followedFill: Texture | undefined;
        let painted: readonly [Side, number, number, number, number] | undefined;

        function setMask(this: void, next?: Mask): void {
            if (mask === next) return;
            const previous = mask;
            if (previous !== undefined && !protect(() => texture.RemoveMaskTexture(previous)).ok) return;

            mask = undefined;
            if (next !== undefined && protect(() => texture.AddMaskTexture(next)).ok) mask = next;
        }

        function follow(this: void, next: Texture): void {
            if (followedFill === next) return;
            followedFill = undefined;
            texture.ClearAllPoints();
            texture.SetPoint("TOPLEFT", bar, "TOPLEFT");
            texture.SetPoint("BOTTOMRIGHT", next, "BOTTOMRIGHT");
            followedFill = next;
        }

        function paint(this: void, style: BarShadeStyle): void {
            texture.SetShown(style.shown);
            if (!style.shown) return;

            const side = style.side ?? "bottom";
            const [r, g, b] = style.color ?? black;
            const opacity = Math.max(0, Math.min(1, style.opacity ?? 0.4));
            if (painted?.[0] === side && painted[1] === r && painted[2] === g && painted[3] === b && painted[4] === opacity) return;

            const createColor = api.CreateColor;
            if (createColor !== undefined && texture.SetGradient !== undefined) {
                const orientation = side === "top" || side === "bottom" ? "VERTICAL" : "HORIZONTAL";
                // Native gradients run bottom to top or left to right.
                const first = side === "bottom" || side === "left" ? opacity : 0;
                const last = side === "top" || side === "right" ? opacity : 0;
                texture.SetGradient(orientation, createColor(r, g, b, first), createColor(r, g, b, last));
            } else {
                texture.SetVertexColor(r, g, b, opacity / 2);
            }
            painted = [side, r, g, b, opacity];
        }

        follow(fill);
        return ok({ texture, setMask, follow, paint });
    });

    if (setup.ok) return setup.value;
    protect(() => allocated?.Hide());
    return setup;
}
