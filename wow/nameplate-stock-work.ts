import { ownedArray, type OwnedArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import { canWriteRegion, isUnprotectedRegion } from "./frame-access";
import { createFrame, type Frame } from "./frames";
import { reveal } from "./native";
import type { StockPlate } from "./nameplate-host";
import { protect } from "./protect";

export interface NameplateStockWork {
    hidden?: Frame;
}

type StockLayer = "auras" | "cast";

let parking: Frame | undefined;
export interface ParkedPlateChildren {
    children?: OwnedArray<Frame>;
}

/** Leave the UnitFrame available for hit testing. Cast and aura layers have separate fallback lifetimes. */
export function parkPlateChildren(this: void, stock: StockPlate, work: ParkedPlateChildren): Result<void> {
    const moved = protect(() => {
        if (parking === undefined) {
            const holder = createFrame("Frame");
            holder.Hide();
            parking = holder;
        }
        const holder = parking;
        const children = stock.GetChildren();
        for (const raw of children) {
            const child = reveal(raw) as Frame | undefined;
            if (child === undefined || !isUnprotectedRegion(child) || child === stock.WidgetContainer || child === stock.SoftTargetFrame
                || child === stock.AurasFrame || child === stock.CastBarsContainer || child === stock.castBar) continue;
            const parked = work.children ??= ownedArray<Frame>();
            if (reveal(child.GetParent()) !== stock) continue;
            if (!parked.includes(child)) parked.push(child);
            child.SetParent(holder);
        }
    });
    return moved;
}

export function reclaimPlateChildren(this: void, stock: StockPlate, work: ParkedPlateChildren): Result<void> {
    const parked = work.children;
    if (parked === undefined) return ok(undefined);
    const restored = protect(() => {
        for (const child of parked) {
            const parent = reveal(child.GetParent());
            if (parent === undefined) return fail("Blizzard nameplate child parent is unreadable");
            if (parent !== parking) continue;
            if (!isUnprotectedRegion(child)) return fail("Blizzard nameplate child cannot be restored");
            child.SetParent(stock);
            if (reveal(child.GetParent()) !== stock) return fail("Blizzard nameplate child did not return");
        }
        work.children = undefined;
        return ok(undefined);
    });
    return restored.ok ? restored.value : restored;
}

/** Hide the common ancestor while leaving its children's native event and visibility states intact. */
export function suspendNameplateWork(this: void, stock: StockPlate, kind: StockLayer, work: NameplateStockWork): void {
    protect(() => {
        const frame = reveal(kind === "auras" ? stock.AurasFrame : stock.CastBarsContainer);
        if (frame === undefined || !isUnprotectedRegion(frame) || reveal(frame.IsShown()) !== true) return;
        if (work.hidden !== undefined && work.hidden !== frame) return;
        work.hidden = frame;
        frame.Hide();
    });
}

/** An aura owner change resets AurasFrame visibility. The cast ancestor persists across owners. */
export function restoreNameplateWork(this: void, stock: StockPlate, kind: StockLayer, work: NameplateStockWork, owned: boolean): Result<void> {
    const frame = work.hidden;
    if (frame === undefined) return ok(undefined);
    if (kind === "auras" && !owned) {
        work.hidden = undefined;
        return ok(undefined);
    }
    const restored = protect(() => {
        const auras = kind === "auras" ? reveal(stock.AurasFrame) : undefined;
        const visibility = protect(() => auras === frame ? reveal(auras.ShouldBeShown?.()) : undefined);
        const desired = visibility.ok ? visibility.value ?? true : true;
        const current = reveal(frame.IsShown());
        if (current === desired) return true;
        if (current === undefined || !canWriteRegion(frame)) return false;
        // The native cast bar's OnShow catches its clock up to the current cast.
        frame.SetShown(desired);
        return reveal(frame.IsShown()) === desired;
    });
    if (!restored.ok || !restored.value) return fail("Cannot restore Blizzard nameplate layer visibility");
    work.hidden = undefined;
    return ok(undefined);
}
