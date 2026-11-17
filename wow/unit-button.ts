import { fail, type Result } from "../src/result";
import { createFrame, type Button, type FrameParent } from "./frames";
import { api, isSecret } from "./native";
import { protect } from "./protect";

export interface SecureUnitButtonOptions {
    unit: string;
    name?: string;
    pingable?: boolean;
}

const secureTemplate = "SecureUnitButtonTemplate";
const pingTemplate = "PingableUnitFrameTemplate";
let unitTemplate: string | undefined;

function templateFor(pingable: boolean) {
    if (!pingable) return secureTemplate;
    if (unitTemplate === undefined) {
        const info = api.C_XMLUtil?.GetTemplateInfo?.(pingTemplate);
        unitTemplate = info === undefined ? secureTemplate : secureTemplate + ", " + pingTemplate;
    }
    return unitTemplate;
}

/** Mount a WoW unit button with the client's target, menu and optional ping behavior. */
export function createSecureUnitButton(this: void, parent: FrameParent, { unit, name, pingable = true }: SecureUnitButtonOptions): Result<Button> {
    if (isSecret(unit) || unit.length === 0) return fail("A secure unit button needs a readable unit token");
    if (api.InCombatLockdown()) return fail("Secure unit buttons can only be created out of combat");

    return protect(() => {
        const button = createFrame("Button", name, parent, templateFor(pingable));
        // The ping mixin must resolve the token from the secure attribute.
        button.SetAttribute("unit", unit);
        button.SetAttribute("*type1", "target");
        button.SetAttribute("*type2", "togglemenu");
        button.RegisterForClicks("AnyUp");
        return button;
    });
}
