import { createPreparationQueue, ref, type Lifetime } from "@kumi/core";
import { useAuraPreparation, type AuraPreparationGroup, type Frame } from "@kumi/wow";
import { useAuraList, useAuraListProfile } from "kumi/ui";
import { withReactiveScope } from "../../src/reactive-scope";
import { createRuntime } from "../../src/runtime";
import { installAppUi } from "../../wow/app-ui";
import { createEvents, type Subscribe } from "../../wow/events";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, code: string): (this: void) => void;
declare const subscribe: Subscribe;
declare function host(this: void, id: string): Frame;
declare function combat(this: void, locked: boolean): void;
declare function InCombatLockdown(this: void): boolean;
declare function counts(this: void, containers: number, groups: number, reads: number): void;
declare function registrations(this: void): string;
declare function listeners(this: void, event: string): number;
declare function reset(this: void): void;

loadstring(`
local handlers, locked = {}, false
function InCombatLockdown() return locked end
function subscribe(_, event, handler)
    local list = handlers[event] or {}
    handlers[event] = list
    table.insert(list, handler)
    return function()
        for i, current in ipairs(list) do
            if current == handler then table.remove(list, i) break end
        end
    end
end
function listeners(event) return #(handlers[event] or {}) end
function combat(value)
    locked = value
    local event = locked and "PLAYER_REGEN_DISABLED" or "PLAYER_REGEN_ENABLED"
    for _, handler in ipairs(handlers[event]) do handler(event) end
end
AnchorUtil = { FlowDirection = { Right = 1, Down = 2 } }
local containers, groups, reads, order
function reset() containers, groups, reads, order = 0, 0, 0, "" end
function registrations() return order end
function counts(c, g, r)
    assert(c == containers and g == groups and r == reads,
        "containers, groups, reads: "..table.concat({containers,groups,reads}, ","))
end
function host(id) return { id = id } end
local function noop() end
function CreateFrame(_, _, parent)
    assert(not locked, "created during combat")
    containers = containers + 1
    return {
        SetEnabled=noop, Hide=noop, Show=noop, SetPoint=noop, ClearAllPoints=noop,
        SetSize=noop, SetFlowLayoutAnchorPoint=noop, SetFlowLayoutGrowthDirection=noop,
        SetFlowLayoutMaximumLineSize=noop, SetUnit=function(self, unit) self.unit=unit end,
        AddAuraGroup=function(_, key, filter, options)
            assert(not locked, "registered during combat")
            groups = groups + 1
            order = order..parent.id..key
            options.initializeFrame({})
        end,
        UpdateAllAuras=function(self)
            assert(self.unit and self.unit ~= "none", "an unassigned slot read live auras")
            reads = reads + 1
        end,
    }
end
reset()
`)();

function check(value: boolean, message: string) { if (!value) error(message); }
function setup<T>(owner: Lifetime, create: (this: void) => T): T {
    const result = withReactiveScope(owner, create);
    if (!result.ok) error(result.reason);
    return result.value;
}

let time = 0;
const runtime = createRuntime(() => () => {}, failure => error(failure.reason), protect, {
    driver: { start: () => () => {}, nowMs: () => time, inCombat: InCombatLockdown },
});
const root = runtime.scope();
installAppUi(runtime, root, createEvents(subscribe), {} as Parameters<typeof installAppUi>[3]);
function steps(count = 1) {
    for (let i = 0; i < count; i++) runtime.frameJobs.step();
}

let slow = false;
let plans = 0;
const input = {
    keys: ["D", "B"], baseSize: 16,
    placement: () => ({ origin: "TOPLEFT", grow: ["Right", "Down"] } as const),
    layout: () => ({ size: 16, limit: 1, perRow: 1, gap: 1 }),
    plan: () => {
        plans++;
        return { filterRevision: 0, rules: { D: { filter: "HARMFUL", enabled: true }, B: { filter: "HELPFUL", enabled: true } } };
    },
};
function initialize() { if (slow) time += 10; }
function lane(owner: Lifetime, preparation: AuraPreparationGroup, id: string, empty = false) {
    return setup(owner, () => {
        const list = useAuraList({
            ...input, preparation, initialize, unit: () => empty ? undefined : id,
            enabled: () => true, prepareEmptySlot: () => empty,
        });
        list.bind(host(id));
        return list;
    });
}

