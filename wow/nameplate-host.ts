import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { isProtectedRegion, isUnprotectedRegion } from "./frame-access";
import type { FrameEventSource } from "./frame-events";
import type { FontString, Frame, Texture } from "./frames";
import { api, isSecret, reveal } from "./native";
import { anchorNativeRegion } from "./native-placement";
import { protect } from "./protect";
import { attachNameplateVisual, isNameplateVisualAvailable, reparentFrame } from "./reparent-frame";

export type PaintRegion = Pick<Frame, "GetAlpha" | "SetAlpha">;
export type StockAnimation = { IsPlaying(this: object): boolean; Play(this: object): void; Stop(this: object): void };
export type StockPlate = Frame & FrameEventSource & {
    readonly unit?: string;
    readonly HealthBarsContainer?: Frame & { readonly healthBar?: Frame };
    readonly CastBarsContainer?: Frame & { readonly castBar?: Frame };
    readonly castBar?: Frame;
    readonly WidgetContainer?: Frame;
    readonly SoftTargetFrame?: Frame;
    readonly name?: FontString;
    readonly RaidTargetFrame?: Frame;
    readonly LevelFrame?: Frame;
    readonly PlayerLevelDiffFrame?: Frame;
    readonly ClassificationFrame?: Frame;
    readonly AurasFrame?: Frame & {
        ShouldBeShown?(this: object): boolean;
        readonly BuffListFrame?: Frame;
        readonly DebuffListFrame?: Frame;
        readonly CrowdControlListFrame?: Frame;
        readonly LossOfControlFrame?: Frame;
    };
    readonly aggroHighlightBase?: PaintRegion;
    readonly aggroHighlightAdditive?: PaintRegion;
    readonly aggroFlash?: PaintRegion;
    readonly AggroHighlightFadeInAnim?: StockAnimation;
    readonly AggroHighlightFadeOutAnim?: StockAnimation;
    readonly AggroHighlightScrollAnim?: StockAnimation;
    readonly LoseAggroAnim?: StockAnimation;
    readonly selectionHighlight?: Texture;
};
type PlateBase = Frame & {
    readonly UnitFrame?: StockPlate;
    GetUnit?(this: object): string | undefined;
    SetStackingBoundsFrame?(this: object, frame: Frame): void;
};

export interface NativeNameplate {
    readonly unit: string;
    readonly base: PlateBase;
    readonly stock: StockPlate;
    readonly health?: Frame;
    readonly bar?: Frame;
    readonly name?: FontString;
}

/** Compare the physical carrier and the stock frame currently assigned to it. */
export function sameNameplateHost(this: void, first: NativeNameplate, second: NativeNameplate): boolean {
    return first.base === second.base && first.stock === second.stock;
}

/** Enumerate native nameplate units whose carrier can be confirmed. */
export function nameplateTokens(this: void) {
    const units = ownedArray<string>();
    const read = protect(() => reveal(api.C_NamePlate.GetNamePlates(false)));
    if (!read.ok || read.value === undefined) return units;
    for (const raw of read.value as unknown as OwnedReadonlyArray<PlateBase>) {
        const unit = protect(() => {
            const base = reveal(raw);
            if (base === undefined) return;
            const owner = base.GetUnit?.();
            if (!isSecret(owner)) return reveal(owner);
            const fallback = reveal(reveal(base.UnitFrame)?.unit);
            if (fallback !== undefined && reveal(api.C_NamePlate.GetNamePlateForUnit(fallback, false)) === base) return fallback;
        });
        if (unit.ok && typeof unit.value === "string") units.push(unit.value);
    }
    return units;
}

const missingHost = fail("No native nameplate host");

/** Check the client mapping without requiring a fully initialized UnitFrame. */
export function hasNativeNameplate(this: void, unit: string): boolean | undefined {
    const mapped = protect(() => {
        const base = api.C_NamePlate.GetNamePlateForUnit(unit, false);
        return isSecret(base) ? undefined : base !== undefined;
    });
    return mapped.ok ? mapped.value : undefined;
}

