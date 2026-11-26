
import { api, startAddon } from "@kumi/wow";
import { BarModule } from "../bar/bar.module";

export const addon = startAddon(BarModule);
if (!addon.ok) {
    api.geterrorhandler()(addon.reason);
} else {
    const activation = addon.value.activation;
    addon.value.scope.watchEffect(() => {
        const active = activation.value;
        if (active?.ok && !active.value.bar.ok) api.geterrorhandler()(active.value.bar.reason);
    });
}
