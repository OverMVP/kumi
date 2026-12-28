import { resolveStyleClasses } from "../../src/style-classes";
import { mountCssSurface } from "../../wow/css-box";
import { cssRoundedTextures } from "../../wow/css-rounded";
import type { CssBorder } from "../../src/css-v1";
import { fail, ok, type Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import { borderInsets, createCssSurface } from "../../wow/css-surfaces";
import type { Frame } from "../../wow/frames";
import { api, type LuaMultiReturn } from "../../wow/native";
import type { RGBA } from "../../utils/colors";
import { protect } from "../../wow/protect";
import { createRoundedTextures } from "../../wow/rounded-texture";
import { mountDecorations } from "../../wow/css-decorations";
import { ref } from "../../src/reactivity";
import type { NativeStyle } from "../../src/elements";
import type { FrameStep } from "../../src/frame-scheduler";
declare function loadstring(this: void, source: string): (this: void) => void;

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

let checks = 0;
function check(condition: unknown, label: string) {
    checks++;
    if (!condition) error(label);
}

function get<Value>(result: Result<Value>): Value {
    return result.ok ? result.value : error(result.reason);
}

type Anchor = { point: string; reference: object; x: number; y: number };
class NativeTexture {
    opacity = 1;
    SetAlpha(value: number) { this.opacity = value; }
    points: Anchor[] = [];
    all?: object;
    width?: number;
    height?: number;
    shown = true;
    mask?: NativeTexture;
    tint?: number[];
    path?: string | number;
    atlas?: string;
    gradient?: { axis: string; start: RGBA; end: RGBA };
    wrap?: string;
    margin?: number;
    stretched?: number;
    resetCoords = 0;
    coords?: number[];
    scale?: number;
    independent = false;
    snapped = false;
    bias?: number;

    constructor(readonly frame: NativeFrame, readonly layer: string, readonly sublevel?: number) {}

    SetAllPoints(anchor: object) { this.frame.layout(); this.all = anchor; }
    ClearAllPoints() { this.frame.layout(); this.points = []; }
    SetPoint(point: string, reference: object, _relative: string, x: number, y: number) {
        this.frame.layout();
        this.points.push({ point, reference, x, y });
    }
    SetSize(width: number, height: number) { this.frame.layout(); this.width = width; this.height = height; }
    SetWidth(width: number) { this.frame.layout(); this.width = width; }
    SetHeight(height: number) { this.frame.layout(); this.height = height; }
    SetShown(shown: boolean) { this.frame.paints++; this.shown = shown; }
    Hide() { this.SetShown(false); }
    SetColorTexture(r: number, g: number, b: number, a: number) {
        this.path = this.atlas = undefined;
        this.SetVertexColor(r, g, b, a);
    }
    SetVertexColor(r: number, g: number, b: number, a: number) { this.frame.paints++; this.tint = [r, g, b, a]; }
    SetGradient(axis: string, start: RGBA, end: RGBA) {
        this.frame.paints++;
        this.gradient = { axis, start, end };
    }
    SetTexture(path: string | number, wrap?: string) {
        this.frame.paints++;
        this.atlas = undefined;
        this.wrap = wrap;
        if (path === "missing") {
            this.path = undefined;
            return false;
        }
        this.path = path;
        return true;
    }
    SetAtlas(atlas: string, useAtlasSize: boolean) {
        if (useAtlasSize) error("Atlas requests native size during paint");
        this.frame.paints++;
        this.path = undefined;
        this.atlas = atlas;
    }
    SetTexCoord(left: number, right: number, top: number, bottom: number) {
        this.frame.paints++;
        this.resetCoords++;
        this.coords = [left, right, top, bottom];
    }
    SetTextureSliceMargins(margin: number) { this.frame.layout(); this.margin = margin; }
    SetTextureSliceMode(mode: number) { this.frame.layout(); this.stretched = mode; }
    SetIgnoreParentScale(ignore: boolean) { this.frame.layout(); this.independent = ignore; }
    SetScale(scale: number) { this.frame.layout(); this.scale = scale; }
    SetSnapToPixelGrid(snap: boolean) { this.frame.layout(); this.snapped = snap; }
    SetTexelSnappingBias(bias: number) { this.frame.layout(); this.bias = bias; }
    AddMaskTexture(mask: NativeTexture) {
        if (this.mask !== undefined) error("A layer must never receive a second mask");
        this.frame.paints++;
        this.mask = mask;
    }
    RemoveMaskTexture(mask: NativeTexture) {
        if (this.mask !== mask) error("Removed a mask that did not belong to this layer");
        this.frame.paints++;
        this.mask = undefined;
    }
}

class NativeFrame {
    textures: NativeTexture[] = [];
    masks: NativeTexture[] = [];
    geometry = 0;
    paints = 0;
    locked = false;
    protectedFrame = false;
    width = 0;
    height = 0;

    IsForbidden() { return false; }
    IsProtected(): LuaMultiReturn<[boolean, boolean]> {
        return $multi(this.protectedFrame, this.protectedFrame);
    }
    HasScript(script: string) { return script === "OnSizeChanged"; }
    HookScript() {}
    GetSize(): LuaMultiReturn<[number, number]> {
        return $multi(this.width, this.height);
    }

    layout() {
        if (this.locked) error("Protected fixture performed a geometry write in combat");
        this.geometry++;
    }
    CreateTexture(_name: undefined, layer: string, _template: undefined, sublevel: number) {
        this.layout();
        const texture = new NativeTexture(this, layer, sublevel);
        this.textures.push(texture);
        return texture;
    }
    CreateMaskTexture() {
        this.layout();
        const mask = new NativeTexture(this, "MASK");
        this.masks.push(mask);
        return mask;
    }
    native() { return this as unknown as Frame; }
}

const runtime = createRuntime(() => () => undefined, undefined, protect);
const scope = runtime.scope();
const frame = new NativeFrame();
function decorations() {
    const host = new NativeFrame();
    let flush: FrameStep | undefined;
    const owner = createRuntime(() => () => undefined, undefined, protect, { driver: {
        start(step) { flush = step; return () => { flush = undefined; }; },
    } }).scope();
    const live = ref<NativeStyle>({ outline: { width: 2, color: "#00ff00" }, outlineOffset: -2 });
    check(mountDecorations(owner, host.native(), live.value, () => live.value) === undefined, "Mount plate outline");
    const top = host.textures[0], left = host.textures[2];
    check(host.textures.length === 4 && top.points[0].x === 0 && top.points[1].y === -2
        && left.points[0].y === -2 && left.points[1].y === 2, "Outline covers four sides without overlapping corners");
    const geometry = host.geometry;
    live.value = { outline: { width: 2, color: "#ff0000" }, outlineOffset: -2 };
    flush?.();
    check(top.tint?.[0] === 1 && left.tint?.[1] === 0 && geometry === host.geometry, "Threat changes tint without touching anchors");
    live.value = { outline: { width: 3, color: "#ff0000" }, outlineOffset: -3 };
    flush?.();
    check(host.textures.length === 4 && top.points[1].y === -3 && left.points[1].y === 3, "Target reuses the same strips");
    owner.dispose();
    check(!top.shown && !left.shown, "Plate disposal hides all strips");
    loadstring("Enum = { UITextureSliceMode = { Stretched = 1 } }")();
    const sliced = new NativeFrame();
    const slices = runtime.scope();
    get(createCssSurface(slices, sliced.native(), { color: true, cornerMask: { path: "round-top", slice: 7 } }));
    check(sliced.textures[0].mask?.margin === 7 && sliced.masks[0].stretched === 1, "Asymmetric corner mask stays sliced on resize");
    check(mountDecorations(slices, sliced.native(), {
        boxShadow: { pad: 14, color: "#00000080", image: { path: "shadow", slice: 19 } },
        borderImage: { path: "edge", slice: 6 },
    }) === undefined, "Mount sliced border and shadow");
    check(sliced.textures[1].layer === "BACKGROUND" && sliced.textures[1].points[0].x === -14
        && sliced.textures[2].margin === 6 && sliced.textures[2].layer === "OVERLAY", "Shadow expands outside border");
    slices.dispose();
    check(sliced.textures[0].mask === undefined && !sliced.textures[1].shown, "Dispose masks and sliced regions");
}
decorations();
function stackedImages() {
    const frame = new NativeFrame();
    const owner = runtime.scope();
    const surface = get(createCssSurface(owner, frame.native(), { image: true, layers: [{ path: "wash" }, { path: "rim" }] }));
    get(surface.setBackgroundImage({ path: "base" }));
    check(frame.textures.length === 3 && frame.textures[0].path === "base" && frame.textures[1].path === "wash"
        && frame.textures[2].path === "rim" && frame.textures[2].sublevel === -5, "Three layers use source order from top to bottom");
    owner.dispose();
    check(!frame.textures[0].shown && !frame.textures[2].shown, "All layers released with their surface");
}
stackedImages();
const registry = createRoundedTextures({
    radii: [2, 4, 8],
    fallback: () => "fallback",
    stretched: 1,
    resolveArt: radius => radius === 2 ? "missing" : 100 + radius,
});
let variable: string | undefined;
const surface = get(createCssSurface(scope, frame.native(), {
    color: true, image: true, rounded: registry,
    environment: name => name === "--edge" ? ok(variable) : fail("Unknown fixture variable"),
}));
const [background, art] = frame.textures;
check(frame.textures.length === 2 && background.all === frame && art.all === frame && !background.shown && !art.shown,
    "Background layers are anchored and hidden at the mount boundary");
check(background.layer === "BACKGROUND" && background.sublevel === -8 && art.sublevel === -7,
    "Background images are above the base fill and behind border art");

const square: CssBorder = {
    top: { width: 1, color: "var(--edge, #00ff00)" }, right: { width: 2, color: "#0000ff" },
    bottom: { width: 3, color: "#808080" }, left: { width: 4, color: "#ff0000" },
};
check(borderInsets(square).join(",") === "1,2,3,4" && borderInsets().join(",") === "0,0,0,0",
    "All four normalized border widths go to content insets in CSS order");
get(surface.setBorder(square));
const [top, bottom, left, right] = frame.textures.slice(2);
const mask = frame.masks[0];
check(frame.masks.length === 1 && mask.all === frame && mask.margin === 0 && mask.wrap === "CLAMPTOBLACKADDITIVE",
    "A square mask keeps wide edges inside their owner's outer bounds");
check(background.mask === undefined && art.mask === undefined && [top, bottom, left, right].every(edge => edge.mask === mask),
    "A square mask clips only the border bands; full-size backgrounds paint directly");
check(top.height === 1 && top.points[0].point === "TOPLEFT" && top.points[1].point === "TOPRIGHT"
    && bottom.height === 3 && bottom.points[0].point === "BOTTOMLEFT" && top.points[0].reference === frame,
    "Horizontal edges anchor to the inside of the outer box");
check(left.width === 4 && right.width === 2 && left.points[0].y === -1 && left.points[1].y === 3
    && right.points[0].point === "TOPRIGHT" && right.points[1].point === "BOTTOMRIGHT",
    "Side edges respect both horizontal widths and do not overlap rectangular corners");
check(left.tint?.join(",") === "1,0,0,1" && right.tint?.join(",") === "0,0,1,1" && top.tint?.join(",") === "0,1,0,1",
    "Side colors and live style environment fallback paint independently");

let writes = frame.geometry;
let paints = frame.paints;
get(surface.setBorder(square));
check(frame.geometry === writes && frame.paints === paints, "Identical border values cause no native writes");
frame.locked = true;
variable = "#abcdef";
get(surface.setBorder(square));
check(frame.geometry === writes && top.tint?.[0] === 171 / 255 && left.tint?.[0] === 1,
    "A protected border-color token repaints only changed edges");
variable = "invalid";
paints = frame.paints;
check(!surface.setBorder(square).ok && frame.geometry === writes && frame.paints === paints && top.tint?.[0] === 171 / 255,
    "An invalid live token retains the full last valid surface");
variable = undefined;

surface.setBackgroundColor(1, 0.2, 0, 0.5);
surface.setBackgroundImage({ path: "./Interface/AddOns/Fixture/Tab.tga" });
check(background.shown && background.tint?.join(",") === "1,0.2,0,0.5" && art.shown
    && art.path === "Interface\\AddOns\\Fixture\\Tab.tga" && frame.geometry === writes,
    "Color and local texture paint operate in combat without geometry writes");
paints = frame.paints;
surface.setBackgroundColor(1, 0.2, 0, 0.5);
surface.setBackgroundImage({ path: "./Interface/AddOns/Fixture/Tab.tga" });
check(frame.paints === paints, "Unchanged color and texture payloads do not paint again");
surface.setBackgroundImage({ atlas: "TabActive" });
check(art.atlas === "TabActive" && art.shown && frame.geometry === writes, "Atlas updates preserve the size and anchor");
surface.setBackgroundImage({ path: "missing" });
check(!art.shown && art.resetCoords === 1, "Returning from an atlas resets UV and hides unavailable art");
surface.setBackgroundImage(undefined);
surface.setBackgroundColor(0, 0, 0, 0);
check(!background.shown && !art.shown, "Clearing state restores absent background paint");

frame.locked = false;
const thin: CssBorder = {
    top: { width: 1, color: "#ff0000" }, left: { width: 1, color: "#00ff00" },
};
get(surface.setBorder(thin, 8));
const activeEdges = frame.textures.filter(texture => texture.layer === "BORDER" && texture.shown);
check(activeEdges.length > 2 && activeEdges.every(edge => edge.mask === mask) && mask.path === 108
    && mask.margin === 8 && mask.stretched === 1 && frame.masks.length === 1 && background.mask === mask && art.mask === mask,
    "One registered nine-slice mask is shared by border, corner patches, and both backgrounds");
check(activeEdges.some(edge => {
    const point = edge.points[0];
    return edge.points.length === 1 && point.point === "TOPLEFT" && point.x <= 2.5 && -point.y <= 2.5
        && point.x + (edge.width ?? 0) > 2.5 && -point.y + (edge.height ?? 0) > 2.5;
}), "A one-pixel border still covers the rounded arc between the straight edges");

surface.setBackgroundImage({ atlas: "TabActive" });
const invalidRadius = surface.setBorder(square, 6);
check(!invalidRadius.ok && invalidRadius.reason === "Unsupported CSS border radius 6" && mask.path === 108
    && mask.margin === 8 && art.shown && art.mask === mask && activeEdges.every(edge => edge.shown),
    "An unregistered radius retains the last mask, paint and geometry");
check(!surface.setBorder(square, 2).ok && mask.path === 108 && mask.margin === 8,
    "A native asset failure restores the active mask instead of using different geometry");
check(!surface.setBorder({ left: { width: -1, color: "#ff0000" } }).ok && mask.path === 108,
    "An invalid width leaves the last usable border installed");

get(surface.setBorder(undefined, 4));
check(frame.masks.length === 1 && mask.path === 104 && mask.margin === 4 && art.mask === mask && activeEdges.every(edge => !edge.shown),
    "Background-only radius reuses the mask and hides retired edge regions");
get(surface.setBorder(square));
check(background.mask === undefined && art.mask === undefined && [top, bottom, left, right].every(edge => edge.mask === mask),
    "Returning to a square border removes the rounded mask from both backgrounds");
get(surface.setBorder());
check(art.mask === undefined && background.mask === undefined && art.shown, "Radius zero without borders detaches the mask only");
get(surface.setBorder(thin, 8));
check(frame.masks.length === 1 && mask.path === 108 && activeEdges.every(edge => edge.shown),
    "Reapplying an earlier rounded border reuses the allocated regions and mask");

frame.locked = true;
writes = frame.geometry;
get(scope.dispose());
check(frame.textures.every(texture => !texture.shown && texture.mask === undefined) && !mask.shown && frame.geometry === writes,
    "Disposal hides and detaches scoped textures without geometry writes");
paints = frame.paints;
surface.setBackgroundColor(1, 1, 1, 1);
surface.setBackgroundImage({ atlas: "stale" });
check(!surface.setBorder(thin, 8).ok && frame.paints === paints && !createCssSurface(scope, frame.native()).ok,
    "Disposed owners cannot be repainted or allocate another surface");

const squareFrame = new NativeFrame();
const squareOnly = get(createCssSurface(runtime.scope(), squareFrame.native()));
get(squareOnly.setBorder(square));
check(squareFrame.textures.length === 4 && !squareOnly.setBorder(square, 4).ok
    && squareFrame.textures.every(texture => texture.shown), "Square borders work without an injected round art registry");

const squareFillFrame = new NativeFrame();
const squareFill = get(createCssSurface(runtime.scope(), squareFillFrame.native(), { color: true, rounded: registry }));
const hairline = { width: 1, color: "#ff0000" };
const closedBorder = { top: hairline, right: hairline, bottom: hairline, left: hairline };
get(squareFill.setBorder(closedBorder));
squareFill.setBackgroundColor(1, 1, 1, 1);
check(squareFillFrame.masks.length === 0 && squareFillFrame.textures.every(layer => layer.mask === undefined && layer.shown),
    "Square one-pixel panels draw both fill and outline without creating a mask");
get(squareFill.setBorder(closedBorder, 8));
get(squareFill.setBorder(closedBorder));
check(squareFillFrame.textures.every(layer => layer.mask === undefined),
    "Returning to a square one-pixel panel detaches the entire rounded mask");

function checkUniformRoundedBorder() {
    const edge = { width: 1, color: "#4477aa" };
    const border: CssBorder = { top: edge, right: edge, bottom: edge, left: edge };
    let physical = 1;
    const original = new NativeFrame();
    const combined = new NativeFrame();
    const split = get(createCssSurface(runtime.scope(), original.native(), { rounded: registry, pixelSize: () => physical }));
    const grouped = get(createCssSurface(runtime.scope(), combined.native(), {
        rounded: registry, pixelSize: () => physical, fixedBorder: border, borderState: true,
        borderPaint: { literal: edge.color, width: 1, rgba: [68 / 255, 119 / 255, 170 / 255, 1] },
    }));

    function coversTopLeft(pieces: NativeTexture[], x: number, y: number) {
        return pieces.some(piece => {
            const point = piece.points[0];
            return piece.points.length === 1 && point.point === "TOPLEFT"
                && x >= point.x && y >= -point.y && x < point.x + (piece.width ?? 0) && y < -point.y + (piece.height ?? 0);
        });
    }

    for (const pixel of [1, 0.8]) {
        physical = pixel;
        get(split.setBorder(border, 4));
        get(grouped.setBorder(undefined, 4));
        const before = original.textures.filter(texture => texture.shown);
        const after = combined.textures.filter(texture => texture.shown);
        check(after.length < before.length && after.every(texture => texture.mask === combined.masks[0]),
            "One color uses fewer corner textures while retaining the rounded mask");
        check(after[0].height === pixel && after[1].height === pixel && after[2].width === pixel && after[3].width === pixel,
            "The merged border preserves one physical pixel on all four straight sides");
        for (let x = 0.125; x < 4; x += 0.25) {
            for (let y = 0.125; y < 4; y += 0.25) {
                if (coversTopLeft(before, x, y) !== coversTopLeft(after, x, y)) error("Merged corner changed its covered area");
            }
        }
    }

    const borderPaint = grouped.borderPaint;
    check(borderPaint?.sides?.join(",") === "top", "A uniform border has one state paint channel");
    const geometry = combined.geometry;
    combined.locked = true;
    borderPaint?.write("top", 1, 0.25, 0, 0.5);
    check(combined.geometry === geometry
        && combined.textures.filter(texture => texture.shown).every(texture => texture.tint?.join(",") === "1,0.25,0,0.5"),
        "One state write repaints every corner and side during combat without touching geometry");
}
checkUniformRoundedBorder();

const overriddenFrame = new NativeFrame();
const blue = { width: 1, color: "#0000ff" };
const overridden = get(createCssSurface(runtime.scope(), overriddenFrame.native(), {
    rounded: registry, fixedBorder: { top: blue, right: blue, bottom: blue, left: blue },
    borderPaint: { literal: "#ff0000", width: 1, rgba: [1, 0, 0, 1] },
}));
get(overridden.setBorder(undefined, 4));
check(overriddenFrame.textures.length > 4
    && overriddenFrame.textures.every(piece => piece.tint?.join(",") === "0,0,1,1"),
    "A later border color overrides stale compiled paint on every rounded strip");

function checkBakedCorners() {
    const frame = new NativeFrame();
    const edge = { width: 1, color: "#4477aa" };
    const border: CssBorder = { top: edge, right: edge, bottom: edge, left: edge };
    const owner = runtime.scope();
    let pixel = 0.8;
    const rounded = {
        applyMask: registry.applyMask,
        resolveBorderCorner: (radius: number) => ({
            asset: radius <= 16 ? "Fixture/Corner" + String(radius) + ".tga" : "missing",
            extent: radius / 32,
        }),
    };
    const surface = get(createCssSurface(owner, frame.native(), {
        rounded, fixedBorder: border, pixelSize: () => pixel, borderState: true,
        borderPaint: { literal: edge.color, width: 1, rgba: [68 / 255, 119 / 255, 170 / 255, 1] },
    }));

    for (const scale of [0.8, 0.65]) {
        pixel = scale;
        get(surface.setBorder(border, 4));
        const active = frame.textures.filter(piece => piece.shown);
        const radius = Math.round(4 / pixel);
        const extent = radius / 32;
        const cutouts = active.slice(4);
        const asset = "Fixture/Corner" + String(radius) + ".tga";
        check(frame.textures.length === 8 && cutouts.length === 4 && cutouts.every(part =>
            part.path === asset && part.width === 4 && part.height === 4 && part.mask === frame.masks[0]),
        "One shared sprite draws four corners at the new scale on the same regions");
        check(active[0].height === pixel && active[1].height === pixel && active[2].width === pixel && active[3].width === pixel,
            "The four straight bands each occupy one physical pixel");
        check(cutouts[0].coords?.join(",") === [0, extent, 0, extent].join(",")
            && cutouts[3].coords?.join(",") === [extent, 0, extent, 0].join(","),
        "Opposite corners mirror the same cutout");
    }
    const geometry = frame.geometry;
    frame.locked = true;
    surface.borderPaint?.write("top", 1, 0, 0, 1);
    check(frame.geometry === geometry && frame.textures.every(piece => piece.tint?.join(",") === "1,0,0,1"),
        "Hover repaints all eight parts during combat without touching anchors or sizes");
    frame.locked = false;
    pixel = 0.125;
    get(surface.setBorder(border, 4));
    check(frame.textures.filter(piece => piece.shown).length > 8 && frame.textures.every(piece => piece.path === undefined),
        "Missing cutout art restores the solid strip renderer on reusable regions");
    pixel = 0.8;
    get(surface.setBorder(border, 4));
    check(frame.textures.filter(piece => piece.shown).length === 8, "Returning to a supported scale retires spare strips");
    get(owner.dispose());
    check(frame.textures.every(piece => !piece.shown && piece.mask === undefined), "Disposal hides both modes and releases their masks");
}
checkBakedCorners();

function checkSlicedOutline() {
    const host = api as unknown as { GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]> };
    const screenSize = host.GetPhysicalScreenSize;
    let screen = 960;
    host.GetPhysicalScreenSize = () => $multi(1920, screen);
    const frame = new NativeFrame();
    const owner = runtime.scope();
    const edge = { width: 1, color: "#4477aa" };
    const border: CssBorder = { top: edge, right: edge, bottom: edge, left: edge };
    const rounded = createRoundedTextures({
        radii: [4], fallback: () => "fallback", stretched: 1,
        resolveArt: () => "Fill4",
        resolveBorderOutline: radius => radius === 5 || radius === 8 ? "Outline" + String(radius) : undefined,
    });
    let pixel = 0.8;
    let surface = get(createCssSurface(owner, frame.native(), {
        rounded, fixedBorder: border, fixedBorderRadius: 4, pixelSize: () => pixel, borderState: true,
    }));
    get(surface.setBorder(border, 4));
    check(surface.responsiveBorder !== undefined && frame.textures.length === 0, "A pending native outline waits for a usable size");
    frame.width = 100;
    frame.height = 60;
    check(surface.responsiveBorder?.resize(100, 60), "The first usable size activates the native outline");
    get(surface.setBorder(border, 4));
    const outline = frame.textures[0];
    check(frame.textures.length === 1 && frame.masks.length === 0 && outline.path === "Outline5"
        && outline.scale === 0.8 && outline.margin === 5 && outline.independent && outline.snapped
        && outline.bias === 0 && outline.all === frame && outline.shown,
    "The one-texel outline covers all four snapped edges at a display-pixel scale");
    let geometry = frame.geometry;
    const paints = frame.paints;
    frame.width = 111;
    frame.height = 71;
    check(surface.responsiveBorder?.resize(111, 71) === false, "A still-fitting border skips the layout refresh");
    get(surface.setBorder(border, 4));
    check(frame.geometry === geometry && frame.paints === paints, "Native anchors follow a resize without extra border writes");
    surface.borderPaint?.write("top", 1, 0, 0, 1);
    check(frame.geometry === geometry && outline.tint?.join(",") === "1,0,0,1", "Tint only touches the outline color");
    screen = 1536;
    pixel = 0.5;
    get(surface.setBorder(border, 4));
    check(frame.textures.length === 1 && outline.path === "Outline8" && outline.scale === 0.5 && outline.margin === 8,
        "Display changes reuse the same region and load the exact physical-radius asset");
    frame.width = 5;
    check(surface.responsiveBorder?.resize(5, 71), "Crossing the cap size requests a layout refresh");
    get(surface.setBorder(border, 4));
    check(!outline.shown && frame.textures.filter(layer => layer.shown).length > 1, "Short edges keep native strips");
    frame.width = 111;
    check(surface.responsiveBorder?.resize(111, 71), "Growing past the caps requests a layout refresh");
    get(surface.setBorder(border, 4));
    check(frame.textures.filter(layer => layer.shown).length === 1 && outline.shown, "Resizing back reuses the sliced outline");
    pixel = 0.25;
    get(surface.setBorder(border, 4));
    check(!outline.shown && frame.textures.filter(layer => layer.shown).length > 1, "Missing art keeps native strips");
    get(owner.dispose());
    check(frame.textures.every(layer => !layer.shown), "Disposal hides the sliced outline and fallback strips");

    const secure = new NativeFrame();
    secure.protectedFrame = true;
    surface = get(createCssSurface(runtime.scope(), secure.native(), {
        rounded, fixedBorder: border, fixedBorderRadius: 4, pixelSize: () => 0.8,
    }));
    get(surface.setBorder(border, 4));
    check(surface.responsiveBorder === undefined && secure.textures.every(layer => !layer.independent),
        "Protected owners keep their former geometry path");
    host.GetPhysicalScreenSize = screenSize;
}
checkSlicedOutline();

