import type { MaskTexture, StatusBar, Texture } from "../../wow/frames";
import { createRoundedTextures, type RoundedTextureResolverOptions } from "../../wow/rounded-texture";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

function check(condition: boolean, label: string) {
    if (!condition) error(label);
}

const failedPath = "Interface\\AddOns\\Test\\Assets\\missing.tga";
const sidePath = "Interface\\AddOns\\Test\\Assets\\border.tga";
const fallbackPath = "Interface\\Buttons\\WHITE8X8";
const wrap = "CLAMPTOBLACKADDITIVE";

class FakeTexture {
    readonly writes: (string | number | undefined)[] = [];
    current?: string | number;
    wrapX?: string;
    wrapY?: string;
    margin?: number;
    alpha?: number;
    anchor?: object;
    mask?: FakeTexture;

    constructor(private readonly rejected?: string) {}

    SetTexture(asset?: string | number, wrapX?: string, wrapY?: string) {
        this.writes.push(asset);
        if (asset === this.rejected && this.rejected !== undefined) return false;
        this.current = asset;
        this.wrapX = wrapX;
        this.wrapY = wrapY;
        // A native call without a return value still loaded the art.
    }

    SetTextureSliceMargins(left: number, right: number, top: number, bottom: number) {
        check(left === right && left === top && left === bottom, "uniform native slice margins");
        this.margin = left;
    }

    SetTextureSliceMode(mode: number) { check(mode === 1, "stretched slice mode"); }
    SetAlpha(alpha: number) { this.alpha = alpha; }
    SetAllPoints(anchor: object) { this.anchor = anchor; }
    AddMaskTexture(mask: FakeTexture) { this.mask = mask; }
    RemoveMaskTexture(mask: FakeTexture) {
        check(this.mask === mask && mask.current === fallbackPath && mask.wrapX === wrap && mask.wrapY === wrap,
            "clear the attached mask before removing it");
        this.mask = undefined;
    }

    native() { return this as unknown as Texture; }
}

const lookups: string[] = [];
const options: RoundedTextureResolverOptions = {
    radii: [1, 4, 3, 2],
    fallback: () => fallbackPath,
    stretched: 1,
    resolveArt(radius, outline, side) {
        lookups.push(radius + ":" + (side ?? "full"));
        if (outline) return radius === 1 && side === "right" ? sidePath : undefined;
        if (side !== undefined) return;
        if (radius === 4) return failedPath;
        if (radius === 3) return 123456;
    },
};
const rounds = createRoundedTextures(options);
const fill = new FakeTexture(failedPath);
rounds.apply(fill.native(), 4, false, "left");
check(lookups.join(",") === "4:left,4:full,3:full", "missing side falls through to decreasing full variants");
check(fill.writes.length === 2 && fill.writes[0] === failedPath && fill.writes[1] === 123456 && fill.margin === 3,
    "skip missing art, then accept FileID after native false");

const edge = new FakeTexture();
rounds.apply(edge.native(), 1, true, "right");
check(edge.current === sidePath && edge.margin === 1 && edge.alpha === 1, "keep the exact side border margin");
rounds.apply(edge.native(), 1, true);
check(edge.current === fallbackPath && edge.margin === 0 && edge.alpha === 0, "a missing outline uses transparent white");

const legacy = createRoundedTextures({
    directory: () => "Legacy/",
    fallback: () => fallbackPath,
    radii: [1, 2],
    stretched: 1,
});
const legacyEdge = new FakeTexture("Legacy/Round1Border");
legacy.apply(legacyEdge.native(), 1, true);
check(legacyEdge.writes.join(",") === "Legacy/Round1Border,Legacy/Round2Border" && legacyEdge.margin === 2,
    "preserve the directory path and radius-two fallback");

const mask = new FakeTexture(failedPath);
let maskCreations = 0;
const bar = { CreateMaskTexture() { maskCreations++; return mask; } };
const masked = rounds.bindStatusBarFill(bar as unknown as StatusBar, fill.native());
const active = masked.setRadius(4, "left");
check(active !== undefined && maskCreations === 1 && mask.anchor === bar && fill.mask === mask &&
    mask.current === 123456 && mask.wrapX === wrap && mask.wrapY === wrap && fill.current === fallbackPath,
    "bind the resolved mask to the full bar with native wrap");
check(masked.setRadius(4, "left") === active && mask.writes.length === 2, "cache unchanged radius and side");
check(masked.setRadius(1, "left") === undefined && fill.mask === undefined && fill.current === fallbackPath,
    "remove the mask when the variants are gone");
check(masked.setRadius(4, "left") === active && maskCreations === 1, "reuse the detached mask");

const physical = createRoundedTextures({
    radii: [4], stretched: 1, fallback: () => fallbackPath,
    resolveArt: radius => radius === 4 ? 123456 : undefined,
    resolveBorderFill: radius => radius === 3 ? 654321 : undefined,
});
const physicalMask = new FakeTexture();
const nativeMask = physicalMask as unknown as MaskTexture;
check(physical.applyMask(nativeMask, 3) && physicalMask.current === 654321
    && physicalMask.margin === 3 && physicalMask.wrapX === wrap, "use the exact physical fill as a CSS mask");
const exactFill = new FakeTexture();
check(physical.applyExactFill?.(exactFill.native(), 3) === true && exactFill.current === 654321,
    "the exact solid fill has the same radius");
check(!physical.applyMask(nativeMask, 5) && !physical.applyMask(nativeMask, 3.5), "unsupported radii still fail");
const textured = new FakeTexture();
textured.SetTexture("CustomFill");
const exactMask = new FakeTexture();
const exactBar = { CreateMaskTexture() { return exactMask; } };
const bound = physical.bindStatusBarFill(exactBar as unknown as StatusBar, textured.native(), { preserveTexture: true });
check(bound.setRadius(3) !== undefined && exactMask.current === 654321 && textured.current === "CustomFill",
    "exact art masks the bar without replacing its fill");
check(bound.setRadius(0) === undefined && textured.mask === undefined && textured.current === "CustomFill",
    "square corners detach the mask without changing the fill");

print("rounded-texture: ok");
