import { ownedArray, type OwnedArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { createFrame, type Frame, type FrameParent, type StatusBar, type Texture } from "./frames";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { protectNative } from "./protect";
import { setTextureFill } from "./texture-fill";

type Amount = number | SecretValue<number>;
type Mask = Parameters<Texture["AddMaskTexture"]>[0];
type Color = readonly [red: number, green: number, blue: number, alpha: number];
type Clip = Pick<Frame, "GetObjectType" | "SetClipsChildren">;
type AlphaRegion = Pick<StatusBar, "SetAlpha"> & {
    SetAlphaFromBoolean?(this: object, value: boolean | SecretValue<boolean>, alphaIfTrue: number, alphaIfFalse: number): void;
};

export interface HealPredictionStyle {
    readonly color?: Color;
    readonly texture?: string | number;
}

export interface HealPredictionLook {
    readonly incoming?: HealPredictionStyle;
    readonly absorb?: HealPredictionStyle;
    readonly healAbsorb?: HealPredictionStyle;
}

export interface HealPredictionOptions {
    readonly instant?: boolean;
    readonly sublevel?: number;
    readonly mask?: (this: void, bar: StatusBar) => Mask | undefined;
    readonly look?: HealPredictionLook;
}

export interface HealPrediction {
    readonly incoming: StatusBar;
    readonly absorb: StatusBar;
    readonly healAbsorb: StatusBar;
    readonly over: StatusBar;
    readonly overEdge: Texture;
    Update(this: void, unit: string, withMax?: boolean): void;
    SetSample(this: void, incoming?: number, absorb?: number, healAbsorb?: number, over?: number): void;
    Clear(this: void): void;
    SetLook(this: void, look: HealPredictionLook): void;
    SetShape(this: void, mask?: Mask): void;
}

interface Overlay {
    readonly bar: StatusBar;
    readonly fill: Texture;
    mask?: Mask;
    asset?: string | number;
    color?: Color;
}

const white = "Interface\\Buttons\\WHITE8X8";
const incomingColor: Color = [0.35, 0.95, 0.5, 0.45];
const absorbColor: Color = [1, 1, 1, 0.55];
const healAbsorbColor: Color = [0.95, 0.15, 0.2, 0.9];

function paint(overlay: Overlay, fallback: Color, style?: HealPredictionStyle): void {
    const asset = style?.texture;
    const [r, g, b, a] = style?.color ?? fallback;
    const color = overlay.color;
    const assetChanged = color === undefined || overlay.asset !== asset;
    if (assetChanged) {
        const tiled = asset !== undefined;
        setTextureFill(overlay.fill, asset ?? white, tiled, tiled);
        overlay.asset = asset;
    }
    if (assetChanged || color === undefined || color[0] !== r || color[1] !== g || color[2] !== b || color[3] !== a) {
        overlay.fill.SetVertexColor(r, g, b, a);
        overlay.color = [r, g, b, a];
    }
}

function hasAmount(value: Amount | undefined): value is Amount {
    return isSecret(value) || value !== undefined;
}

function readableOverflow(unit: string, maximum: Amount, incoming: Amount, absorb: Amount): number {
    const current = reveal(api.UnitHealth(unit));
    const max = reveal(maximum);
    const heals = reveal(incoming);
    const shield = reveal(absorb);
    if (current === undefined || max === undefined || heals === undefined || shield === undefined || shield <= 0) return 0;
    return Math.min(shield, Math.max(0, current + heals + shield - max));
}

function setOverflowAlpha(bar: AlphaRegion, clamped: boolean | SecretValue<boolean>): void {
    const readable = reveal(clamped);
    if (readable !== undefined) {
        bar.SetAlpha(readable ? 1 : 0);
        return;
    }
    if (bar.SetAlphaFromBoolean !== undefined) {
        const [applied] = protectNative(bar.SetAlphaFromBoolean, bar, clamped, 1, 0);
        if (applied) return;
    }
    bar.SetAlpha(0);
}

function replaceMask(texture: Texture, previous: Mask | undefined, next: Mask | undefined): Mask | undefined {
    if (previous === next) return previous;
    if (previous !== undefined) {
        const [removed] = protectNative(texture.RemoveMaskTexture, texture, previous);
        if (!removed) return previous;
    }
    if (next === undefined) return undefined;
    const [added] = protectNative(texture.AddMaskTexture, texture, next);
    return added ? next : undefined;
}

function initialize(
    this: void, clip: Clip, health: StatusBar, options: HealPredictionOptions, allocatedBars: OwnedArray<StatusBar>,
): Result<HealPrediction> {
    const healthFill = health.GetStatusBarTexture();
    if (healthFill === undefined) return fail("Heal prediction requires a health bar texture");
    const level = reveal(health.GetFrameLevel());
    if (level === undefined) return fail("Health bar frame level is unreadable");
    const healthLevel = level;

    const interpolations = options.instant ? undefined : api.Enum?.StatusBarInterpolation;
    const interpolation = interpolations?.ExponentialEaseOut;
    const look = options.look;

    function createOverlay(anchor: FrameParent, reverse: boolean, color: Color, style?: HealPredictionStyle): Overlay {
        const bar = createFrame("StatusBar", undefined, clip);
        allocatedBars.push(bar);
        bar.SetFrameLevel(healthLevel + (reverse ? 2 : 1));
        const sublevel = options.sublevel === undefined ? undefined : options.sublevel + (reverse ? 1 : 0);
        const fill = bar.CreateTexture(undefined, "ARTWORK", undefined, sublevel);
        const mask = options.mask?.(bar);
        // The client needs the initial mask before it takes ownership of the fill.
        if (mask !== undefined) fill.AddMaskTexture(mask);
        const overlay: Overlay = { bar, fill, mask };
        paint(overlay, color, style);
        bar.SetStatusBarTexture(fill);
        bar.SetMinMaxValues(0, 1);
        bar.SetValue(0);
        if (reverse) {
            bar.SetReverseFill(true);
            bar.SetPoint("TOPRIGHT", anchor, "TOPRIGHT");
            bar.SetPoint("BOTTOMRIGHT", anchor, "BOTTOMRIGHT");
        } else {
            bar.SetPoint("TOPLEFT", anchor, "TOPRIGHT");
            bar.SetPoint("BOTTOMLEFT", anchor, "BOTTOMRIGHT");
        }
        return overlay;
    }

    const incoming = createOverlay(healthFill, false, incomingColor, look?.incoming);
    const absorb = createOverlay(incoming.fill, false, absorbColor, look?.absorb);
    const healAbsorb = createOverlay(healthFill, true, healAbsorbColor, look?.healAbsorb);
    const over = createOverlay(health, true, absorbColor, look?.absorb);
    const overlays = [incoming, absorb, healAbsorb, over];

    const edge = over.bar.CreateTexture(undefined, "OVERLAY");
    edge.Hide();
    edge.SetTexture(white);
    edge.SetVertexColor(1, 1, 1, 0.9);
    edge.SetPoint("TOPRIGHT", health, "TOPRIGHT");
    edge.SetPoint("BOTTOMRIGHT", health, "BOTTOMRIGHT");
    edge.SetWidth(2);
    if (over.mask !== undefined) edge.AddMaskTexture(over.mask);
    let edgeMask = over.mask;

    function syncWidth(this: void, value: Amount): void {
        const width = reveal(value);
        if (width === undefined || width <= 0) return;
        for (const overlay of overlays) overlay.bar.SetWidth(width);
    }

    const calculate = api.UnitGetDetailedHealPrediction;
    function createCalculators(this: void) {
        const makeCalculator = api.CreateUnitHealPredictionCalculator;
        const modes = api.Enum?.UnitDamageAbsorbClampMode;
        if (!calculate || !makeCalculator || !modes) return undefined;
        const fits = makeCalculator();
        const all = makeCalculator();
        fits.SetDamageAbsorbClampMode(modes.MissingHealth);
        all.SetDamageAbsorbClampMode(modes.MaximumHealth);
        return { fits, all };
    }
    const [hasCalculators, created] = protectNative(createCalculators);
    const calculators = hasCalculators ? created : undefined;

    let cachedMax: number | undefined = 1;
    let liveRange = false;
    let cleared = true;

    function setMaximum(value: Amount): boolean {
        const readable = reveal(value);
        if (readable !== undefined && readable === cachedMax) return true;
        let applied = true;
        for (const { bar } of overlays) {
            const [success] = protectNative(bar.SetMinMaxValues, bar, 0, value);
            if (!success) applied = false;
        }
        cachedMax = applied ? readable : undefined;
        return applied;
    }

    function setValue(bar: StatusBar, value: Amount): void {
        const [applied] = protectNative(bar.SetValue, bar, value, interpolation);
        if (!applied) bar.SetValue(0);
    }

    function updateDetailed(unit: string): boolean {
        if (calculators === undefined) return false;
        const { fits, all } = calculators;
        const [fitsUpdated] = protectNative(calculate, unit, "player", fits);
        if (!fitsUpdated) return false;
        const [allUpdated] = protectNative(calculate, unit, "player", all);
        if (!allUpdated) return false;
        // These native returns can contain restricted health data.
        const [fitsRead, fit, clamped] = protectNative(fits.GetDamageAbsorbs, fits);
        if (!fitsRead) return false;
        const [allRead, shield] = protectNative(all.GetDamageAbsorbs, all);
        if (!allRead) return false;
        setValue(absorb.bar, fit);
        setValue(over.bar, shield);
        setOverflowAlpha(over.bar, clamped);
        edge.Show();
        return true;
    }

    function Update(this: void, unit: string, withMax = true): void {
        cleared = false;
        const refreshRange = withMax || !liveRange;
        let maximum: Amount = 0;
        if (refreshRange) {
            maximum = api.UnitHealthMax(unit);
            liveRange = setMaximum(maximum);
        }

        const incomingValue = api.UnitGetIncomingHeals?.(unit);
        const healAbsorbValue = api.UnitGetTotalHealAbsorbs?.(unit);
        const heals = hasAmount(incomingValue) ? incomingValue : 0;
        setValue(incoming.bar, heals);
        setValue(healAbsorb.bar, hasAmount(healAbsorbValue) ? healAbsorbValue : 0);
        if (updateDetailed(unit)) return;

        const absorbValue = api.UnitGetTotalAbsorbs?.(unit);
        const shield = hasAmount(absorbValue) ? absorbValue : 0;
        setValue(absorb.bar, shield);
        if (!refreshRange) maximum = api.UnitHealthMax(unit);
        const overflow = readableOverflow(unit, maximum, heals, shield);
        setValue(over.bar, overflow);
        over.bar.SetAlpha(1);
        edge.SetShown(overflow > 0);
    }

    function SetSample(this: void, heals = 0, shield = 0, healingAbsorb = 0, overflow = 0): void {
        cleared = false;
        liveRange = false;
        setMaximum(1);
        incoming.bar.SetValue(heals);
        absorb.bar.SetValue(shield);
        healAbsorb.bar.SetValue(healingAbsorb);
        over.bar.SetValue(overflow);
        over.bar.SetAlpha(1);
        edge.SetShown(overflow > 0);
    }

    function Clear(this: void): void {
        if (cleared) return;
        SetSample();
        cleared = true;
    }

    function SetLook(this: void, next: HealPredictionLook): void {
        paint(incoming, incomingColor, next.incoming);
        paint(absorb, absorbColor, next.absorb);
        paint(healAbsorb, healAbsorbColor, next.healAbsorb);
        paint(over, absorbColor, next.absorb);
    }

    function SetShape(this: void, mask?: Mask): void {
        for (const overlay of overlays) {
            overlay.mask = replaceMask(overlay.fill, overlay.mask, mask);
        }
        edgeMask = replaceMask(edge, edgeMask, mask);
    }

    syncWidth(health.GetWidth());
    let onSizeChanged: typeof syncWidth | undefined;
    health.HookScript("OnSizeChanged", (_health, width) => onSizeChanged?.(width));
    clip.SetClipsChildren(true);
    onSizeChanged = syncWidth;

    return ok({
        incoming: incoming.bar,
        absorb: absorb.bar,
        healAbsorb: healAbsorb.bar,
        over: over.bar,
        overEdge: edge,
        Update, SetSample, Clear, SetLook, SetShape,
    });
}

/** Attach prediction overlays to a clipping frame that covers an initialized health bar. */
export function createHealPrediction(clip: Clip, health: StatusBar, options: HealPredictionOptions = {}): Result<HealPrediction> {
    const allocatedBars = ownedArray<StatusBar>();
    const [success, prediction] = protectNative(initialize, clip, health, options, allocatedBars);
    if (success) return prediction;
    for (const bar of allocatedBars) protectNative(bar.Hide, bar);
    return fail("The client could not create heal prediction");
}
