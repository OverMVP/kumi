import { ownedMap, ownedSet, type OwnedReadonlyArray, type OwnedSet } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import { readBagSlot } from "./bag-containers";
import { canWriteRegion } from "./frame-access";
import type { Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal, revealTable } from "./native";
import { protect, protectNative, protectWrite } from "./protect";

type ItemLine = string | { readonly left: string; readonly right: string };
type ItemLines = (this: void, itemId: number, stackCount?: number) => readonly ItemLine[];
type Tooltip = Frame & {
    GetPrimaryTooltipInfo?(this: object): object | undefined;
    RebuildFromTooltipInfo?(this: object): void;
    AddLine(this: object, text: string): void;
    AddDoubleLine?(this: object, left: string, right: string, lr: number, lg: number, lb: number, rr: number, rg: number, rb: number): void;
};

type Ready = (this: void) => void;

const observers = ownedMap<Frame, OwnedSet<Ready>>();
const providers = ownedSet<ItemLines>();
let installed = false;
let annotating = false;

// Resolve the hovered slot only. Item links and comparison tooltips have no bag quantity.
function hoveredCount(this: void, frame: Tooltip, id: number): number | undefined {
    const info = revealTable(rawField<object>(frame, "processingInfo")) ?? revealTable(rawField<object>(frame, "info"));
    if (reveal(rawField<string>(info, "getterName")) !== "GetBagItem") return;
    const args = revealTable(rawField<object>(info, "getterArgs"));
    const bag = reveal(rawField<number>(args, 1)), slot = reveal(rawField<number>(args, 2));
    if (typeof bag !== "number" || typeof slot !== "number") return;
    const row = readBagSlot(bag, slot);
    if (!row.ok || row.value.kind !== "item" || row.value.itemId !== id) return;
    const count = row.value.count;
    return count !== undefined && count > 0 ? count : undefined;
}

function append(this: void, frame: Tooltip, data: unknown) {
    const item = revealTable(data as object | undefined);
    const id = reveal(rawField<number>(item, "id"));
    if (typeof id !== "number" || id <= 0) return;
    const [resolved, count] = protectNative(hoveredCount, frame, id);
    for (const lines of providers) {
        const [read, result] = protectNative(lines, id, resolved ? count : undefined);
        if (!read) continue;
        protectNative(() => {
            for (const line of result as OwnedReadonlyArray<ItemLine>) {
                if (typeof line === "string") frame.AddLine(line);
                else if (frame.AddDoubleLine) frame.AddDoubleLine(line.left, line.right, 1, 1, 1, 1, 1, 1);
                else frame.AddLine(line.left + " " + line.right);
            }
        });
    }
}

// TooltipDataHandlerMixin processes item post-calls after building the rows and
// before Show measures them. Share this hook so local prices get styled as well.
function processRows(this: void, tooltip: unknown, data: unknown) {
    if (annotating || providers.size === 0 && observers.size === 0) return;
    const frame = reveal(tooltip) as Tooltip | undefined;
    if (frame === undefined) return;
    const listeners = observers.get(frame);
    const annotate = providers.size > 0 && (frame === reveal(rawField<Tooltip>(api, "GameTooltip")) ||
        frame === reveal(rawField<Tooltip>(api, "ItemRefTooltip")));
    if ((!annotate && listeners === undefined) || !canWriteRegion(frame)) return;
    annotating = true;
    if (annotate) protectNative(append, frame, data);
    if (listeners !== undefined) {
        for (const ready of listeners) protectNative(ready);
    }
    annotating = false;
}

function install(): Result<boolean> {
    if (installed) return ok(true);
    const add = reveal(api.TooltipDataProcessor?.AddTooltipPostCall);
    const itemType = reveal(api.Enum?.TooltipDataType?.Item);
    if (typeof add !== "function" || itemType === undefined) return ok(false);
    const hook = protect(() => add(itemType, processRows));
    if (!hook.ok) return hook;
    installed = true;
    return ok(true);
}

/**
 * Prepare reusable rows of this specific item tooltip before Blizzard measures them.
 * Runs after local item annotations, skips protected writes and never shows or rebuilds a tooltip.
 * Released with the scope. Returns false if the client has no item tooltip processor.
 */
export function observeItemTooltipRows(this: void, scope: RuntimeScope, frame: Frame, prepare: Ready): Result<boolean> {
    if (!scope.isActive()) return fail("Item tooltips require an active scope.");
    const hook = install();
    if (!hook.ok || !hook.value) return hook;
    const listeners = observers.get(frame) ?? ownedSet<Ready>();
    function ready(this: void) {
        if (scope.isActive()) scope.report(protectWrite(prepare));
    }
    const lifetime = scope.onDispose(() => {
        listeners.delete(ready);
        if (listeners.size === 0) observers.delete(frame);
    });
    if (!lifetime.ok) return lifetime;
    listeners.add(ready);
    observers.set(frame, listeners);
    return ok(true);
}

// Reuse Blizzard_SharedXMLGame/Tooltip/TooltipDataHandler.lua so the client
// clears and rebuilds all annotations together, including other providers.
function refreshHoveredSlot(this: void): boolean {
    const frame = reveal(rawField<Tooltip>(api, "GameTooltip"));
    if (!frame || !canWriteRegion(frame) || reveal(frame.IsShown()) !== true) return false;
    if (frame.GetPrimaryTooltipInfo === undefined || frame.RebuildFromTooltipInfo === undefined) return false;
    const info = revealTable(frame.GetPrimaryTooltipInfo());
    if (reveal(rawField<string>(info, "getterName")) !== "GetBagItem") return false;
    frame.RebuildFromTooltipInfo();
    return true;
}

/** Rebuild a visible, writable bag-slot tooltip after a contextual change, such as a modifier key.
 * Returns false when no bag annotation can be refreshed. Never opens a new tooltip. */
export function refreshBagItemTooltip(this: void): Result<boolean> {
    if (providers.size === 0 || annotating) return ok(false);
    return protect(refreshHoveredSlot);
}

/** Add local inventory annotations behind the client tooltip's item details. */
export function observeBagItemTooltip(this: void, scope: RuntimeScope, lines: ItemLines): Result<Cancel> {
    if (!scope.isActive()) return fail("Item tooltips require an active scope.");
    const hook = install();
    if (!hook.ok) return hook;
    if (!hook.value) return fail("The client's item tooltip processor is unavailable.");
    function cancel() {
        providers.delete(lines);
    }
    const lifetime = scope.onDispose(cancel);
    if (!lifetime.ok) return lifetime;
    providers.add(lines);
    return ok(() => {
        lifetime.value();
        cancel();
    });
}