function excludedHost(reason: string) {
    return { ...fail(reason), excluded: true } as const;
}

/** Read the carrier, its current stock UnitFrame, and the stock anchors for a unit. */
export function nameplateHost(this: void, token: string): Result<NativeNameplate> & { readonly excluded?: true } {
    const read = protect(() => {
        const base = reveal(api.C_NamePlate.GetNamePlateForUnit(token, false)) as PlateBase | undefined;
        if (base === undefined) return missingHost;
        const forbidden = reveal(base.IsForbidden());
        if (forbidden === true) return excludedHost("Native nameplate host is forbidden");
        if (forbidden === undefined) return fail("Native nameplate access is unreadable");
        const baseUnit = base.GetUnit?.();
        const carrierUnit = reveal(baseUnit);
        if (carrierUnit === undefined && !isSecret(baseUnit)) return fail("Native host has no matching unit token");
        const stock = reveal(base.UnitFrame);
        if (stock === undefined) return fail("Blizzard UnitFrame is unavailable");
        const stockForbidden = reveal(stock.IsForbidden());
        if (stockForbidden === true) return excludedHost("Blizzard UnitFrame is forbidden");
        if (stockForbidden === undefined) return fail("Blizzard UnitFrame access is unreadable");
        const rawStockUnit = stock.unit;
        if (isSecret(rawStockUnit)) return fail("Blizzard UnitFrame unit is unreadable");
        const stockUnit = reveal(rawStockUnit);
        const unit = carrierUnit ?? stockUnit;
        const alias = token === "target" || token === "focus";
        if (unit === undefined || (!alias && unit !== token)) return fail("Native host has no matching unit token");
        if (stockUnit !== unit) return fail("Blizzard UnitFrame has a different owner");
        if (carrierUnit === undefined && alias && reveal(api.C_NamePlate.GetNamePlateForUnit(unit, false)) !== base) {
            return fail("Alias and unit token do not confirm the same native host");
        }
        const widgets = reveal(api.UnitNameplateShowsWidgetsOnly(unit));
        const gameObject = reveal(api.UnitIsGameObject(unit));
        if (widgets === true) return excludedHost("Widgets-only nameplate");
        if (gameObject === true) return excludedHost("Game-object nameplate");
        if (widgets === undefined) return fail("Widgets-only status is unreadable");
        if (gameObject === undefined) return fail("Game-object status is unreadable");
        const health = reveal(stock.HealthBarsContainer);
        const name = reveal(stock.name);
        const bar = reveal(health?.healthBar);
        if (!isUnprotectedRegion(stock)) return fail(isProtectedRegion(stock)
            ? "Blizzard UnitFrame is protected" : "Blizzard UnitFrame protection is unreadable");
        return ok({ unit, base, stock, health, name, bar });
    });
    return read.ok ? read.value : read;
}

export interface NativeNameplateVisibility {
    readonly visualShown?: boolean;
    readonly visualVisible?: boolean;
    readonly rootAlpha?: number;
    readonly healthAlpha?: number;
    readonly nameAlpha?: number;
}

function readAlpha(region?: PaintRegion): number | undefined {
    const alpha = reveal(region?.GetAlpha());
    return typeof alpha === "number" ? alpha : undefined;
}

/** Read the visible surface and stock opacity without exposing native region access to consumers. */
export function readNameplateVisibility(this: void, host: NativeNameplate, visual?: Frame): Result<NativeNameplateVisibility> {
    return protect(() => ({
        visualShown: reveal(visual?.IsShown()),
        visualVisible: reveal(visual?.IsVisible()),
        rootAlpha: readAlpha(host.stock),
        healthAlpha: readAlpha(host.health),
        nameAlpha: readAlpha(host.name),
    }));
}

/** Read whether the current stock cast region is shown. */
export function isStockNameplateCastShown(this: void, host: NativeNameplate): boolean {
    const result = protect(() => {
        const stock = host.stock;
        const direct = reveal(stock.castBar);
        const bar = direct ?? reveal(reveal(stock.CastBarsContainer)?.castBar);
        return bar !== undefined && reveal(bar.IsForbidden()) === false && reveal(bar.IsShown()) === true;
    });
    return result.ok && result.value;
}