function checkLiveOutline() {
    const host = api as unknown as { GetPhysicalScreenSize(this: void): LuaMultiReturn<[number, number]> };
    const screenSize = host.GetPhysicalScreenSize;
    host.GetPhysicalScreenSize = () => $multi(1920, 768);
    const frame = new NativeFrame();
    frame.width = 46;
    frame.height = 22;
    let color = "#4477aa";
    const edge = { width: 1, color: "var(--ink)" };
    const border: CssBorder = { top: edge, right: edge, bottom: edge, left: edge };
    const rounded = createRoundedTextures({
        radii: [11], fallback: () => "fallback", stretched: 1,
        resolveArt: () => "Fill11",
        resolveBorderOutline: radius => "Outline" + String(radius),
        resolveBorderFill: radius => "Fill" + String(radius),
    });
    const owner = runtime.scope();
    const surface = get(createCssSurface(owner, frame.native(), {
        rounded, liveOutline: true, color: true, borderState: true, pixelSize: () => 1,
        environment: () => ok(color),
    }));
    get(surface.setBorder(border, 11));
    surface.setBackgroundColor(0.3, 0.2, 0.1, 1);
    const fill = frame.textures[0];
    const outline = frame.textures[1];
    check(frame.textures.length === 2 && fill.path === "Fill10" && outline.path === "Outline10"
        && fill.snapped && outline.snapped && fill.independent && outline.independent
        && fill.scale === 1 && outline.scale === 1 && frame.masks.length === 0,
        "A live capsule shares the cap radius and physical grid between fill and outline");
    const geometry = frame.geometry;
    color = "#cc3322";
    get(surface.setBorder(border, 11));
    check(frame.geometry === geometry && outline.tint?.[0] === 0.8, "Live token colors repaint the same native outline");
    get(surface.setBorder({ ...border, left: { width: 1, color: "#334455" } }, 11));
    check(!outline.shown && !fill.independent && fill.mask !== undefined, "Mixed colors restore masked strips and the ordinary fill");
    get(owner.dispose());
    host.GetPhysicalScreenSize = screenSize;
}
checkLiveOutline();

