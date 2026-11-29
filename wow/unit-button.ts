import { fail, type Failure, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { createFrame, type Button, type FrameParent } from "./frames";
import { luaString } from "./lua-string";
import { api, isSecret } from "./native";
import { protect } from "./protect";
import { stateDriver } from "./secure-state";

export interface SecureUnitButtonOptions {
    unit: string;
    name?: string;
    pingable?: boolean;
}

const secureTemplate = "SecureUnitButtonTemplate";
const pingTemplate = "PingableUnitFrameTemplate";
let unitTemplate: string | undefined;

function configureUnit(button: Button, unit: string, menu: boolean) {
    button.SetAttribute("unit", unit);
    button.SetAttribute("*type1", "target");
    if (menu) button.SetAttribute("*type2", "togglemenu");
}

/** Configure the secure button allocated by the JSX renderer. */
export function bindSecureUnit(button: Button, scope: RuntimeScope, unit: string, menu = false): Failure | undefined {
    if (isSecret(unit) || typeof unit !== "string" || luaString.match(unit, "^[a-z][a-z0-9]*$") === undefined) {
        return fail("A secure unit button needs a readable unit token");
    }
    configureUnit(button, unit, menu);
    const clicks = button as Button & { SetAttribute(this: object, key: string, value: boolean): void };
    clicks.SetAttribute("useOnKeyDown", false);
    button.RegisterForClicks("LeftButtonUp", "RightButtonUp");
    button.Hide();
    const visibility = stateDriver(button, "visibility", "[@" + unit + ",exists] show; hide", { scope });
    return visibility.ok ? undefined : visibility;
}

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
        configureUnit(button, unit, true);
        button.RegisterForClicks("AnyUp");
        return button;
    });
}
