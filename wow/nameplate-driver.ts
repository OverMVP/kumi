import type { RuntimeScope } from "../src";
import type { Frame } from "./frames";
import { rawField } from "./lua-table";
import { api, reveal } from "./native";
import { hookSecureMethod } from "./native-hooks";

type NameplateDriver = Frame & {
    OnNamePlateAdded(this: object, unit: string): void;
    OnNamePlateRemoved(this: object, unit: string): void;
    UpdateNamePlateOptions(this: object): void;
};

/** Observe the stock driver in a runtime scope. A successful add hook permits optional remove and option hooks. */
export function observeNameplateDriver(this: void, scope: RuntimeScope, added: (this: void, unit: string) => void,
    removed: (this: void, unit: string) => void, optionsChanged: (this: void) => void): boolean {
    const driver = reveal(rawField<NameplateDriver>(api, "NamePlateDriverFrame"));
    if (driver === undefined) return false;
    const early = hookSecureMethod(driver, "OnNamePlateAdded", (_driver, unit) => added(unit), scope);
    if (!early.ok) return false;
    hookSecureMethod(driver, "OnNamePlateRemoved", (_driver, unit) => removed(unit), scope);
    hookSecureMethod(driver, "UpdateNamePlateOptions", optionsChanged, scope);
    return true;
}
