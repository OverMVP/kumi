import { ownedMap } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { RGB, RGBA } from "../utils";
import { asTexture, canAccessRegion, canWriteRegion, isCombatLocked, readFrameHeight, readFrameWidth } from "./frame-access";
import type { Button, FontString, Frame, FrameMap, Region, Texture } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { physicalPixel } from "./pixel";
import { reusePixelPanel, type PixelPanelCorner } from "./pixel-panel";
import { protect } from "./protect";
import { finishProtectedRestore } from "./protected-layout";

type NativeHtml = FrameMap["SimpleHTML"];
type NativeSkinTargets = {
    readonly Frame: Frame;
    readonly Button: Button;
    readonly Texture: Texture;
    readonly FontString: FontString;
    readonly SimpleHTML: NativeHtml;
};

/** Look up a documented global or parent-key path and verify the region's native type. */
export function readNativeSkinRegion<K extends keyof NativeSkinTargets>(this: void, kind: K, path: string, root?: Frame): NativeSkinTargets[K] | undefined {
    const result = lookupRegion(kind, path, root);
    return result.ok && result.value !== unavailableRegion ? result.value as NativeSkinTargets[K] | undefined : undefined;
}

/** Separate a missing optional region from an unreadable region before coordinated paint. */
export function inspectNativeSkinRegion<K extends keyof NativeSkinTargets>(this: void, kind: K, path: string,
    root?: Frame): Result<NativeSkinTargets[K] | undefined> {
    const result = lookupRegion(kind, path, root);
    if (!result.ok) return result;
    return result.value === unavailableRegion ? unavailableRegion : ok(result.value as NativeSkinTargets[K] | undefined);
}

const unavailableRegion = fail("Native skin region is inaccessible or unreadable");

function lookupRegion<K extends keyof NativeSkinTargets>(kind: K, path: string, root?: Frame) {
    return protect(() => {
        if (root !== undefined && !canAccessRegion(root)) return unavailableRegion;
        let value: unknown = root ?? api;
        for (const key of path.split(".")) {
            const index = Number(key);
            const raw = rawField(value, Number.isInteger(index) && String(index) === key ? index : key);
            if (isSecret(raw)) return unavailableRegion;
            value = raw;
            if (typeof value !== "object" || value === null) return;
            const candidate = value as Partial<Region>;
            const access = candidate.IsForbidden;
            if (isSecret(access) || typeof access === "function" && !canAccessRegion(value as Region)) {
                return unavailableRegion;
            }
        }
        if (typeof value !== "object") return;
        const region = value as Region;
        if (!canAccessRegion(region)) return;
        const matches = reveal(region.IsObjectType(kind));
        if (matches === undefined) return unavailableRegion;
        if (matches === true) return region as NativeSkinTargets[K];
    });
}

export interface NativeSkinSurface {
    readonly fill: RGB;
    readonly border: RGB;
    readonly opacity?: number;
    readonly borderOpacity?: number;
    readonly radius?: number;
}

export interface NativeSkinText {
    readonly font?: string;
    readonly scale?: number;
    readonly color?: Readonly<RGBA>;
}

export interface NativeWindowSkin {
    panel(this: void, host: Frame, style: NativeSkinSurface): Result<boolean>;
    button(this: void, control: Button, surface: NativeSkinSurface, label: NativeSkinText): Result<boolean>;
    fade(this: void, art: Frame | Texture): Result<boolean>;
    tint(this: void, art: Texture, color: RGB): Result<boolean>;
    text(this: void, label: FontString, style: NativeSkinText): Result<boolean>;
    htmlText(this: void, html: NativeHtml, color: Readonly<RGBA>): Result<boolean>;
    restore(this: void): Result<boolean>;
}

interface Panel {
    readonly draw: ReturnType<typeof reusePixelPanel>;
    width: number;
    height: number;
    pixel: number;
    style?: NativeSkinSurface;
}

interface Font {
    readonly file: string;
    readonly height: number;
    readonly flags: string;
}

interface PaintChange<T> {
    readonly original: T;
    readonly applied: T;
}

const htmlTags = ["P", "H1", "H2", "H3"] as const;
type HtmlTag = (typeof htmlTags)[number];
type HtmlPaint = Partial<Record<HtmlTag, PaintChange<Readonly<RGBA>>>>;

