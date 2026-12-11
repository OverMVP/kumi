import type { Texture } from "./frames";
import { api, isSecret, type SecretValue } from "./native";
import { protect } from "./protect";

export type RaidMarkerIndex = number | SecretValue<number>;

export const raidMarkerTexture = "Interface\\TargetingFrame\\UI-RaidTargetingIcons";
const sheetSize = 4;

export function readRaidMarker(this: void, unit: string): RaidMarkerIndex | undefined {
    const marker = protect(() => api.GetRaidTargetIndex(unit));
    return marker.ok ? marker.value : undefined;
}

export function hasRaidMarker(this: void, marker: RaidMarkerIndex | undefined): marker is RaidMarkerIndex {
    return isSecret(marker) || (typeof marker === "number" && marker >= 1 && marker <= 8);
}

export function paintRaidMarker(this: void, icon: Texture, marker: RaidMarkerIndex | undefined) {
    if (!hasRaidMarker(marker)) {
        icon.Hide();
        return;
    }
    // The native setter can use a secret cell index without exposing it to Lua.
    const applied = protect(() => icon.SetSpriteSheetCell(marker, sheetSize, sheetSize));
    icon.SetShown(applied.ok);
}
