import { fail, ok, type Result } from "../src/result";
import { api, reveal } from "./native";
import { protect } from "./protect";

const addon = "Blizzard_AuraContainer";

export function ensureAuraContainerAddon(this: void): Result<void> {
    const addons = api.C_AddOns;
    if (addons?.IsAddOnLoaded === undefined || addons.LoadAddOn === undefined) return ok(undefined);
    const loaded = protect(() => {
        const [loadingOrLoaded, present] = addons.IsAddOnLoaded(addon);
        if (reveal(present) === true) return ok(undefined);
        if (reveal(loadingOrLoaded) === true) return fail(`${addon} is still loading`);
        const [ready, reason] = addons.LoadAddOn(addon);
        return reveal(ready) === true ? ok(undefined) : fail(`Cannot load ${addon}: ${reveal(reason) ?? "unavailable"}`);
    });
    return loaded.ok ? loaded.value : loaded;
}