const panelOwners = weakKeys({});
const artOwners = weakKeys({});
const textOwners = weakKeys({});
const tintOwners = weakKeys({});
const htmlOwners = weakKeys({});

function available(registry: object, target: Region, owner: object) {
    const current = rawField(registry, target);
    return current === undefined || current === owner;
}

function release(registry: object, target: Region, owner: object) {
    if (rawField(registry, target) === owner) setRawField(registry, target, undefined);
}

function canChange(region: Region) {
    if (!canAccessRegion(region)) return false;
    const frame = reveal(region.IsObjectType("Frame")) === true ? region as Frame : reveal(region.GetParent()) as Frame | undefined;
    return canWriteRegion(frame);
}

function readFont(label: FontString): Font | undefined {
    const [rawFile, rawHeight, rawFlags] = label.GetFont();
    const file = reveal(rawFile);
    const height = reveal(rawHeight);
    if (isSecret(rawFlags)) return;
    const flags = rawFlags ?? "";
    if (typeof file === "string" && typeof height === "number" && Number.isFinite(height) && height > 0 && typeof flags === "string") {
        return { file, height, flags };
    }
}

function sameFont(current: Font | undefined, previous: Font): boolean {
    return current !== undefined && current.file === previous.file && current.height === previous.height && current.flags === previous.flags;
}

function readColor(r: unknown, g: unknown, b: unknown, a: unknown): RGBA | undefined {
    const red = reveal(r);
    const green = reveal(g);
    const blue = reveal(b);
    const alpha = reveal(a);
    if (typeof red === "number" && typeof green === "number" && typeof blue === "number" && typeof alpha === "number") {
        return [red, green, blue, alpha];
    }
}

function readInk(label: FontString): RGBA | undefined {
    const [r, g, b, a] = label.GetTextColor();
    return readColor(r, g, b, a);
}

function readHtmlInk(html: NativeHtml, tag: HtmlTag): RGBA | undefined {
    const [r, g, b, a] = html.GetTextColor(tag);
    return readColor(r, g, b, a);
}

function readVertex(art: Texture): RGBA | undefined {
    const [r, g, b, a] = art.GetVertexColor();
    return readColor(r, g, b, a);
}

function sameInk(current: Readonly<RGBA> | undefined, previous: Readonly<RGBA>): boolean {
    return current !== undefined && current[0] === previous[0] && current[1] === previous[1] && current[2] === previous[2] && current[3] === previous[3];
}

function sameTint(current: RGB | RGBA, previous: RGB | RGBA): boolean {
    return current[0] === previous[0] && current[1] === previous[1] && current[2] === previous[2];
}

