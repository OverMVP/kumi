import { OnEvent } from "../wow/module-events";
import type { WoWEventMap } from "../wow/contract";

export class EventFixture {
    @OnEvent("ARENA_OPPONENT_UPDATE")
    onOpponent(unit: string, reason: string) {
        return unit + reason;
    }

    @OnEvent("UNIT_AURA", { units: ["arena1", "arena2"] })
    onAura(unit: WoWEventMap["UNIT_AURA"][0]) {
        // @ts-expect-error Native event payload may contain a secret unit token.
        const readable: string = unit;
    }

    // @ts-expect-error Handler cannot narrow a possibly secret unit token to a readable string.
    @OnEvent("UNIT_AURA")
    onReadableAura(unit: string) {}

    // @ts-expect-error Event name must exist in the generated WoW event catalog.
    @OnEvent("KUMI_UNKNOWN_EVENT")
    onUnknown() {}
}
