import { api, reveal } from "./native";
import { readSpellCooldown } from "./spell-cooldown";

declare function error(this: void, message: string): never;
declare function setmetatable<View extends object>(
    this: void, view: object,
    meta: { __index: (this: void, view: object, key: keyof View) => unknown; __newindex: (this: void) => never; __metatable: false },
): View;
declare function setmetatable<Overrides extends object, Host extends object>(
    this: void, overrides: Overrides, meta: { __index: Host; __newindex?: (this: void) => never; __metatable?: false },
): Readonly<Omit<Host, keyof Overrides> & Overrides>;

function rejectWrite(this: void): never {
    return error("The readable WoW API is read-only");
}

type ReadableSpellApi = Readonly<Omit<typeof api.C_Spell, "GetSpellCooldown"> & {
    GetSpellCooldown: typeof readSpellCooldown;
}>;

function readSpellMember(this: void, _view: object, key: keyof typeof api.C_Spell) {
    if (key === "GetSpellCooldown") return readSpellCooldown;
    return api.C_Spell[key];
}

const readableSpellApi = setmetatable<ReadableSpellApi>({}, {
    __index: readSpellMember,
    __newindex: rejectWrite,
    __metatable: false,
});

const readableMethods = setmetatable({
    C_Spell: readableSpellApi,
    UnitGUID(this: void, ...args: Parameters<typeof api.UnitGUID>) {
        return reveal(api.UnitGUID(...args));
    },
    UnitIsUnit(this: void, ...args: Parameters<typeof api.UnitIsUnit>) {
        return reveal(api.UnitIsUnit(...args));
    },
    UnitThreatSituation(this: void, ...args: Parameters<typeof api.UnitThreatSituation>) {
        return reveal(api.UnitThreatSituation(...args));
    },
    UnitGroupRolesAssigned(this: void, ...args: Parameters<typeof api.UnitGroupRolesAssigned>) {
        return reveal(api.UnitGroupRolesAssigned?.(...args));
    },
    UnitInRaid(this: void, ...args: Parameters<typeof api.UnitInRaid>) {
        return reveal(api.UnitInRaid?.(...args));
    },
    UnitIsAFK(this: void, ...args: Parameters<typeof api.UnitIsAFK>) {
        return reveal(api.UnitIsAFK?.(...args));
    },
    UnitPhaseReason(this: void, ...args: Parameters<typeof api.UnitPhaseReason>) {
        return reveal(api.UnitPhaseReason?.(...args));
    },
    UnitSex(this: void, ...args: Parameters<typeof api.UnitSex>) {
        return reveal(api.UnitSex?.(...args));
    },
    UnitSpellTargetClass(this: void, ...args: Parameters<typeof api.UnitSpellTargetClass>) {
        return reveal(api.UnitSpellTargetClass?.(...args));
    },
    UnitHealth(this: void, ...args: Parameters<typeof api.UnitHealth>) {
        return reveal(api.UnitHealth(...args));
    },
    UnitHealthMax(this: void, ...args: Parameters<typeof api.UnitHealthMax>) {
        return reveal(api.UnitHealthMax(...args));
    },
    UnitPower(this: void, ...args: Parameters<typeof api.UnitPower>) {
        return reveal(api.UnitPower(...args));
    },
    UnitPowerMax(this: void, ...args: Parameters<typeof api.UnitPowerMax>) {
        return reveal(api.UnitPowerMax(...args));
    },
}, { __index: api });

/** A read-only view of the WoW API with guarded reads for migrated operations. */
export const readableApi = setmetatable({}, {
    __index: readableMethods,
    __newindex: rejectWrite,
    __metatable: false,
});
