import { ownedMap, type OwnedMap } from "../src/owned-collections";
import { createFrameJob } from "../src/frame-scheduler";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { rgbToHex, type RGB, type RGBA } from "../utils";
import { asTexture, canAccessRegion, canWriteRegion, isCombatLocked, readFrameHeight, readFrameWidth } from "./frame-access";
import type { Button, FontString, Frame, FrameMap, Region, Texture } from "./frames";
import { rawField, setRawField, weakKeys } from "./lua-table";
import { api, isSecret, reveal } from "./native";
import { createNativeButtonChrome, isButtonChromeTexture, type NativeButtonChromeOptions, type NativeButtonChromeStyle } from "./native-button-chrome";
import { createNativeControlPlacement, type NativeControlPlacement } from "./native-control-placement";
import { hookScript } from "./native-hooks";
import { physicalPixel } from "./pixel";
import { isRetainedPanelTexture, reusePixelPanel, type PixelPanelCorner } from "./pixel-panel";
import { protect, protectNative, protectResult } from "./protect";
import { finishProtectedRestore } from "./protected-layout";

type NativeHtml = FrameMap["SimpleHTML"];
type NativeEditBox = FrameMap["EditBox"];
type NativeText = FontString | NativeEditBox;
type NativeSkinTargets = {
    readonly Frame: Frame;
    readonly Button: Button;
    readonly CheckButton: FrameMap["CheckButton"];
    readonly DropdownButton: Button;
    readonly Texture: Texture;
    readonly FontString: FontString;
    readonly EditBox: NativeEditBox;
    readonly SimpleHTML: NativeHtml;
};

/** Look up a documented global or parent-key path and verify the region's native type. */
export function readNativeSkinRegion<K extends keyof NativeSkinTargets>(
    this: void,
    kind: K,
    path: string,
    root?: Frame,
): NativeSkinTargets[K] | undefined {
    const [read, value] = protectNative(lookupRegion, kind, path, root);
    return read && value !== unavailableRegion ? (value as NativeSkinTargets[K] | undefined) : undefined;
}

/** Separate a missing optional region from an unreadable region before coordinated paint. */
export function inspectNativeSkinRegion<K extends keyof NativeSkinTargets>(
    this: void,
    kind: K,
    path: string,
    root?: Frame,
): Result<NativeSkinTargets[K] | undefined> {
    const result = protect(() => lookupRegion(kind, path, root));
    if (!result.ok) return result;
    return result.value === unavailableRegion
        ? unavailableRegion
        : ok(result.value as NativeSkinTargets[K] | undefined);
}

const unavailableRegion = fail("Native skin region is inaccessible or unreadable");

function lookupRegion(this: void, kind: keyof NativeSkinTargets, path: string, root?: Frame) {
    if (root !== undefined && !canAccessRegion(root)) return unavailableRegion;
    let value: unknown = root ?? api;
    // Most lookups are one parent key. Walk longer paths without allocating a split array.
    let start = 0;
    while (true) {
        const separator = path.indexOf(".", start);
        const key = separator < 0 ? (start === 0 ? path : path.slice(start)) : path.slice(start, separator);
        const index = Number(key);
        const raw = rawField(value, Number.isInteger(index) && String(index) === key ? index : key);
        if (isSecret(raw)) return unavailableRegion;
        if (typeof raw !== "object" || raw === null) return;
        const candidate = raw as Partial<Region>;
        const access = candidate.IsForbidden;
        if (isSecret(access) || (typeof access === "function" && !canAccessRegion(raw as Region))) {
            return unavailableRegion;
        }
        if (separator < 0) {
            if (typeof access !== "function") return unavailableRegion;
            const region = raw as Region;
            const matches = reveal(region.IsObjectType(kind));
            if (matches === undefined) return unavailableRegion;
            if (matches === true) return region as NativeSkinTargets[keyof NativeSkinTargets];
            return;
        }
        value = raw;
        start = separator + 1;
    }
}

export interface NativeSkinSurface {
    readonly fill: RGB;
    readonly border: RGB;
    /** Draw a one-pixel divider along the bottom of a square surface. */
    readonly borderEdge?: "bottom";
    readonly opacity?: number;
    readonly borderOpacity?: number;
    readonly radius?: number;
}