export type NameplateAttachment = "carrier" | "stock";

/** Check a mounted replacement surface before hiding the stock visual. */
export function isNameplateSurfaceVisible(this: void, frame: Frame): boolean {
    const visible = protect(() => reveal(frame.IsVisible()));
    return visible.ok && visible.value === true;
}

/** Check whether the view has yet to show a replacement surface. An unreadable state counts as shown. */
export function isNameplateSurfaceHidden(this: void, frame: Frame): boolean {
    const shown = protect(() => reveal(frame.IsShown()));
    return shown.ok && shown.value === false;
}

/** Attach an addon visual to the carrier, using the readable stock health anchor as a fallback. */
export function attachNameplate(this: void, frame: Frame, host: NativeNameplate): Result<NameplateAttachment> {
    function anchor(target: Frame): Result<void> {
        if (!isNameplateVisualAvailable(frame)) return fail("Kumi nameplate visual is inaccessible before anchoring");
        const anchored = protect(() => {
            frame.ClearAllPoints();
            anchorNativeRegion(frame, "CENTER", target, "CENTER", 0, 0);
            if (!isNameplateVisualAvailable(frame)) return fail("Kumi nameplate visual became inaccessible after anchoring");
            if (reveal(frame.IsAnchoringRestricted()) === undefined) return fail("Kumi nameplate anchoring is unreadable");
            const points = protect(() => reveal(frame.GetNumPoints()));
            return points.ok && points.value !== undefined && points.value !== 1
                ? fail("The client did not attach the Kumi nameplate") : ok(undefined);
        });
        return anchored.ok ? anchored.value : anchored;
    }

    const moved = attachNameplateVisual(frame, host.unit, host.base);
    if (moved.ok) {
        const anchored = anchor(host.base);
        if (anchored.ok) return ok("carrier");
        if (host.bar === undefined) return anchored;
    }
    if (host.bar === undefined) return moved.ok ? fail("Blizzard health anchor is unavailable") : moved;
    if (!isNameplateVisualAvailable(frame)) return fail("Kumi nameplate visual is inaccessible");
    const fallback = reparentFrame(frame, host.stock);
    if (!fallback.ok) return fallback;
    const anchored = anchor(host.bar);
    return anchored.ok ? ok("stock") : anchored;
}

/** Distinguish a confirmed owner, a different owner, and an unreadable owner. */
export function nameplateOwnership(this: void, host: NativeNameplate): boolean | undefined {
    const stockOwner = protect(() => reveal(host.stock.unit));
    if (stockOwner.ok && stockOwner.value !== undefined && stockOwner.value !== host.unit) return false;
    const read = protect(() => {
        const stock = host.base.UnitFrame;
        const unit = host.base.GetUnit?.();
        if (!isSecret(stock) && stock !== host.stock || !isSecret(unit) && unit !== undefined && unit !== host.unit) return false;
        if (isSecret(stock) || !stockOwner.ok || stockOwner.value !== host.unit) return;
        if (!isSecret(unit)) return unit === undefined ? undefined : true;
        // The readable UnitFrame owner and the client's current carrier must both agree.
        const mapped = reveal(api.C_NamePlate.GetNamePlateForUnit(host.unit, false));
        if (mapped !== undefined) return mapped === host.base;
    });
    return read.ok ? read.value : undefined;
}

/** Read a unit token from a native nameplate lifecycle event. */
export function nameplateEventUnit(this: void, value: unknown): string | undefined {
    const unit = reveal(value);
    return typeof unit === "string" && (unit === "player" || unit === "target" || unit.startsWith("nameplate")) ? unit : undefined;
}

/** Check a readable nameplate unit against a unit token such as target or focus. */
export function nameplateMatches(this: void, unit: string, other: string): boolean {
    const matches = protect(() => reveal(api.UnitIsUnit(unit, other)) === true);
    return matches.ok && matches.value;
}
