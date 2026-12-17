import { ownedMap, type OwnedMap } from "../src/owned-collections";
import { type Result } from "../src/result";
import { type RGB, type RGBA } from "../utils";
import { canWriteRegion } from "./frame-access";
import type { Texture } from "./frames";
import { setRawField, weakKeys } from "./lua-table";
import { reveal } from "./native";
import { protect } from "./protect";
import { readColor, canChange, available, sameInk, release } from "./native-skin-owner";
import { type PaintChange, type NativeHtml } from "./native-window-skin";

const htmlTags = ["P", "H1", "H2", "H3"] as const;
type HtmlTag = (typeof htmlTags)[number];
type HtmlPaint = Partial<Record<HtmlTag, PaintChange<Readonly<RGBA>>>>;
const tintOwners = weakKeys({});
const htmlOwners = weakKeys({});

function readHtmlInk(html: NativeHtml, tag: HtmlTag): RGBA | undefined {
    const [r, g, b, a] = html.GetTextColor(tag);
    return readColor(r, g, b, a);
}

function readVertex(art: Texture): RGBA | undefined {
    const [r, g, b, a] = art.GetVertexColor();
    return readColor(r, g, b, a);
}

function readDesaturation(art: Texture) {
    if (typeof reveal(art.GetDesaturation) !== "function" || typeof reveal(art.SetDesaturation) !== "function") return;
    const strength = reveal(art.GetDesaturation());
    if (typeof strength === "number" && Number.isFinite(strength)) return strength;
}

function sameTint(current: RGB | RGBA, previous: RGB | RGBA): boolean {
    return current[0] === previous[0] && current[1] === previous[1] && current[2] === previous[2];
}

export function createSkinPaint(owner: object, active: (this: void) => boolean) {
    const tints = ownedMap<Texture, PaintChange<RGBA>>();
    let desaturations: OwnedMap<Texture, PaintChange<number>> | undefined;
    const htmlInks = ownedMap<NativeHtml, HtmlPaint>();

    function tint(this: void, art: Texture, color: RGB, mode?: true | "multiply"): Result<boolean> {
        return protect(() => {
            if (!active() || !canChange(art) || !available(tintOwners, art, owner)) return false;
            const current = readVertex(art);
            if (current === undefined) return false;
            const previous = tints.get(art);
            const original = previous !== undefined && sameTint(current, previous.applied) ? previous.original : current;
            const red = mode === "multiply" ? original[0] * color[0] : color[0];
            const green = mode === "multiply" ? original[1] * color[1] : color[1];
            const blue = mode === "multiply" ? original[2] * color[2] : color[2];
            if (current[0] !== red || current[1] !== green || current[2] !== blue) {
                const next: RGBA = [red, green, blue, current[3]];
                setRawField(tintOwners, art, owner);
                tints.set(art, { original, applied: next });
                art.SetVertexColor(next[0], next[1], next[2], next[3]);
                tints.set(art, { original, applied: readVertex(art) ?? next });
            }
            if (mode === true) {
                const strength = readDesaturation(art);
                if (strength !== undefined && strength !== 1) {
                    desaturations ??= ownedMap<Texture, PaintChange<number>>();
                    setRawField(tintOwners, art, owner);
                    desaturations.set(art, { original: strength, applied: 1 });
                    art.SetDesaturation(1);
                }
            }
            return true;
        });
    }

    function htmlText(this: void, html: NativeHtml, color: Readonly<RGBA>): Result<boolean> {
        return protect(() => {
            if (!active() || !canWriteRegion(html) || !available(htmlOwners, html, owner)) return false;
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

    function canRestoreTextures() {
        for (const [art] of tints) {
            if (!canChange(art) || readVertex(art) === undefined) return false;
        }
        if (desaturations !== undefined) {
            for (const [art] of desaturations) {
                if (!canChange(art) || readDesaturation(art) === undefined) return false;
            }
        }
        return true;
    }

    function canRestoreHtml() {
        for (const [html, changes] of htmlInks) {
            if (!canWriteRegion(html)) return false;
            for (const tag of htmlTags) {
                if (changes[tag] !== undefined && readHtmlInk(html, tag) === undefined) return false;
            }
        }
        return true;
    }

    function restore() {
        let deferred = false;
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
        if (desaturations !== undefined) {
            for (const [art, { original, applied }] of desaturations) {
                if (!canChange(art)) { deferred = true; continue; }
                const current = readDesaturation(art);
                if (current === undefined) { deferred = true; continue; }
                if (current === applied) art.SetDesaturation(original);
            }
        }
        return !deferred;
    }

    function releaseAll() {
        for (const [art] of tints) release(tintOwners, art, owner);
        if (desaturations !== undefined) {
            for (const [art] of desaturations) release(tintOwners, art, owner);
            desaturations.clear();
        }
        for (const [html] of htmlInks) release(htmlOwners, html, owner);
        tints.clear();
        htmlInks.clear();
    }

    return { tint, htmlText, canRestoreTextures, canRestoreHtml, restore, releaseAll };
}
