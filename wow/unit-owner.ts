import { useEvent } from "./hooks";
import { nameplateEventUnit } from "./nameplate-host";

export function isRosterUnit(token: string): boolean {
    return token.startsWith("party") || token.startsWith("raid");
}

/** Observe changes of occupant without installing a per-frame poll. */
export function useUnitOwnerChange(
    this: void,
    unit: string,
    changed: (this: void) => void,
    removed: (this: void) => void = changed,
) {
    if (isRosterUnit(unit)) {
        useEvent("GROUP_ROSTER_UPDATE", changed);
        return;
    }
    if (unit.startsWith("nameplate")) {
        useEvent("NAME_PLATE_UNIT_ADDED", (token) => {
            if (nameplateEventUnit(token) === unit) changed();
        });
        useEvent("NAME_PLATE_UNIT_REMOVED", (token) => {
            if (nameplateEventUnit(token) === unit) removed();
        });
        return;
    }
    if (unit === "target" || unit === "targettarget") {
        useEvent("PLAYER_TARGET_CHANGED", changed);
        if (unit === "targettarget") useEvent("UNIT_TARGET", changed, { unit: "target" });
    }
    if (unit === "focus" || unit === "focustarget" || unit === "focustargettarget") {
        useEvent("PLAYER_FOCUS_CHANGED", changed);
        if (unit !== "focus") useEvent("UNIT_TARGET", changed, { unit: "focus" });
    }
    if (unit === "pet") {
        const player = { unit: "player" };
        useEvent("UNIT_PET", changed, player);
        useEvent("UNIT_ENTERED_VEHICLE", changed, player);
        useEvent("UNIT_EXITED_VEHICLE", changed, player);
        useEvent("PET_UI_UPDATE", changed);
    }
    if (unit === "boss1" || unit === "boss2" || unit === "boss3" || unit === "boss4" || unit === "boss5") {
        useEvent("INSTANCE_ENCOUNTER_ENGAGE_UNIT", changed);
        useEvent("UNIT_TARGETABLE_CHANGED", changed, { unit });
    }
}