/** Own explicit paint changes on native windows without changing their anchors, scripts or input. */
export function createNativeWindowSkin(this: void, scope: RuntimeScope,
    corners?: (this: void, radius: number) => PixelPanelCorner | undefined,
    options?: { readonly restoreDocumentTogether?: true }): Result<NativeWindowSkin> {
    if (!scope.isActive()) return fail("Native window skin requires an active scope");
    const owner = {};
    const panels = ownedMap<Frame, Panel>();
    const alphas = ownedMap<Frame | Texture, number>();
    const fonts = ownedMap<FontString, PaintChange<Font>>();
    const inks = ownedMap<FontString, PaintChange<Readonly<RGBA>>>();
    const tints = ownedMap<Texture, PaintChange<RGBA>>();
    const htmlInks = ownedMap<NativeHtml, HtmlPaint>();
    let active = true;

    function panel(this: void, host: Frame, style: NativeSkinSurface): Result<boolean> {
        return protect(() => {
            if (!active || !canWriteRegion(host) || !available(panelOwners, host, owner)) return false;
            const width = readFrameWidth(host);
            const height = readFrameHeight(host);
            if (width === undefined || height === undefined || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return false;
            const pixel = physicalPixel(host);
            let entry = panels.get(host);
            if (entry === undefined) {
                entry = { draw: reusePixelPanel(host, corners), width: 0, height: 0, pixel: 0 };
                panels.set(host, entry);
            }
            if (entry.style === style && entry.width === width && entry.height === height && entry.pixel === pixel) return true;
            setRawField(panelOwners, host, owner);
            entry.style = style;
            entry.width = 0;
            entry.draw.apply({ width, height, pixel, fill: style.fill, border: style.border, radius: style.radius,
                opacity: style.opacity, borderOpacity: style.borderOpacity });
            entry.width = width;
            entry.height = height;
            entry.pixel = pixel;
            return true;
        });
    }

    function fade(this: void, art: Frame | Texture): Result<boolean> {
        return protect(() => {
            if (!active || !canChange(art) || !available(artOwners, art, owner)) return false;
            const alpha = reveal(art.GetAlpha());
            if (typeof alpha !== "number" || !Number.isFinite(alpha)) return false;
            if (alpha !== 0) {
                setRawField(artOwners, art, owner);
                alphas.set(art, alpha);
                art.SetAlpha(0);
            }
            return true;
        });
    }

    function tint(this: void, art: Texture, color: RGB): Result<boolean> {
        return protect(() => {
            if (!active || !canChange(art) || !available(tintOwners, art, owner)) return false;
            const current = readVertex(art);
            if (current === undefined) return false;
            if (sameTint(current, color)) return true;
            const previous = tints.get(art);
            const original = previous !== undefined && sameTint(current, previous.applied) ? previous.original : current;
            const next: RGBA = [color[0], color[1], color[2], current[3]];
            setRawField(tintOwners, art, owner);
            tints.set(art, { original, applied: next });
            art.SetVertexColor(next[0], next[1], next[2], next[3]);
            tints.set(art, { original, applied: readVertex(art) ?? next });
            return true;
        });
    }

    function text(this: void, label: FontString, style: NativeSkinText): Result<boolean> {
        return protect(() => {
            if (!active || !canChange(label) || !available(textOwners, label, owner)) return false;
            const scale = style.scale ?? 1;
            if (!Number.isFinite(scale) || scale <= 0) return false;
            let ready = true;
            if (style.font !== undefined || style.scale !== undefined) {
                const current = readFont(label);
                if (current === undefined) ready = false;
                else {
                    const prior = fonts.get(label);
                    const original = prior !== undefined && sameFont(current, prior.applied) ? prior.original : current;
                    const height = scale === 1 ? original.height : Math.max(1, Math.round(original.height * scale));
                    const wanted = { file: style.font ?? original.file, height, flags: original.flags };
                    if (!sameFont(current, wanted)) {
                        if (reveal(label.SetFont(wanted.file, wanted.height, wanted.flags)) === true) {
                            setRawField(textOwners, label, owner);
                            fonts.set(label, { original, applied: readFont(label) ?? wanted });
                        } else ready = false;
                    }
                }
            }
            const color = style.color;
            if (color !== undefined) {
                const current = readInk(label);
                if (current === undefined) ready = false;
                else if (!sameInk(current, color)) {
                    const prior = inks.get(label);
                    const original = prior !== undefined && sameInk(current, prior.applied) ? prior.original : current;
                    setRawField(textOwners, label, owner);
                    inks.set(label, { original, applied: color });
                    label.SetTextColor(color[0], color[1], color[2], color[3]);
                    inks.set(label, { original, applied: readInk(label) ?? color });
                }
            }
            return ready;
        });
    }

    function button(this: void, control: Button, surface: NativeSkinSurface, label: NativeSkinText): Result<boolean> {
        const parts = protect(() => {
            if (!active || !canWriteRegion(control)) return;
            const title = reveal(control.GetFontString()) as FontString | undefined;
            if (!canAccessRegion(title)) return;
            const caption = reveal(title.GetText());
            if (typeof caption !== "string" || caption.length === 0) return;
            return { art: asTexture(reveal(control.GetNormalTexture())), title };
        });
        if (!parts.ok) return parts;
        if (parts.value === undefined) return ok(false);
        const face = panel(control, surface);
        if (!face.ok || !face.value) return face;
        const { art, title } = parts.value;
        if (art !== undefined) {
            const faded = fade(art);
            if (!faded.ok || !faded.value) return faded;
        }
        return text(title, label);
    }

    /** Keep the native document, font, wrapping and links while recoloring its text roles. */
    function htmlText(this: void, html: NativeHtml, color: Readonly<RGBA>): Result<boolean> {
        return protect(() => {
            if (!active || !canWriteRegion(html) || !available(htmlOwners, html, owner)) return false;
            const current: Partial<Record<HtmlTag, RGBA>> = {};
            for (const tag of htmlTags) {
                const ink = readHtmlInk(html, tag);
                if (ink === undefined) return false;
                current[tag] = ink;
            }
            const changes = htmlInks.get(html) ?? {};
            for (const tag of htmlTags) {
                const ink = current[tag];
                if (ink === undefined || sameInk(ink, color)) continue;
                const prior = changes[tag];
                const original = prior !== undefined && sameInk(ink, prior.applied) ? prior.original : ink;
                setRawField(htmlOwners, html, owner);
                htmlInks.set(html, changes);
                changes[tag] = { original, applied: color };
                html.SetTextColor(tag, color[0], color[1], color[2], color[3]);
                changes[tag] = { original, applied: readHtmlInk(html, tag) ?? color };
            }
            return true;
        });
    }

    function canRestoreDocument() {
        for (const [region] of alphas) {
            if (rawField(artOwners, region) !== owner) continue;
            if (!canChange(region) || typeof reveal(region.GetAlpha()) !== "number") return false;
        }
        for (const [label] of inks) {
            if (!canChange(label) || readInk(label) === undefined) return false;
        }
        for (const [html, changes] of htmlInks) {
            if (!canWriteRegion(html)) return false;
            for (const tag of htmlTags) {
                if (changes[tag] !== undefined && readHtmlInk(html, tag) === undefined) return false;
            }
        }
        return true;
    }

    function restore(this: void): Result<boolean> {
        return protect(() => {
            if (options?.restoreDocumentTogether === true && !canRestoreDocument()) return false;
            let deferred = false;
            for (const [host, entry] of panels) {
                if (entry.style === undefined) continue;
                if (!canWriteRegion(host)) { deferred = true; continue; }
                entry.draw.hide();
                entry.style = undefined;
                release(panelOwners, host, owner);
            }
            for (const [region, original] of alphas) {
                if (rawField(artOwners, region) !== owner) continue;
                if (!canChange(region)) { deferred = true; continue; }
                const current = reveal(region.GetAlpha());
                if (typeof current !== "number" || !Number.isFinite(current)) { deferred = true; continue; }
                if (current === 0) region.SetAlpha(original);
                release(artOwners, region, owner);
            }
            for (const [label, { original, applied }] of fonts) {
                if (!canChange(label)) { deferred = true; continue; }
                const current = readFont(label);
                if (current === undefined) { deferred = true; continue; }
                if (sameFont(current, applied) && reveal(label.SetFont(original.file, original.height, original.flags)) !== true) deferred = true;
            }
            for (const [label, { original, applied }] of inks) {
                if (!canChange(label)) { deferred = true; continue; }
                const current = readInk(label);
                if (current === undefined) { deferred = true; continue; }
                if (sameInk(current, applied)) label.SetTextColor(original[0], original[1], original[2], original[3]);
            }
            for (const [html, changes] of htmlInks) {
                if (!canWriteRegion(html)) { deferred = true; continue; }
                for (const tag of htmlTags) {
                    const change = changes[tag];
                    if (change === undefined) continue;
                    const current = readHtmlInk(html, tag);
                    if (current === undefined) { deferred = true; continue; }
                    if (sameInk(current, change.applied)) {
                        const original = change.original;
                        html.SetTextColor(tag, original[0], original[1], original[2], original[3]);
                    }
                }
            }
            for (const [art, { original, applied }] of tints) {
                if (!canChange(art)) { deferred = true; continue; }
                const current = readVertex(art);
                if (current === undefined) { deferred = true; continue; }
                if (sameTint(current, applied)) art.SetVertexColor(original[0], original[1], original[2], current[3]);
            }
            if (deferred) return false;
            for (const [host] of panels) release(panelOwners, host, owner);
            for (const [region] of alphas) release(artOwners, region, owner);
            for (const [label] of fonts) release(textOwners, label, owner);
            for (const [label] of inks) release(textOwners, label, owner);
            for (const [art] of tints) release(tintOwners, art, owner);
            for (const [html] of htmlInks) release(htmlOwners, html, owner);
            alphas.clear();
            fonts.clear();
            inks.clear();
            tints.clear();
            htmlInks.clear();
            return true;
        });
    }

    const cleanup = scope.onDispose(() => {
        active = false;
        return finishProtectedRestore(restore);
    });
    return cleanup.ok ? ok({ panel, button, fade, tint, text, htmlText, restore }) : cleanup;
}
