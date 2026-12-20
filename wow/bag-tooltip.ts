import { ownedSet, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, ok, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { Cancel } from "../src/scheduler";
import { canWriteRegion } from "./frame-access";
import type { Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal, revealTable } from "./native";
import { protect, protectNative } from "./protect";

type ItemLine = string | { readonly left: string; readonly right: string };
type ItemLines = (this: void, itemId: number) => readonly ItemLine[];
type Tooltip = Frame & {
    AddLine(this: object, text: string): void;
    AddDoubleLine?(this: object, left: string, right: string, lr: number, lg: number, lb: number, rr: number, rg: number, rb: number): void;
};

const providers = ownedSet<ItemLines>();
let installed = false;

function append(this: void, tooltip: unknown, data: unknown) {
    if (providers.size === 0) return;
    const frame = reveal(tooltip) as Tooltip | undefined;
    if (frame === undefined || frame !== reveal(rawField<Tooltip>(api, "GameTooltip")) &&
        frame !== reveal(rawField<Tooltip>(api, "ItemRefTooltip"))) return;
    if (!canWriteRegion(frame)) return;
    const item = revealTable(data as object | undefined);
    const id = reveal(rawField<number>(item, "id"));
    if (typeof id !== "number" || id <= 0) return;
    for (const lines of providers) {
        const [read, result] = protectNative(lines, id);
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
