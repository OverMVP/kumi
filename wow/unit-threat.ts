import { isFiniteNumber } from "../utils";
import { api, reveal } from "./native";
import { protect } from "./protect";

export interface UnitThreatDetails {
    readonly status?: number;
    readonly tanking?: boolean;
    readonly raw?: number;
    readonly scaled?: number;
    readonly lead?: number;
}
type MutableThreatDetails = { -readonly [Key in keyof UnitThreatDetails]: UnitThreatDetails[Key] };

function percent(value: unknown): number | undefined {
    return isFiniteNumber(value) && value >= 0 ? value : undefined;
}

export function readUnitThreatDetails(this: void, enemy: string, unit = "player"): UnitThreatDetails | undefined {
    const read = protect(() => {
        const [tanking, status, scaled, raw] = api.UnitDetailedThreatSituation(unit, enemy);
        return { status: reveal(status), tanking: reveal(tanking), raw: percent(reveal(raw)), scaled: percent(reveal(scaled)) };
    });
    let details: MutableThreatDetails | undefined = read.ok ? read.value : undefined;
    if (details?.status === undefined) {
        const fallback = protect(() => reveal(api.UnitThreatSituation(unit, enemy)));
        if (fallback.ok && fallback.value !== undefined) {
            details ??= {};
            details.status = fallback.value;
        }
    }
    let lead: number | undefined;
    if (details?.tanking === true) {
        const read = protect(() => percent(reveal(api.UnitThreatPercentageOfLead(unit, enemy))));
        lead = read.ok ? read.value : undefined;
        details.lead = lead;
    }
    return details?.status === undefined && lead === undefined && details?.raw === undefined && details?.scaled === undefined && details?.tanking !== true
        ? undefined : details;
}
