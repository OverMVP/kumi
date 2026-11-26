import { api, reveal } from "./native";

declare function error(this: void, message: string): never;
declare function setmetatable<Overrides extends object, Host extends object>(
    this: void, overrides: Overrides, meta: { __index: Host; __newindex?: (this: void) => never; __metatable?: false },
): Readonly<Omit<Host, keyof Overrides> & Overrides>;

function rejectWrite(this: void): never {
    return error("The readable WoW API is read-only");
}

const readableMethods = setmetatable({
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