// Two distinct profiles share one capped job. A raid exit can pause it between native groups.
const raid = root.fork();
const retiring = ref(false);
const batch = setup(raid, () => {
    const preparation = useAuraPreparation({ limit: 6, prioritizeLive: false, enabled: () => !retiring.value });
    const buffs = useAuraListProfile({ ...input, preparation, template: initialize });
    const debuffs = useAuraListProfile({ ...input, preparation, template: initialize });
    for (let i = 1; i <= 40; i++) {
        const unit = "raid" + String(i);
        const list = useAuraList({ profile: i <= 20 ? buffs : debuffs, unit, enabled: () => true });
        list.bind(host(unit));
    }
    return preparation;
});
check(batch.pending() === 40 && plans === 0, "Defer native work and profile reads across all members");
check(listeners("PLAYER_REGEN_DISABLED") === 1 && listeners("PLAYER_REGEN_ENABLED") === 2, "One wake-up per preparation group");
counts(0, 0, 0);
steps();
counts(6, 0, 0);
combat(true);
steps(3);
counts(6, 0, 0);
check(runtime.frameJobs.step() === 0, "Combat must not poll the frame scheduler");
retiring.value = true;
combat(false);
steps(3);
counts(6, 0, 0);
retiring.value = false;
steps(6);
counts(36, 0, 0);
steps();
counts(40, 2, 0);
slow = true;
steps();
counts(40, 3, 0);
slow = false;
steps(36);
counts(40, 80, 40);
check(batch.pending() === 0 && plans === 2, "All raid lists share the profile reads and finish");
raid.dispose();
check(listeners("PLAYER_REGEN_ENABLED") === 1, "Group wake-up outlived its scope");

// A returning roster can attach a row while the previous grid is still retiring.
// The pause and resume can both happen before the next reactive flush.
reset();
const returning = root.fork();
const available = ref(true);
const transition = setup(returning, () => useAuraPreparation({ enabled: () => available.value }));
available.value = false;
lane(returning, transition, "R");
available.value = true;
steps(8);
check(transition.pending() === 0, "Restoring the roster in one frame must wake newly attached rows");
counts(1, 2, 1);
returning.dispose();

// A live primary registration overtakes optional groups and spare capacity.
reset();
const party = root.fork();
const group = setup(party, () => useAuraPreparation());
const spare = lane(party, group, "S", true);
lane(party, group, "A");
steps(2);
check(registrations() === "AD", "A live primary group preempts spare slots");
combat(true);
const leaving = party.fork();
lane(leaving, group, "X");
leaving.dispose();
const arriving = lane(party, group, "B");
arriving.bind(host("C"));
steps(2);
counts(1, 1, 0);
check(group.pending() === 3, "Disposing a row and changing hosts must cancel only stale requests");
combat(false);
steps(2);
check(registrations() === "ADCD", "A new primary group preempts optional work after combat");
steps(5);
counts(3, 4, 2);
check(registrations() === "ADCDABCB", "Complete live registrations before spare buttons");
spare.bind(undefined);
steps(2);
counts(3, 4, 2);
check(group.pending() === 0, "Unbinding a partly built spare cancels the continuation");
lane(party, group, "Z");
steps();
combat(true);
party.dispose();
combat(false);
steps(4);
counts(4, 4, 2);
check(group.pending() === 0, "Scope disposal cancels a paused registration");

// Existing list-level schedulers keep control when a shared profile adopts preparation.
reset();
const legacy = root.fork();
const custom = createPreparationQueue(legacy, {});
const paused = setup(legacy, () => {
    const preparation = useAuraPreparation({ enabled: () => false });
    const profile = useAuraListProfile({ ...input, preparation, template: initialize });
    const list = useAuraList({ profile, unit: "player", enabled: () => true, scheduleInitialization: custom.schedule });
    list.bind(host("L"));
    return preparation;
});
check(paused.pending() === 0 && custom.pending() === 1, "Only the custom scheduler should own the list");
steps(6);
counts(1, 2, 1);
legacy.dispose();
root.dispose();
check(listeners("PLAYER_REGEN_ENABLED") === 0, "Combat listeners must be released with the addon");
print("Aura preparation: shared raid budget, live priority, combat wake-up and disposal OK");