function checkRoundedGradient() {
    const screenSize = api.GetPhysicalScreenSize;
    const createColor = api.CreateColor;
    let pixel = 1;
    let missingFill: number | undefined;
    api.GetPhysicalScreenSize = () => $multi(1920, 768 / pixel);
    api.CreateColor = (r, g, b, a) => [r, g, b, a];
    const edge = { width: 1, color: "#4477aa" };
    const border: CssBorder = { top: edge, right: edge, bottom: edge, left: edge };
    const rounded = createRoundedTextures({
        radii: [4], fallback: () => "fallback", stretched: 1,
        resolveArt: () => "Round4",
        resolveBorderOutline: radius => "Outline" + String(radius),
        resolveBorderFill: radius => radius === missingFill ? "missing" : "Fill" + String(radius),
    });
    const frame = new NativeFrame();
    const owner = runtime.scope();
    const options = { rounded, color: true, image: true, borderState: true,
        fixedBorder: border, fixedBorderRadius: 4, pixelSize: () => pixel };
    const surface = get(createCssSurface(owner, frame.native(), options));
    get(surface.setBorder(border, 4));
    get(surface.setBackgroundImage({ gradient: { axis: "VERTICAL", min: "#00000000", max: "#ffffff" } }));
    const [fill, gradient] = frame.textures;
    check(gradient.mask !== undefined, "The background remains clipped while layout is pending");
    check(surface.responsiveBorder?.resize(100, 30), "The fitted gradient surface schedules a resize");
    get(surface.setBorder(border, 4));
    const outline = frame.textures[2];
    const mask = gradient.mask;
    check(gradient.gradient?.axis === "VERTICAL" && gradient.shown && fill.path === "Fill4"
        && fill.mask === undefined && outline.path === "Outline4" && mask?.path === fill.path
        && mask?.all === frame && mask?.independent && mask?.snapped && mask?.bias === 0
        && mask?.margin === outline.margin && mask?.scale === outline.scale,
    "The gradient shares the fill and outline pixel geometry");
    const geometry = frame.geometry;
    surface.borderPaint?.write("top", 1, 0, 0, 1);
    check(outline.tint?.[0] === 1 && frame.geometry === geometry && gradient.mask === mask,
        "A focus or hover tint never rebuilds the gradient mask");
    pixel = 0.5;
    get(surface.setBorder(border, 4));
    check(gradient.mask === mask && mask?.path === "Fill8" && mask?.margin === 8 && mask?.scale === 0.5
        && outline.path === "Outline8" && outline.scale === 0.5,
    "A display change reuses the mask and picks the same physical caps as the outline");
    check(surface.responsiveBorder?.resize(2, 30), "A narrow surface schedules legacy clipping");
    get(surface.setBorder(border, 4));
    check(!outline.shown && gradient.mask !== mask && gradient.mask?.path === "Round4"
        && gradient.mask === fill.mask, "A short border removes the sliced mask before attaching the fallback");
    check(surface.responsiveBorder?.resize(60, 30), "A fitting surface can recover its sliced mask");
    get(surface.setBorder(border, 4));
    check(outline.shown && gradient.mask === mask && fill.mask === undefined,
        "Resizing back restores the same mask and clears legacy clipping");
    pixel = 1;
    missingFill = 4;
    get(surface.setBorder(border, 4));
    check(!outline.shown && gradient.mask !== mask && mask?.path === undefined,
        "A failed upload falls back without keeping the invalid mask attached");
    pixel = 0.5;
    get(surface.setBorder(border, 4));
    check(outline.shown && gradient.mask === mask && mask?.path === "Fill8",
        "Returning to a previously valid radius reloads the mask asset");
    get(surface.setBorder(border, 0));
    check(outline.path === "Outline0" && outline.shown && gradient.mask === undefined && fill.path === undefined
        && !fill.independent && gradient.shown && gradient.gradient?.axis === "VERTICAL",
    "A square surface keeps its outline and paints the original background directly");
    get(surface.setBorder(border, 4));
    check(outline.path === "Outline8" && gradient.mask === mask && fill.path === "Fill8" && fill.independent,
        "Returning to rounded corners restores the matching fill and mask");
    get(owner.dispose());
    check(gradient.mask === undefined && !mask?.shown && frame.masks.every(region => !region.shown),
        "The gradient and the fallback masks are released");

    const authored = new NativeFrame();
    authored.width = 100;
    authored.height = 30;
    const authoredOwner = runtime.scope();
    const authoredSurface = get(createCssSurface(authoredOwner, authored.native(), {
        ...options, maskImage: { path: "Interface/AddOns/KumiTest/Fade.tga" },
    }));
    check(authoredSurface.responsiveBorder === undefined && authored.textures[1].mask?.all === authored.textures[1],
        "An authored image mask keeps the existing rendering path");
    get(authoredOwner.dispose());
    api.CreateColor = createColor;
    api.GetPhysicalScreenSize = screenSize;
}
checkRoundedGradient();

