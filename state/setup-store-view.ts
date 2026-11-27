/** @internal The native compiler lowers this accessor view to a Lua metatable. */
export interface StoreAccessor {
    readonly get: (this: void) => unknown;
    readonly set?: (this: void, value: unknown) => void;
    readonly enumerable: true;
}

export function createSetupStoreView(fields: Record<string, unknown>, accessors: Record<string, StoreAccessor>): object {
    return Object.defineProperties(fields, accessors);
}
