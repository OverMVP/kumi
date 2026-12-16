import type { OwnedReadonlyArray, OwnedSet } from "../src/owned-collections";
import { fail, type Failure } from "../src/result";
import type { AuraContainerGroup, AuraContainerSlot, AuraGroupSort, NativeGroupLayout } from "./aura-container";

export function validateAuraGroups(groups: OwnedReadonlyArray<AuraContainerGroup>, slots: OwnedReadonlyArray<AuraContainerSlot>,
    uniqueKeys: OwnedSet<string>): Failure | undefined {
    for (const { key, filter, maxFrameCount } of groups) {
        if (key === "" || filter === "" || !Number.isInteger(maxFrameCount) || maxFrameCount <= 0) {
            return fail("Invalid aura group");
        }
        if (uniqueKeys.has(key)) return fail("Duplicate aura group " + key);
        uniqueKeys.add(key);
    }
    for (const { key, filter } of slots) {
        if (key === "" || filter === "") return fail("Invalid aura slot");
        if (uniqueKeys.has(key)) return fail("Duplicate aura slot " + key);
        uniqueKeys.add(key);
    }
}

export function sortMethod(sortMethods: Partial<Record<AuraGroupSort, number>> | undefined, sort: AuraGroupSort): number | undefined {
    return sort === "Default" ? sortMethods?.Default ?? sortMethods?.UnitFrameDebuff : sortMethods?.[sort];
}

export function nativeGroupLayout(cellWidth: number, cellHeight: number, index: number, spacing: number, rows: number, lines: number, forceNewLine?: boolean): NativeGroupLayout {
    return { elementWidth: cellWidth, elementHeight: cellHeight, elementSpacing: spacing,
        lineSpacing: lines, groupSpacing: 0, groupLineSpacing: rows, forceNewLine, layoutIndex: index };
}