function checkSquareSlice() {
    const screenSize = api.GetPhysicalScreenSize;
    api.GetPhysicalScreenSize = () => $multi(1920, 1536);
    let pixel = 0.5;
    const frame = new NativeFrame();
    const owner = runtime.scope();
    const edge = { width: 1, color: "#123456" };
    const border: CssBorder = { top: edge, right: edge, bottom: edge, left: edge };
    const rounded = createRoundedTextures({
        radii: [], stretched: 1, fallback: () => "fallback", resolveArt: () => undefined,
        resolveBorderOutline: radius => radius === 0 ? "Outline0" : undefined,
    });
    const surface = get(createCssSurface(owner, frame.native(), {
        rounded, color: true, image: true, liveOutline: true, pixelSize: () => pixel,
    }));
    const [fill, backdrop] = frame.textures;
    surface.setBackgroundColor(0.3, 0.2, 0.1, 1);
    get(surface.setBackgroundImage({ path: "FixtureBackdrop" }));
    get(surface.setBorder(border, 0));
    check(frame.textures.length === 2 && frame.masks.length === 0, "An unsized square needs neither edge regions nor a mask");
    check(surface.responsiveBorder?.resize(60, 24), "A measured square can fit the slice");
    get(surface.setBorder(border, 0));
    const outline = frame.textures[2];
    check(outline.path === "Outline0" && outline.margin === 1 && outline.scale === 0.5 && outline.snapped && outline.independent
        && fill.path === undefined && !fill.independent && fill.tint?.join(",") === "0.3,0.2,0.1,1"
        && backdrop.path === "FixtureBackdrop" && backdrop.mask === undefined && frame.masks.length === 0,
    "A square surface needs only outline art, leaving the solid fill and backdrop unmasked");
    const geometry = frame.geometry;
    pixel = 0.8;
    get(surface.setBorder(border, 0));
    check(frame.geometry === geometry && outline.scale === 0.5 && backdrop.mask === undefined,
        "Changing inherited frame scale leaves the square stroke at one display pixel");
    check(surface.responsiveBorder?.resize(2, 24), "A square too small for both margins requests fallback");
    get(surface.setBorder(border, 0));
    check(!outline.shown && backdrop.mask === undefined && fill.path === undefined && frame.masks.length === 0,
        "Narrow square fallback uses bands without a rectangular mask");
    surface.responsiveBorder?.resize(60, 24);
    get(surface.setBorder(border, 0));
    check(outline.shown && backdrop.mask === undefined, "A fitting square reuses its sliced outline");
    get(surface.setBorder(border));
    check(!outline.shown && backdrop.mask === undefined, "Removing an explicit radius restores direct square paint");
    get(owner.dispose());
    api.GetPhysicalScreenSize = screenSize;
}
checkSquareSlice();

