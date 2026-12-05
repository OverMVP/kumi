import type { RuntimeScope } from "../src/runtime";
import { isFiniteNumber } from "../utils";
import { rawField } from "./lua-table";
import { api, isSecret, reveal, revealTable } from "./native";
import { hookSecureFunction } from "./native-hooks";

export interface TaxiSelection {
    readonly destination?: string;
    readonly routeKey?: string;
}

export function readOnTaxi(this: void): boolean | undefined {
    return reveal(api.UnitOnTaxi("player"));
}

function routeKey(slot: number): string | undefined {
    const map = reveal(api.GetTaxiMapID?.());
    const hops = reveal(api.GetNumRoutes?.(slot));
    const nodeSlot = api.TaxiGetNodeSlot;
    if (map === undefined || !isFiniteNumber(hops) || hops < 1 || hops > 64 || nodeSlot === undefined) return undefined;
    const nodes = revealTable(api.C_TaxiMap?.GetAllTaxiNodes?.(map));
    if (nodes === undefined) return undefined;
    const idBySlot: Record<number, number | undefined> = {};
    for (let index = 1; index <= 1024; index += 1) {
        const node = revealTable(rawField<object>(nodes, index));
        if (node === undefined) break;
        const nodeID = reveal(rawField<number>(node, "nodeID"));
        const slotIndex = reveal(rawField<number>(node, "slotIndex"));
        if (isFiniteNumber(nodeID) && isFiniteNumber(slotIndex)) idBySlot[slotIndex] = nodeID;
    }
    const source = reveal(nodeSlot(slot, 1, true));
    const origin = source === undefined ? undefined : idBySlot[source];
    if (origin === undefined) return undefined;
    const route = [String(map), String(origin)];
    for (let hop = 1; hop <= hops; hop += 1) {
        const next = reveal(nodeSlot(slot, hop, false));
        const id = next === undefined ? undefined : idBySlot[next];
        if (id === undefined) return undefined;
        route.push(String(id));
    }
    return route.join(":");
}

/** Observe a player-chosen flight path. A selection does not imply takeoff. */
export function watchTaxiSelection(this: void, scope: RuntimeScope, selected: (this: void, selection: TaxiSelection) => void,
    enabled?: (this: void) => boolean) {
    return hookSecureFunction("TakeTaxiNode", slot => {
        if (enabled?.() === false || isSecret(slot) || !isFiniteNumber(slot) || slot < 1 || Math.floor(slot) !== slot) return;
        selected({ destination: reveal(api.TaxiNodeName?.(slot)), routeKey: routeKey(slot) });
    }, scope);
}

/** Stop treating the intended destination as confirmed after an early landing request. */
export function watchTaxiEarlyLanding(this: void, scope: RuntimeScope, requested: (this: void) => void) {
    return hookSecureFunction("TaxiRequestEarlyLanding", requested, scope);
}
