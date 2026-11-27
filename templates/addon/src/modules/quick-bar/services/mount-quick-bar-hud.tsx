import { ok, ref, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import type { EventApi } from "@kumi/wow";
import { rounded } from "../../../shared/api/native-art";
import { mountProtectedView } from "../api/hud";
import type { BarStore } from "../model/quick-bar.store";
import { QuickBarHud } from "../ui/hud/QuickBarHud";

export function mountQuickBarHud(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore,
    edit: (this: void) => void): Result<void> {
    const cooldownRevision = ref(0);
    const mounted = mountProtectedView(runtime, scope, (_view, refresh, pixel) =>
        <QuickBarHud store={store} pixel={pixel} cooldownRevision={cooldownRevision} refresh={refresh} edit={edit} />,
    { rootLayer: { strata: "MEDIUM" }, rounded });
    if (!mounted.ok) return mounted;
    const { refresh, refreshDisplay } = mounted.value;
    const display = () => {
        const result = refreshDisplay();
        if (!result.ok) return result;
    };
    const catalog = () => {
        cooldownRevision.value++;
        const result = refresh();
        if (!result.ok) return result;
    };
    const subscriptions = [
        events.on(scope, "UI_SCALE_CHANGED", display),
        events.on(scope, "DISPLAY_SIZE_CHANGED", display),
        events.on(scope, "BAG_UPDATE_DELAYED", catalog),
        events.on(scope, "BAG_UPDATE_COOLDOWN", catalog),
        events.on(scope, "SPELL_UPDATE_COOLDOWN", catalog),
        events.on(scope, "SPELLS_CHANGED", catalog),
        events.on(scope, "TOYS_UPDATED", catalog),
        events.on(scope, "GET_ITEM_INFO_RECEIVED", catalog),
    ];
    for (const subscription of subscriptions) if (!subscription.ok) return subscription;
    return ok(undefined);
}
