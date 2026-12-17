import { ref, type ReadonlyRef } from "../src/reactivity";
import type { Texture } from "./frames";
import { useEvent } from "./hooks";
import { api } from "./native";
import { protectNative } from "./protect";
import { readRaidMarker, type RaidMarkerIndex } from "./raid-marker";
import { secretSafeEquals } from "./secret-ref";
import type { UnitModel } from "./unit";
import { installPart, type UnitPart } from "./unit-parts";

/** Clear stale artwork before giving the texture to the native portrait renderer. */
export function paintUnitPortrait(this: void, unit: string | undefined, texture: Texture) {
    texture.SetColorTexture(0, 0, 0, 0);
    if (unit === undefined) return;
    const [ok] = protectNative(api.SetPortraitTexture, texture, unit, true);
    if (!ok) texture.SetColorTexture(0, 0, 0, 0);
}

function createPortrait(unit: UnitModel): UnitPart<ReadonlyRef<number>> {
    const source = ref(0);
    function refresh(this: void) {
        source.value++;
    }
    if (!unit.parts.relative) {
        useEvent(
            "UNIT_PORTRAIT_UPDATE",
            () => {
                if (unit.visible.value) refresh();
            },
            { unit: unit.token },
        );
    }
    return { source, refresh };
}

/** Revision for an externally owned portrait texture. */
export function useUnitPortrait(this: void, unit: UnitModel) {
    const parts = unit.parts;
    if (parts.portrait === undefined) parts.portrait = installPart(unit, createPortrait);
    return parts.portrait.source;
}

function createMarker(unit: UnitModel): UnitPart<ReadonlyRef<RaidMarkerIndex | undefined>> {
    const source = ref<RaidMarkerIndex | undefined>(undefined, { equals: secretSafeEquals });
    function refresh(this: void, present: boolean) {
        if (present) source.value = readRaidMarker(unit.token);
        else source.value = undefined;
    }
    function refreshVisible(this: void) {
        if (unit.visible.value) refresh(true);
    }
    useEvent("RAID_TARGET_UPDATE", refreshVisible);
    useEvent("ADDON_RESTRICTION_STATE_CHANGED", refreshVisible);
    return { source, refresh };
}

export function useUnitRaidMarker(this: void, unit: UnitModel) {
    const parts = unit.parts;
    if (parts.marker === undefined) parts.marker = installPart(unit, createMarker);
    return parts.marker.source;
}
