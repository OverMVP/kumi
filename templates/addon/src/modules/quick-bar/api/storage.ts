import type { Result } from "@kumi/core";
import { createStateStore } from "@kumi/state";
import { savedVariablesStorage } from "@kumi/wow";
import { quickBarDefaults, type BarStore } from "../model/state";

export function openQuickBarStore(): Result<BarStore> {
    return createStateStore(quickBarDefaults, savedVariablesStorage({
        global: "__ADDON_DB__", key: "bar", defaults: quickBarDefaults, isReady: () => true,
    }));
}