export interface NativeSkinText {
    readonly font?: string;
    readonly scale?: number;
    readonly color?: Readonly<RGBA>;
    readonly inlineBlack?: Readonly<RGB>;
    /** Let a width-constrained FontString truncate on one line while retaining its full text. */
    readonly singleLine?: true;
}

export interface NativeSkinGlyph {
    readonly texture: string | ImageAsset;
    /** Sample a rectangle in the authored image, before adjusting for packed texture padding. */
    readonly texCoords?: readonly [left: number, right: number, top: number, bottom: number];
    readonly color: Readonly<RGB>;
    readonly disabled: Readonly<RGB>;
    readonly size?: number;
    readonly mirrored?: true;
}

export interface NativeSkinEditBox {
    readonly normal: NativeSkinSurface;
    readonly focused?: NativeSkinSurface;
    readonly text: NativeSkinText;
    readonly hint: NativeSkinText;
    readonly replaceRim?: true;
}

export interface NativeWindowSkin {
    panel(this: void, host: Frame, style: NativeSkinSurface): Result<boolean>;
    button(this: void, control: Button, surface: NativeSkinSurface, label: NativeSkinText): Result<boolean>;
    iconButton(this: void, control: Button, surface: NativeSkinSurface, glyph: NativeSkinGlyph): Result<boolean>;
    control(this: void, control: Button, style: NativeButtonChromeStyle, options: NativeButtonChromeOptions, selected?: boolean): Result<boolean>;
    place(this: void, control: Frame | Texture | FontString, placement: NativeControlPlacement): Result<boolean>;
    /** Set horizontal edit box padding, preserving the native vertical insets and input scripts. */
    editBoxInsets(this: void, field: NativeEditBox, left: number, right: number): Result<boolean>;
    editBox(this: void, field: NativeEditBox, style: NativeSkinEditBox): Result<boolean>;
    fade(this: void, art: Frame | Texture | FontString): Result<boolean>;
    tint(this: void, art: Texture, color: RGB, mode?: true | "multiply"): Result<boolean>;
    text(this: void, label: NativeText, style: NativeSkinText): Result<boolean>;
    caption(this: void, host: Frame, value: string, style: NativeSkinText): Result<boolean>;
    htmlText(this: void, html: NativeHtml, color: Readonly<RGBA>): Result<boolean>;
    restore(this: void): Result<boolean>;
}

export interface NativeSkinPasses {
    layout?(this: void, skin: Pick<NativeWindowSkin, "place" | "editBoxInsets">): Result<boolean>;
    content?(this: void, skin: Pick<NativeWindowSkin, "caption" | "htmlText">): Result<boolean>;
    appearance?(this: void, skin: Omit<NativeWindowSkin, "place" | "editBoxInsets" | "restore">): Result<boolean>;
}

/** Coalesce independent skin passes. Retry deferred work explicitly after the native restriction clears. */
export function createNativeSkinUpdates(this: void, scope: RuntimeScope, skin: NativeWindowSkin, passes: NativeSkinPasses) {
    let layout = false, content = false, appearance = false;
    let retryLayout = false, retryContent = false, retryAppearance = false;
    function flush() {
        if (!scope.isActive()) return ok(false);
        const runLayout = layout, runContent = content, runAppearance = appearance;
        layout = false;
        content = false;
        appearance = false;
        const geometry = runLayout && passes.layout ? protectResult(passes.layout, skin) : undefined;
        if (runLayout) retryLayout = geometry !== undefined && (!geometry.ok || !geometry.value);
        const data = runContent && passes.content ? protectResult(passes.content, skin) : undefined;
        if (runContent) retryContent = data !== undefined && (!data.ok || !data.value);
        const paint = runAppearance && passes.appearance ? protectResult(passes.appearance, skin) : undefined;
        if (runAppearance) retryAppearance = paint !== undefined && (!paint.ok || !paint.value);
        if (geometry && !geometry.ok) return geometry;
        if (data && !data.ok) return data;
        if (paint && !paint.ok) return paint;
        return ok(!retryLayout && !retryContent && !retryAppearance && !layout && !content && !appearance);
    }
    const job = createFrameJob(scope, () => {
        const result = flush();
        if (!result.ok) return result;
    }, { label: "Native skin updates" });
    if (!job.ok) return job;
    const schedule = job.value.schedule;
    return ok({
        updateLayout: () => { layout = true; schedule(); },
        updateContent: () => { content = true; schedule(); },
        updateAppearance: () => { appearance = true; schedule(); },
        updateAll: () => { layout = true; content = true; appearance = true; schedule(); },
        retry: () => {
            if (retryLayout) layout = true;
            if (retryContent) content = true;
            if (retryAppearance) appearance = true;
            if (layout || content || appearance) schedule();
        },
        flush: () => { job.value.cancel(); return flush(); },
    });
}

