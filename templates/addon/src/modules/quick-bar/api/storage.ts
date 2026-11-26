import { ok } from "@kumi/core";
import type { StoreStorage } from "@kumi/state";
import { savedVariablesStorage } from "@kumi/wow";
import { quickBarDefaults, type QuickBarState } from "../model/state";

export function createQuickBarStorage(): StoreStorage<{ state: Readonly<QuickBarState> }> {
    const storage = savedVariablesStorage({
        global: "__ADDON_DB__", key: "bar", defaults: quickBarDefaults, isReady: () => true,
    });
    return {
        read: () => {
            const saved = storage.read();
            if (!saved.ok) return saved;
            if (saved.value === undefined) return ok(undefined);
            return ok({ state: { ...quickBarDefaults, ...saved.value } });
        },
        write: snapshot => storage.write(snapshot.state),
    };
}