function checkImageEffects() {
    const before = api.CreateColor;
    api.CreateColor = (r, g, b, a) => [r, g, b, a];
    const frame = new NativeFrame();
    const owner = runtime.scope();
    let color = "#cc0000";
    const surface = get(createCssSurface(owner, frame.native(), {
        color: true, image: true, maskImage: { path: "Interface/AddOns/KumiTest/Fade.tga" },
        environment: () => ok(color),
    }));
    const [fill, art] = frame.textures;
    const mask = frame.masks[0];
    check(fill.mask === undefined && art.mask === mask && mask.all === art && mask.path === "Interface\\AddOns\\KumiTest\\Fade.tga",
        "An image mask anchors to the backdrop texture and leaves the solid fill alone");
    const image = { gradient: { axis: "HORIZONTAL" as const, min: "var(--ink)", max: "#00000000" } };
    get(surface.setBackgroundImage(image));
    check(art.shown && art.gradient?.axis === "HORIZONTAL" && art.gradient.start[0] === 0.8
        && art.gradient.end[0] === 0.8 && art.gradient.end[3] === 0, "A transparent stop fades the neighboring hue");
    const paints = frame.paints;
    get(surface.setBackgroundImage(image));
    check(frame.paints === paints, "Unchanged gradients do not repaint");
    color = "#0000ff";
    get(surface.setBackgroundImage(image));
    check(art.gradient?.start[2] === 1 && art.gradient.end[2] === 1 && frame.paints > paints, "Live gradient color changes repaint the same texture");
    get(surface.setBackgroundImage({ atlas: "SelectedAtlas" }));
    check(art.atlas === "SelectedAtlas" && art.tint?.join(",") === "1,1,1,1", "Switching from a gradient resets the image tint");
    get(owner.dispose());
    check(!art.shown && art.mask === undefined && !mask.shown, "Disposing an image surface detaches its alpha mask");
    api.CreateColor = before;
}
checkImageEffects();

