import type { ElementRef } from "../src/elements";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { watch } from "../src/reactive-scope";
import { useEvent, onCleanup } from "./hooks";
import { useUnitOwnerChange } from "./unit-owner";
import { drawUnitRangeAlpha, readUnitRange, type UnitRange } from "./unit-range";
import { readUnitThreatDetails, type UnitThreatDetails } from "./unit-threat";
import type { Frame } from "./frames";

function watchGroup(unit: string, refresh: (this: void) => void) {
    useUnitOwnerChange(unit, refresh);
    if (unit.startsWith("party") || unit.startsWith("raid")) useEvent("GROUP_ROSTER_UPDATE", refresh);
    useEvent("PLAYER_ENTERING_WORLD", refresh);
}

export function threatPercent(
    this: void,
    reading: UnitThreatDetails | undefined,
    fallback = false,
): number | undefined {
    const primary = reading?.tanking === true ? reading.lead : reading?.raw;
    const value = fallback ? (primary ?? reading?.raw ?? reading?.scaled) : primary;
    return value === undefined ? undefined : Math.round(value);
}

export interface UnitThreatSource {
    readonly status: ReadonlyRef<number | undefined>;
    readonly tanking: ReadonlyRef<boolean | undefined>;
    readonly percent: ReadonlyRef<number | undefined>;
    refresh(this: void): void;
}
export function useUnitThreat(this: void, enemy: string, unit = "player"): UnitThreatSource {
    const status = ref<number | undefined>(undefined);
    const tanking = ref<boolean | undefined>(undefined);
    const percent = ref<number | undefined>(undefined);
    function refresh(this: void) {
        const reading = readUnitThreatDetails(enemy, unit);
        status.value = reading?.status;
        tanking.value = reading?.tanking;
        percent.value = threatPercent(reading, true);
    }
    watchGroup(enemy, refresh);
    const filter = { unit: enemy };
    useEvent("UNIT_THREAT_LIST_UPDATE", refresh, filter);
    useEvent("UNIT_THREAT_SITUATION_UPDATE", refresh, { unit });
    if (unit !== enemy) useEvent("UNIT_THREAT_SITUATION_UPDATE", refresh, filter);
    refresh();
    return { status, tanking, percent, refresh };
}

/** Bind an existing group source, or let the SDK listen for one fixed token. */
export function useRangeAlpha(
    this: void,
    source: string | ReadonlyRef<UnitRange | undefined>,
    outside = 0.6,
): ElementRef<"frame"> {
    let frame: Frame | undefined;
    function refresh(this: void) {
        if (frame === undefined) return;
        drawUnitRangeAlpha(frame, typeof source === "string" ? readUnitRange(source) : source.value, outside);
    }
    if (typeof source === "string") {
        watchGroup(source, refresh);
        useEvent("UNIT_IN_RANGE_UPDATE", refresh, { unit: source });
    } else watch(() => source.value, refresh);
    onCleanup(() => {
        frame?.SetAlpha(1);
        frame = undefined;
    });
    return (next) => {
        if (frame === next) return;
        if (frame !== undefined) frame.SetAlpha(1);
        frame = next;
        refresh();
    };
}
