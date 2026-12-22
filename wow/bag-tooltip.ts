import { ownedSet, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import { readBagSlot } from "./bag-containers";
import { canWriteRegion } from "./frame-access";
import type { Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal, revealTable } from "./native";
import { protect, protectNative } from "./protect";

type ItemLine = string | { readonly left: string; readonly right: string };
type ItemLines = (this: void, itemId: number, stackCount?: number) => readonly ItemLine[];
type Tooltip = Frame & {
    GetPrimaryTooltipInfo?(this: object): object | undefined;
    RebuildFromTooltipInfo?(this: object): void;
    AddLine(this: object, text: string): void;
    AddDoubleLine?(this: object, left: string, right: string, lr: number, lg: number, lb: number, rr: number, rg: number, rb: number): void;
};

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

function append(this: void, tooltip: unknown, data: unknown) {
    if (providers.size === 0) return;
    const frame = reveal(tooltip) as Tooltip | undefined;
    if (frame === undefined || frame !== reveal(rawField<Tooltip>(api, "GameTooltip")) &&
        frame !== reveal(rawField<Tooltip>(api, "ItemRefTooltip"))) return;
    if (!canWriteRegion(frame)) return;
    const item = revealTable(data as object | undefined);
    const id = reveal(rawField<number>(item, "id"));
    if (typeof id !== "number" || id <= 0) return;
    const [resolved, count] = protectNative(hoveredCount, frame, id);
    annotating = true;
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
    annotating = false;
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
    if (!installed) {
        const add = reveal(api.TooltipDataProcessor?.AddTooltipPostCall);
        const itemType = reveal(api.Enum?.TooltipDataType?.Item);
        if (typeof add !== "function" || itemType === undefined) return fail("The client's item tooltip processor is unavailable.");
        const hook = protect(() => add(itemType, append));
        if (!hook.ok) return hook;
        installed = true;
    }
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