interface Panel {
    readonly draw: ReturnType<typeof reusePixelPanel>;
    width: number;
    height: number;
    pixel: number;
    style?: NativeSkinSurface;
}

interface ButtonGlyph {
    readonly faces: OwnedMap<Texture, true>;
    readonly image: Texture;
    readonly scope: RuntimeScope;
    style: NativeSkinGlyph;
    pressed: boolean;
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

interface TextWrap {
    readonly word: boolean;
    readonly nonSpace: boolean;
    readonly lines: number;
}

const singleLineWrap: TextWrap = { word: false, nonSpace: false, lines: 1 };

function readTextWrap(label: FontString): TextWrap | undefined {
    const word = reveal(label.CanWordWrap());
    const nonSpace = reveal(label.CanNonSpaceWrap());
    const lines = reveal(label.GetMaxLines());
    if (word !== undefined && nonSpace !== undefined && lines !== undefined) return { word, nonSpace, lines };
}

function writeTextWrap(label: FontString, current: TextWrap, next: TextWrap) {
    if (current.word !== next.word) label.SetWordWrap(next.word);
    if (current.nonSpace !== next.nonSpace) label.SetNonSpaceWrap(next.nonSpace);
    if (current.lines !== next.lines) label.SetMaxLines(next.lines);
}

const htmlTags = ["P", "H1", "H2", "H3"] as const;
type HtmlTag = (typeof htmlTags)[number];
type HtmlPaint = Partial<Record<HtmlTag, PaintChange<Readonly<RGBA>>>>;

const panelOwners = weakKeys({});
const artOwners = weakKeys({});
const textOwners = weakKeys({});
const editInsetOwners = weakKeys({});
const tintOwners = weakKeys({});
const htmlOwners = weakKeys({});
const buttonGlyphs = weakKeys({});
const captionLabels = weakKeys({});
const captionOwners = weakKeys({});

/** Match retained skin art by identity. Blizzard's own regions can also opt out of layout. */
export function isNativeSkinTexture(this: void, host: Frame, texture: Texture): boolean {
    return rawField<Texture>(buttonGlyphs, host) === texture || isRetainedPanelTexture(host, texture)
        || isButtonChromeTexture(host, texture);
}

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

function readEditBoxInsets(field: NativeEditBox) {
    const [rawLeft, rawRight, rawTop, rawBottom] = field.GetTextInsets();
    const left = reveal(rawLeft);
    const right = reveal(rawRight);
    const top = reveal(rawTop);
    const bottom = reveal(rawBottom);
    if (left === undefined || right === undefined || top === undefined || bottom === undefined) return;
    if (Number.isFinite(left) && Number.isFinite(right) && Number.isFinite(top) && Number.isFinite(bottom)) {
        return { left, right, top, bottom };
    }
}

type HorizontalInsets = Pick<NonNullable<ReturnType<typeof readEditBoxInsets>>, "left" | "right">;

function readFont(label: NativeText): Font | undefined {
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

function readInk(label: NativeText): RGBA | undefined {
    const [r, g, b, a] = label.GetTextColor();
    return readColor(r, g, b, a);
}

function readMarkup(label: FontString): string | undefined {
    const raw = label.GetText();
    if (!isSecret(raw)) return reveal(raw) ?? "";
}

function replaceBlackMarkup(original: string, color: Readonly<RGB>): string {
    let pipe = original.indexOf("|");
    if (pipe < 0) return original;
    const parts: string[] = [];
    let carried = 0;
    while (pipe >= 0) {
        const marker = original.slice(pipe + 1, pipe + 2);
        if (marker === "|") {
            pipe = original.indexOf("|", pipe + 2);
            continue;
        }
        if (marker === "H") {
            const caption = original.indexOf("|h", pipe + 2);
            if (caption >= 0) {
                pipe = original.indexOf("|", caption + 2);
                continue;
            }
        }
        const end = pipe + 10;
        if (marker === "c" && original.slice(pipe + 2, end).toLowerCase() === "ff000000") {
            parts.push(original.slice(carried, pipe), "|cff" + rgbToHex(color).slice(1));
            carried = end;
        }
        pipe = original.indexOf("|", pipe + 1);
    }
    if (carried === 0) return original;
    parts.push(original.slice(carried));
    return parts.join("");
}

/** Read the current RGBA ink without unwrapping secret channels. */
export function readNativeTextColor(this: void, label: NativeText): RGBA | undefined {
    const color = protect(() => canAccessRegion(label) ? readInk(label) : undefined);
    if (color.ok) return color.value;
}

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
    const icons = ownedMap<Button, ButtonGlyph>();
    const alphas = ownedMap<Frame | Texture | FontString, number>();
    const fonts = ownedMap<NativeText, PaintChange<Font>>();
    const inks = ownedMap<NativeText, PaintChange<Readonly<RGBA>>>();
    let wraps: OwnedMap<FontString, TextWrap> | undefined;
    let markup: OwnedMap<FontString, PaintChange<string>> | undefined;
    const tints = ownedMap<Texture, PaintChange<RGBA>>();
    let desaturations: OwnedMap<Texture, PaintChange<number>> | undefined;
    const htmlInks = ownedMap<NativeHtml, HtmlPaint>();
    let active = true;
    let chrome: ReturnType<typeof createNativeButtonChrome> | undefined;
    let placements: ReturnType<typeof createNativeControlPlacement> | undefined;
    let captions: OwnedMap<Frame, FontString> | undefined;
    let editInsets: OwnedMap<NativeEditBox, PaintChange<HorizontalInsets>> | undefined;

    function place(this: void, frame: Frame | Texture | FontString, geometry: NativeControlPlacement): Result<boolean> {
        if (!active || !scope.isActive()) return ok(false);
        placements ??= createNativeControlPlacement(region => canChange(region));
        return placements.place(frame, geometry);
    }

    function editBoxInsets(this: void, field: NativeEditBox, left: number, right: number): Result<boolean> {
        return protect(() => {
            if (!active || !scope.isActive() || !canWriteRegion(field) || !available(editInsetOwners, field, owner)) return false;
            if (isSecret(left) || isSecret(right) || !Number.isFinite(left) || !Number.isFinite(right) || left < 0 || right < 0) return false;
            const current = readEditBoxInsets(field);
            if (current === undefined) return false;
            if (left === current.left && right === current.right) return true;
            const previous = editInsets?.get(field);
            const original = {
                left: previous !== undefined && current.left === previous.applied.left ? previous.original.left : current.left,
                right: previous !== undefined && current.right === previous.applied.right ? previous.original.right : current.right,
            };
            field.SetTextInsets(left, right, current.top, current.bottom);
            editInsets ??= ownedMap<NativeEditBox, PaintChange<HorizontalInsets>>();
            setRawField(editInsetOwners, field, owner);
            editInsets.set(field, { original, applied: readEditBoxInsets(field) ?? { left, right } });
            return true;
        });
    }

    function editBox(this: void, field: NativeEditBox, style: NativeSkinEditBox): Result<boolean> {
        const painted = protect(() => {
            if (!active || !scope.isActive() || !canWriteRegion(field)) return ok(false);
            const surface = style.focused !== undefined && reveal(field.HasFocus()) === true ? style.focused : style.normal;
            const face = panel(field, surface);
            if (!face.ok || !face.value) return face;
            const ink = text(field, style.text);
            if (!ink.ok || !ink.value) return ink;
            const instructions = inspectNativeSkinRegion("FontString", "Instructions", field);
            if (!instructions.ok) return instructions;
            if (instructions.value !== undefined) {
                const hint = text(instructions.value, style.hint);
                if (!hint.ok || !hint.value) return hint;
            }
            for (const key of ["Left", "Mid", "Middle", "Right", "NineSlice"]) {
                if (key === "NineSlice" && style.replaceRim !== true) continue;
                const region = inspectNativeSkinRegion(key === "NineSlice" ? "Frame" : "Texture", key, field);
                if (!region.ok) return region;
                if (region.value !== undefined) {
                    const hidden = fade(region.value);
                    if (!hidden.ok || !hidden.value) return hidden;
                }
            }
            return ok(true);
        });
        return painted.ok ? painted.value : painted;
    }

    function control(this: void, button: Button, style: NativeButtonChromeStyle, options: NativeButtonChromeOptions,
        selected?: boolean): Result<boolean> {
        if (!active || !scope.isActive()) return ok(false);
        if (chrome === undefined) {
            chrome = createNativeButtonChrome(scope, { panel, text, alpha: readFadeAlpha, fade: applyFade,
                owns: art => rawField(artOwners, art) === owner });
        }
        return chrome.paint(button, style, options, selected);
    }

    /** Paint one centered, passive label on a native control without changing its input. */
    function caption(this: void, host: Frame, value: string, style: NativeSkinText): Result<boolean> {
        const painted = protect(() => {
            if (!active || !canWriteRegion(host) || !available(captionOwners, host, owner)) return ok(false);
            const proxy = rawField(host, "isMenuProxy");
            if (isSecret(proxy) || proxy === true) return ok(false);
            let label = rawField<FontString>(captionLabels, host);
            if (label === undefined) {
                label = host.CreateFontString(undefined, "OVERLAY", "GameFontNormalSmall", 7);
                label.Hide();
                setRawField(label, "ignoreInLayout", true);
                label.SetPoint("LEFT", host, "LEFT", 3, 0);
                label.SetPoint("RIGHT", host, "RIGHT", -3, 0);
                label.SetJustifyH("CENTER");
                label.SetWordWrap(false);
                setRawField(captionLabels, host, label);
            }
            captions ??= ownedMap<Frame, FontString>();
            captions.set(host, label);
            setRawField(captionOwners, host, owner);
            const styled = text(label, style);
            if (!styled.ok || !styled.value) return styled;
            label.SetText(value);
            label.Show();
            return ok(true);
        });
        return painted.ok ? painted.value : painted;
    }

    function panel(this: void, host: Frame, style: NativeSkinSurface): Result<boolean> {
        return protect(() => {
            if (!active || !canWriteRegion(host) || !available(panelOwners, host, owner)) return false;
            // Blizzard's menu compositor rejects even looking up CreateTexture on its proxies.
            const menuProxy = rawField(host, "isMenuProxy");
            if (isSecret(menuProxy) || menuProxy === true) return false;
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
            entry.draw.apply({ width, height, pixel, fill: style.fill, border: style.border, radius: style.radius, borderEdge: style.borderEdge,
                opacity: style.opacity, borderOpacity: style.borderOpacity });
            entry.width = width;
            entry.height = height;
            entry.pixel = pixel;
            return true;
        });
    }

    function readFadeAlpha(art: Frame | Texture | FontString) {
        if (!active || !canChange(art) || !available(artOwners, art, owner)) return;
        const alpha = reveal(art.GetAlpha());
        if (typeof alpha === "number" && Number.isFinite(alpha)) return alpha;
    }

    function applyFade(art: Frame | Texture | FontString, alpha: number) {
        if (alpha === 0) return;
        setRawField(artOwners, art, owner);
        alphas.set(art, alpha);
        art.SetAlpha(0);
    }

    function fade(this: void, art: Frame | Texture | FontString): Result<boolean> {
        return protect(() => {
            const alpha = readFadeAlpha(art);
            if (alpha === undefined) return false;
            applyFade(art, alpha);
            return true;
        });
    }

    function tint(this: void, art: Texture, color: RGB, mode?: true | "multiply"): Result<boolean> {
        return protect(() => {
            if (!active || !canChange(art) || !available(tintOwners, art, owner)) return false;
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

    function limitTextToOneLine(label: FontString): boolean {
        const current = readTextWrap(label);
        if (current === undefined) return false;
        if (!current.word && !current.nonSpace && current.lines === singleLineWrap.lines) return true;
        const original = wraps?.get(label);
        wraps ??= ownedMap<FontString, TextWrap>();
        wraps.set(label, {
            word: original !== undefined && current.word === singleLineWrap.word ? original.word : current.word,
            nonSpace: original !== undefined && current.nonSpace === singleLineWrap.nonSpace ? original.nonSpace : current.nonSpace,
            lines: original !== undefined && current.lines === singleLineWrap.lines ? original.lines : current.lines,
        });
        setRawField(textOwners, label, owner);
        writeTextWrap(label, current, singleLineWrap);
        return true;
    }

    function text(this: void, label: NativeText, style: NativeSkinText): Result<boolean> {
        return protect(() => {
            if (!active || !canChange(label) || !available(textOwners, label, owner)) return false;
            if (style.inlineBlack !== undefined) {
                if (reveal(label.IsObjectType("FontString")) !== true) return false;
                const textLabel = label as FontString;
                const current = readMarkup(textLabel);
                if (current === undefined) return false;
                const previous = markup?.get(textLabel);
                const original = previous !== undefined && current === previous.applied ? previous.original : current;
                const next = replaceBlackMarkup(original, style.inlineBlack);
                if (next !== current) {
                    markup ??= ownedMap<FontString, PaintChange<string>>();
                    markup.set(textLabel, { original, applied: next });
                    setRawField(textOwners, label, owner);
                    textLabel.SetText(next);
                }
            }
            const scale = style.scale ?? 1;
            if (!Number.isFinite(scale) || scale <= 0) return false;
            if (style.singleLine === true && (reveal(label.IsObjectType("FontString")) !== true || !limitTextToOneLine(label as FontString))) return false;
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
        for (const key of ["Left", "Middle", "Right"] as const) {
            const slice = readNativeSkinRegion("Texture", key, control);
            if (slice === undefined) continue;
            const faded = fade(slice);
            if (!faded.ok || !faded.value) return faded;
        }
        return text(title, label);
    }

    function updateGlyph(control: Button, entry: ButtonGlyph) {
        if (!canWriteRegion(control)) return;
        const enabled = reveal(control.IsEnabled());
        if (typeof enabled !== "boolean") return;
        const color = enabled ? entry.style.color : entry.style.disabled;
        entry.image.SetVertexColor(color[0], color[1], color[2], 1);
        entry.image.SetAlpha(enabled && entry.pressed ? 0.65 : 1);
    }

    function observeGlyph(control: Button, entry: ButtonGlyph): Result<void> {
        function released(this: void) {
            entry.pressed = false;
            updateGlyph(control, entry);
        }
        const hooks = [
            hookScript(control, "OnMouseDown", () => {
                entry.pressed = true;
                updateGlyph(control, entry);
            }, entry.scope),
            hookScript(control, "OnMouseUp", released, entry.scope),
            hookScript(control, "OnHide", released, entry.scope),
            hookScript(control, "OnEnable", released, entry.scope),
            hookScript(control, "OnDisable", released, entry.scope),
        ];
        for (const hook of hooks) {
            if (!hook.ok) return hook;
        }
        return ok(undefined);
    }

    /** Replace a confirmed icon button's face while keeping its native input and highlight. */
    function iconButton(this: void, control: Button, surface: NativeSkinSurface, glyph: NativeSkinGlyph): Result<boolean> {
        const painted = protect(() => {
            if (!active || !canWriteRegion(control)) return false;
            const enabled = reveal(control.IsEnabled());
            const width = readFrameWidth(control);
            const height = readFrameHeight(control);
            if (typeof enabled !== "boolean" || width === undefined || height === undefined) return false;
            const size = glyph.size === undefined ? Math.min(15, Math.floor(Math.min(width, height) * 0.62))
                : Math.min(glyph.size, width, height);
            if (!Number.isFinite(size)) return false;
            if (size <= 0) return false;
            const faces = [asTexture(control.GetNormalTexture()) ?? false, asTexture(control.GetPushedTexture()) ?? false,
                asTexture(control.GetDisabledTexture()) ?? false] as const;
            const readable = ownedMap<Texture, number>();
            for (const art of faces) {
                if (art === false) continue;
                const alpha = readFadeAlpha(art);
                if (alpha === undefined) return false;
                readable.set(art, alpha);
            }
            const face = panel(control, surface);
            if (!face.ok) return face;
            if (!face.value) return false;
            let entry = icons.get(control);
            if (entry === undefined) {
                let image = rawField<Texture>(buttonGlyphs, control);
                if (image === undefined) {
                    image = control.CreateTexture(undefined, "OVERLAY", undefined, 7);
                    setRawField(image, "ignoreInLayout", true);
                    image.SetPoint("CENTER", control, "CENTER");
                    image.Hide();
                    setRawField(buttonGlyphs, control, image);
                }
                entry = { image, scope: scope.fork(), style: glyph, pressed: false, faces: ownedMap<Texture, true>() };
                const observed = observeGlyph(control, entry);
                if (!observed.ok) { entry.scope.dispose(); return observed; }
                icons.set(control, entry);
            }
            for (const [art, alpha] of readable) {
                applyFade(art, alpha);
                if (rawField(artOwners, art) === owner) entry.faces.set(art, true);
            }
            entry.style = glyph;
            const { image } = entry;
            const source = glyph.texture;
            const uMax = typeof source === "string" ? 1 : source.uMax ?? 1;
            const vMax = typeof source === "string" ? 1 : source.vMax ?? 1;
            const [left, right, top, bottom] = glyph.texCoords ?? [0, 1, 0, 1];
            image.SetTexture(typeof source === "string" ? source : source.path);
            image.SetTexCoord((glyph.mirrored === true ? right : left) * uMax, (glyph.mirrored === true ? left : right) * uMax,
                top * vMax, bottom * vMax);
            image.SetSize(size, size);
            updateGlyph(control, entry);
            image.Show();
            return true;
        });
        if (!painted.ok) return painted;
        return typeof painted.value === "boolean" ? ok(painted.value) : painted.value;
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
        if (editInsets !== undefined) {
            for (const [field] of editInsets) {
                if (!canWriteRegion(field) || readEditBoxInsets(field) === undefined) return false;
            }
        }
        for (const [region] of alphas) {
            if (rawField(artOwners, region) !== owner) continue;
            if (!canChange(region) || typeof reveal(region.GetAlpha()) !== "number") return false;
        }
        for (const [art] of tints) {
            if (!canChange(art) || readVertex(art) === undefined) return false;
        }
        if (desaturations !== undefined) {
            for (const [art] of desaturations) {
                if (!canChange(art) || readDesaturation(art) === undefined) return false;
            }
        }
        for (const [label] of inks) {
            if (!canChange(label) || readInk(label) === undefined) return false;
        }
        if (wraps !== undefined) {
            for (const [label] of wraps) {
                if (!canChange(label) || readTextWrap(label) === undefined) return false;
            }
        }
        if (markup !== undefined) {
            for (const [label] of markup) {
                if (!canChange(label) || readMarkup(label) === undefined) return false;
            }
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
        const restored = protect(() => {
            if (options?.restoreDocumentTogether === true && !canRestoreDocument()) return false;
            let deferred = false;
            for (const [region, original] of alphas) {
                if (rawField(artOwners, region) !== owner) continue;
                if (!canChange(region)) { deferred = true; continue; }
                const current = reveal(region.GetAlpha());
                if (typeof current !== "number" || !Number.isFinite(current)) { deferred = true; continue; }
                if (current === 0) region.SetAlpha(original);
                release(artOwners, region, owner);
            }
            for (const [control, entry] of icons) {
                let ready = canWriteRegion(control);
                for (const [art] of entry.faces) {
                    if (rawField(artOwners, art) === owner) ready = false;
                }
                if (!ready) { deferred = true; continue; }
                entry.scope.dispose();
                entry.image.Hide();
                icons.delete(control);
            }
            if (chrome !== undefined && !chrome.restore()) deferred = true;
            if (captions !== undefined) {
                for (const [host, label] of captions) {
                    if (!canWriteRegion(host)) { deferred = true; continue; }
                    label.Hide();
                }
            }
            if (placements !== undefined) {
                const placed = placements.restore();
                if (!placed.ok) return placed;
                if (!placed.value) deferred = true;
            }
            if (editInsets !== undefined) {
                for (const [field, { original, applied }] of editInsets) {
                    const current = canWriteRegion(field) ? readEditBoxInsets(field) : undefined;
                    if (current === undefined) { deferred = true; continue; }
                    const left = current.left === applied.left ? original.left : current.left;
                    const right = current.right === applied.right ? original.right : current.right;
                    if (left !== current.left || right !== current.right) field.SetTextInsets(left, right, current.top, current.bottom);
                    release(editInsetOwners, field, owner);
                    editInsets.delete(field);
                }
            }
            for (const [host, entry] of panels) {
                if (entry.style === undefined) continue;
                if (icons.get(host as Button) !== undefined || chrome?.has(host) === true || !canWriteRegion(host)) { deferred = true; continue; }
                entry.draw.hide();
                entry.style = undefined;
                release(panelOwners, host, owner);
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
            if (wraps !== undefined) {
                for (const [label, original] of wraps) {
                    const current = canChange(label) ? readTextWrap(label) : undefined;
                    if (current === undefined) { deferred = true; continue; }
                    writeTextWrap(label, current, {
                        word: current.word === singleLineWrap.word ? original.word : current.word,
                        nonSpace: current.nonSpace === singleLineWrap.nonSpace ? original.nonSpace : current.nonSpace,
                        lines: current.lines === singleLineWrap.lines ? original.lines : current.lines,
                    });
                    wraps.delete(label);
                    if (!fonts.has(label) && !inks.has(label) && markup?.has(label) !== true) release(textOwners, label, owner);
                }
            }
            if (markup !== undefined) {
                for (const [label, { original, applied }] of markup) {
                    if (!canChange(label)) { deferred = true; continue; }
                    const current = readMarkup(label);
                    if (current === undefined) { deferred = true; continue; }
                    if (current === applied) label.SetText(original);
                }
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
            if (desaturations !== undefined) {
                for (const [art, { original, applied }] of desaturations) {
                    if (!canChange(art)) { deferred = true; continue; }
                    const current = readDesaturation(art);
                    if (current === undefined) { deferred = true; continue; }
                    if (current === applied) art.SetDesaturation(original);
                }
            }
            if (deferred) return false;
            for (const [host] of panels) release(panelOwners, host, owner);
            for (const [region] of alphas) release(artOwners, region, owner);
            for (const [label] of fonts) release(textOwners, label, owner);
            for (const [label] of inks) release(textOwners, label, owner);
            if (markup !== undefined) {
                for (const [label] of markup) release(textOwners, label, owner);
                markup.clear();
            }
            for (const [art] of tints) release(tintOwners, art, owner);
            if (desaturations !== undefined) {
                for (const [art] of desaturations) release(tintOwners, art, owner);
                desaturations.clear();
            }
            for (const [html] of htmlInks) release(htmlOwners, html, owner);
            if (captions !== undefined) {
                for (const [host] of captions) release(captionOwners, host, owner);
                captions.clear();
            }
            alphas.clear();
            fonts.clear();
            inks.clear();
            tints.clear();
            htmlInks.clear();
            return true;
        });
        if (!restored.ok) return restored;
        return typeof restored.value === "boolean" ? ok(restored.value) : restored.value;
    }

    const cleanup = scope.onDispose(() => {
        active = false;
        return finishProtectedRestore(restore);
    });
    return cleanup.ok ? ok({ panel, button, iconButton, control, place, editBoxInsets, editBox, fade, tint, text, caption, htmlText, restore }) : cleanup;
}
import type { ImageAsset } from "../src/images";
