import { ownedMap, ownedSet, type OwnedSet, ownedArray } from "../src/owned-collections";
import { currentScope, watch } from "../src/reactive-scope";
import { ref } from "../src/reactivity";
import { tryUseEvent, useEvent, onCleanup } from "./hooks";
import { clock } from "./clock";
import { frameTiming } from "./frame-timing";
import { api, reveal } from "./native";
import { ActionButtonState } from "./action-state";
import { devBuild } from "../src/dev-build";
import { devMark } from "./dev-mark";
import { readKeyText } from "./action-read";
import { createActionIndex } from "./action-index";
import { has, CONTENTS, COUNT, CHARGES, COOLDOWN, USABLE, CURRENT, PROC, combine, EVERYTHING } from "./action-changes";
import { createActionPainter, mirror } from "./action-slot-paint";

interface PerformanceSample {
    flushes: number;
    slots: number;
    paints: number;
    totalMs: number;
    longestMs: number;
}

/**
 * One event dispatcher for every action button. Buttons never subscribe to events: the engine marks the slots an
 * event names, reads them once per frame, and writes each changed value to the buttons showing that slot. Hidden
 * bars sleep and release their range checks.
 */

export function useActionButtons(this: void, scope = currentScope()) {
    if (scope === undefined) throw new Error("useActionButtons requires setup");
    const owner = scope;
    const shown = ownedMap<number, OwnedSet<ActionButtonState>>();
    const dirty = ownedMap<number, number>();
    const index = createActionIndex();
    const { occupied, rangeChecks, spellSlots, inventorySlots, chargeSlots, restrictedSlots, forgetCounts,
        trackSpell, retainRange, releaseRange } = index;
    const paint = createActionPainter(index);
    let allFlags = 0;
    let queued = false;
    let performance: PerformanceSample | undefined;

    function create(this: void): ActionButtonState {
        return new ActionButtonState();
    }

    function paintSlot(slot: number, states: OwnedSet<ActionButtonState>, flags: number) {
        if (devBuild) {
            if (performance !== undefined) {
                performance.slots++;
                performance.paints += states.size;
            }
        }
        let source: ActionButtonState | undefined;
        for (const state of states) {
            if (source === undefined) {
                paint(state, slot, states, flags);
                source = state;
            } else mirror(state, source, flags);
        }
    }

    function flush(this: void) {
        queued = false;
        let started = 0;
        if (devBuild) {
            if (performance !== undefined) started = frameTiming.nowMs();
        }
        // A cooldown, usability and state broadcast can all land in one frame.
        // Merge broadcasts once, then walk visible slots once, including local dirties.
        const broadcast = allFlags;
        if (devBuild) devMark("actions", "broadcast flags / dirty slots", broadcast, dirty.size);
        allFlags = 0;
        if (has(broadcast, CONTENTS)) {
            for (const [slot, states] of shown) {
                const extra = dirty.get(slot);
                paintSlot(slot, states, extra === undefined ? broadcast : combine(broadcast, extra));
            }
        } else {
            // Local slot replacements may add/remove occupied entries. Apply those before iteration.
            for (const [slot, flags] of dirty) {
                const states = shown.get(slot);
                if (states !== undefined) paintSlot(slot, states, combine(broadcast, flags));
            }
            if (broadcast !== 0) {
                for (const [slot, states] of occupied) {
                    if (!dirty.has(slot)) paintSlot(slot, states, broadcast);
                }
            }
        }
        dirty.clear();
        if (devBuild) {
            if (performance !== undefined) {
                const sample = performance;
                const elapsed = Math.max(0, frameTiming.nowMs() - started);
                sample.flushes++;
                sample.totalMs += elapsed;
                sample.longestMs = Math.max(sample.longestMs, elapsed);
            }
        }
    }

    function samplePerformance(
        this: void,
        seconds: number,
        report: (
            this: void,
            sample: Readonly<PerformanceSample>,
            elapsedSeconds: number,
            activeSlots: number,
            rangedSlots: number,
        ) => void,
    ): boolean {
        if (devBuild) {
            if (performance !== undefined || !owner.isActive()) return false;
            const sample = { flushes: 0, slots: 0, paints: 0, totalMs: 0, longestMs: 0 };
            const started = api.GetTime();
            const cancel = clock(seconds, () => {
                performance = undefined;
                if (cleanup.ok) cleanup.value();
                report(sample, api.GetTime() - started, shown.size, rangeChecks.size);
            });
            const cleanup = owner.onDispose(() => {
                cancel();
                performance = undefined;
            });
            if (!cleanup.ok) {
                cancel();
                return false;
            }
            performance = sample;
            return true;
        } else return false;
    }

    function queueFlush() {
        if (queued) return;
        queued = true;
        owner.nextTick(flush, "Next tick / action slots");
    }

    function mark(slot: number, flags: number) {
        if (!shown.has(slot)) return;
        const previous = dirty.get(slot) ?? 0;
        const next = combine(previous, flags);
        if (previous === next) return;
        dirty.set(slot, next);
        queueFlush();
    }

    function markAll(flags: number) {
        if (shown.size === 0) return;
        allFlags = combine(allFlags, flags);
        queueFlush();
    }

    function markSpell(spell: number | undefined, flags: number) {
        const slots = spell === undefined ? undefined : spellSlots.get(spell);
        if (slots === undefined) return;
        for (const slot of slots) mark(slot, flags);
    }

    function leave(state: ActionButtonState) {
        const slot = state.slot;
        if (slot === undefined || state.dormant) return;
        const states = shown.get(slot);
        states?.delete(state);
        if (states !== undefined && states.size === 0) {
            shown.delete(slot);
            occupied.delete(slot);
            forgetCounts(slot);
            dirty.delete(slot);
            trackSpell(slot, state.spell, undefined);
        }
        state.spell = undefined;
        releaseRange(slot);
    }

    function enter(state: ActionButtonState) {
        const slot = state.slot;
        if (slot === undefined || state.dormant) return;
        let states = shown.get(slot);
        if (states === undefined) {
            states = ownedSet<ActionButtonState>();
            shown.set(slot, states);
        }
        states.add(state);
        retainRange(slot);
        // A new slot paints at once so a page change never shows the previous page's icon for a frame.
        paint(state, slot, states, EVERYTHING);
    }

    /** Point a button at another slot, or none. */
    function assign(this: void, state: ActionButtonState, slot: number | undefined) {
        if (state.slot === slot) return;
        leave(state);
        state.slot = slot;
        if (slot === undefined) state.clear();
        enter(state);
    }

    /** A hidden bar's buttons stop updating and release their range checks until the bar shows again. */
    function setDormant(this: void, state: ActionButtonState, dormant: boolean) {
        if (state.dormant === dormant) return;
        if (dormant) leave(state);
        state.dormant = dormant;
        if (!dormant) enter(state);
    }

    function release(this: void, state: ActionButtonState) {
        leave(state);
        state.slot = undefined;
        state.dormant = true;
    }

    useEvent("ACTIONBAR_SLOT_CHANGED", (slot) => {
        if (slot > 0) mark(slot, EVERYTHING);
        else markAll(EVERYTHING);
    });
    useEvent("ACTIONBAR_UPDATE_COOLDOWN", () => {
        markAll(COOLDOWN);
    });
    useEvent("SPELL_UPDATE_COOLDOWN", (spell) => {
        if (spell === undefined) markAll(COOLDOWN);
        else markSpell(spell, COOLDOWN);
    });
    // Stacks can change independently of charges, including on an override spell.
    tryUseEvent("SPELL_UPDATE_USES", (spell, base) => {
        markSpell(spell, COUNT);
        markSpell(base, COUNT);
    });
    useEvent("SPELL_UPDATE_CHARGES", () => {
        for (const slot of chargeSlots) mark(slot, COUNT + COOLDOWN + CHARGES);
    });
    // A talent or spellbook change can give an ordinary spell its first charge.
    useEvent("SPELLS_CHANGED", () => {
        markAll(CONTENTS + COOLDOWN);
    });
    useEvent("ACTIONBAR_UPDATE_STATE", () => {
        markAll(CURRENT);
    });
    useEvent("ACTION_USABLE_CHANGED", (changes) => {
        const list = reveal(changes);
        if (list === undefined) {
            markAll(USABLE);
            return;
        }
        for (const change of ownedArray(list)) {
            const slot = reveal(change.slot);
            if (slot === undefined) {
                markAll(USABLE);
                return;
            }
            const states = shown.get(slot);
            if (states === undefined) continue;
            for (const state of states) {
                if (state.hasAction())
                    state.setUsability(reveal(change.usable) !== false, reveal(change.noMana) === true);
            }
        }
    });
    // Power and target changes arrive here without a payload on clients that do not send ACTION_USABLE_CHANGED.
    useEvent("ACTIONBAR_UPDATE_USABLE", () => {
        markAll(USABLE);
    });
    useEvent("ACTION_RANGE_CHECK_UPDATE", (slot, inRange, checksRange) => {
        const states = shown.get(slot);
        if (states === undefined) return;
        for (const state of states) {
            if (state.hasAction()) state.inRange.value = checksRange ? inRange : undefined;
        }
    });
    useEvent("SPELL_ACTIVATION_OVERLAY_GLOW_SHOW", (spell) => {
        markSpell(spell, PROC);
    });
    useEvent("SPELL_ACTIVATION_OVERLAY_GLOW_HIDE", (spell) => {
        markSpell(spell, PROC);
    });
    useEvent("SPELL_UPDATE_ICON", () => {
        markAll(CONTENTS);
    });
    useEvent("UPDATE_SHAPESHIFT_FORM", () => {
        markAll(CONTENTS + USABLE);
    });
    function updateInventory(this: void) {
        for (const slot of inventorySlots) mark(slot, COUNT);
    }
    function updateCounts(this: void) {
        updateInventory();
        for (const slot of chargeSlots) mark(slot, COUNT);
    }
    useEvent("BAG_UPDATE_DELAYED", updateInventory);
    useEvent("UNIT_INVENTORY_CHANGED", (unit) => {
        if (unit === "player") updateInventory();
    });
    useEvent("PLAYER_REGEN_DISABLED", updateCounts);
    useEvent("PLAYER_REGEN_ENABLED", () => {
        updateCounts();
        for (const [slot, flags] of restrictedSlots) mark(slot, flags);
    });
    useEvent("PLAYER_EQUIPMENT_CHANGED", () => {
        markAll(CURRENT);
    });
    useEvent("START_AUTOREPEAT_SPELL", () => {
        markAll(CURRENT);
    });
    useEvent("STOP_AUTOREPEAT_SPELL", () => {
        markAll(CURRENT);
    });
    useEvent("PLAYER_ENTER_COMBAT", () => {
        markAll(CURRENT);
    });
    useEvent("PLAYER_LEAVE_COMBAT", () => {
        markAll(CURRENT);
    });
    useEvent("PLAYER_ENTERING_WORLD", () => {
        markAll(EVERYTHING);
    });

    function useSlot(
        this: void,
        slot: (this: void) => number | undefined,
        asleep: (this: void) => boolean = () => false,
    ): ActionButtonState {
        const state = create();
        watch(
            slot,
            (next) => {
                assign(state, next);
            },
            { immediate: true },
        );
        watch(
            asleep,
            (dormant) => {
                setDormant(state, dormant);
            },
            { immediate: true },
        );
        onCleanup(() => {
            release(state);
        });
        return state;
    }
    return { useSlot, samplePerformance };
}

export function useActionKeyText(this: void) {
    const revision = ref(0);
    const cache = ownedMap<string, string>();
    useEvent("UPDATE_BINDINGS", () => {
        cache.clear();
        revision.value++;
    });
    function keyText(this: void, command: string | undefined): string {
        if (command === undefined) return "";
        void revision.value;
        const previous = cache.get(command);
        if (previous !== undefined) return previous;
        const read = api.GetBindingKey;
        if (read === undefined) return "";
        const [raw] = read(command);
        const key = reveal(raw);
        const text = typeof key === "string" && key !== "" ? readKeyText(key) : "";
        cache.set(command, text);
        return text;
    }
    return { keyText };
}
