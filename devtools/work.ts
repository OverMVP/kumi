import { ownedArray, ownedMap } from "@kumi/core";
import type { WorkObserver } from "../src/dev-work";

function counters(name: string) {
    return { name, events: 0, listeners: 0, computed: 0, effects: 0, bindings: 0, applied: 0, layouts: 0, writes: 0 };
}

/** Attribute coalesced work once, to the first event that queued it. Never retain event payloads or unit tokens. */
export function createWorkTrace() {
    type Row = ReturnType<typeof counters>;
    const rows = ownedMap<string, Row>();
    for (const name of ["UNIT_HEALTH", "UNIT_POWER_UPDATE", "UNIT_AURA", "PLAYER_TARGET_CHANGED", "ACTIONBAR_UPDATE_COOLDOWN"]) {
        rows.set(name, counters(name));
    }
    const pending = ownedMap<object, Row>();
    const stack = ownedArray<Row>();
    const outside = counters("");
    let active = outside;
    const observer: WorkObserver = {
        event(name) {
            stack.push(active);
            active = rows.get(name) ?? outside;
            active.events++;
        },
        count(field, n) { active[field] += n ?? 1; },
        queue(key) {
            if (active !== outside && !pending.has(key)) pending.set(key, active);
        },
        take(key) {
            stack.push(active);
            active = pending.get(key) ?? outside;
            pending.delete(key);
        },
        cancel(key) { pending.delete(key); },
        leave() { active = stack.pop() ?? outside; },
    };
    function snapshot(this: void) {
        const lines = ownedArray<string>();
        for (const [, r] of rows) {
            if (r.events > 0) lines.push(r.name + "|" + r.events + "|" + r.listeners + "|" + r.computed + "|" + r.effects
                + "|" + r.bindings + "|" + r.applied + "|" + r.layouts + "|" + r.writes);
        }
        return lines;
    }
    return { observer, snapshot };
}
