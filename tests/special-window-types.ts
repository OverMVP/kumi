import type { RuntimeScope } from "../src/runtime";
import type { Result } from "../src/result";
import { createSpecialWindowProxy, type Frame, type SpecialWindowProxy } from "@kumi/wow";

export function typecheckSpecialWindow(parent: Frame, owner: RuntimeScope) {
    const implicit: Result<SpecialWindowProxy> = createSpecialWindowProxy(parent, "AddonModal");
    const explicit: Result<SpecialWindowProxy> = createSpecialWindowProxy(parent, "AddonModal", owner);
    if (explicit.ok) {
        const armed: Result<void> = explicit.value.setCloseHandler(() => {});
        const cleared: Result<void> = explicit.value.setCloseHandler();
        const cancelled: Result<void> = explicit.value.cancel();
        // @ts-expect-error the selected close handler receives no native args
        explicit.value.setCloseHandler((self: Frame) => self.Hide());
        return [implicit, armed, cleared, cancelled];
    }
    // @ts-expect-error only native frame parents are supported
    createSpecialWindowProxy("UIParent", "AddonModal", owner);
    // @ts-expect-error the manager supplies a string prefix
    createSpecialWindowProxy(parent, 17, owner);
    // @ts-expect-error arbitrary objects cannot own the proxy lifetime
    createSpecialWindowProxy(parent, "AddonModal", {});
    return [implicit, explicit];
}