function checkGeneratedCssRadius() {
    const owner = runtime.scope();
    const directory = "Interface/AddOns/Fixture/KumiGenerated/Rounded/";
    const frame = new NativeFrame();
    const style = {
        borderRadius: 9, backgroundColor: "#142536",
        roundedAssets: { directory, limit: 9, exact: true, outline: false },
    };
    const surface = get(mountCssSurface(owner, frame.native(), style, undefined, undefined));
    const fill = frame.textures[0];
    check(fill.path === directory + "Fill9.tga" && fill.margin === 9, "CSS supplies its own nine-slice fill without a theme");
    surface.setBackgroundColor(0.1, 0.2, 0.5, 0.7);
    surface.setBackgroundColor(0.2, 0.5, 0.9, 0.8);
    check(frame.textures.length === 1 && fill.tint?.[3] === 0.8 && fill.margin === 9,
        "A state tint reuses the same generated surface");

    const custom = new NativeFrame();
    get(mountCssSurface(owner, custom.native(), { ...style, borderRadius: 4 }, undefined, registry));
    check(custom.textures[0].path === 104, "The theme overrides generated CSS art");

    const combined = resolveStyleClasses([
        { className: "base", border: closedBorder, backgroundColor: "#1e2b3b", borderRadius: 9,
            roundedAssets: { directory, limit: 18, exact: false, outline: true } },
        { className: "action", height: 49, borderRadius: 15,
            roundedAssets: { directory, limit: 15, exact: true, outline: true } },
    ]);
    const button = new NativeFrame();
    get(mountCssSurface(owner, button.native(), combined.style, undefined, undefined));
    check(button.textures.length === 2 && button.textures[1].path === directory + "Stroke15.tga"
        && button.textures[1].margin === 15 && button.textures[0].margin === 15,
        "An override class keeps both edges on a single stroke, without rectangular segments");
    const control = new NativeFrame();
    const settings = { directory, limit: 38, exact: false, outline: true };
    const pill = get(mountCssSurface(owner, control.native(), {
        ...style, borderRadius: 19, roundedAssets: settings, border: closedBorder,
    }, undefined, undefined));
    const background = control.textures[0];
    const stroke = control.textures[1];
    check(background.path === directory + "Fill19.tga" && stroke.path === directory + "Stroke19.tga"
        && background.margin === 19 && stroke.margin === 19, "Plain control uses the same logical cap for the fill and edge");
    get(pill.setBorder(closedBorder, 0));
    check(stroke.path === directory + "Stroke0.tga" && stroke.margin === 2, "Zero radius retains its one-pixel edge");
    get(pill.setBorder(closedBorder, 19));
    check(stroke.path === directory + "Stroke19.tga" && background.margin === 19, "Restoring the radius reuses the control");

    const generated = cssRoundedTextures({ directory, limit: 18, exact: false, outline: true });
    check(generated.borderOutline?.resolve(12) === directory + "Stroke12.tga"
        && generated.borderOutline.resolveFill?.(12) === directory + "Fill12.tga", "Matching physical fill and outline");
    check(generated.borderOutline?.resolve(19) === undefined && generated.borderOutline?.resolveFill?.(0) === undefined,
        "Unpacked radii use the normal fallback without requesting nonexistent textures");
    check(generated === cssRoundedTextures({ directory, limit: 18, exact: false, outline: true }),
        "Identical plans share one resolver");
    get(owner.dispose());
}
checkGeneratedCssRadius();

print("CSS surfaces: " + String(checks) + " checks passed");
