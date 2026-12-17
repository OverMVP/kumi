import { fail, type Result } from "../src/result";
import { createFrame, type Button, type FrameParent } from "./frames";
import { isCombatLocked } from "./frame-access";
import { fillNativeRegion } from "./native-placement";
import { protect } from "./protect";
import { attributeName, setAttribute, type SecureFrame } from "./secure-transaction";

interface SecureProxy {
    readonly controller: SecureFrame;
    readonly button: Button;
}

/** Allocate an isolated handler and a named click target for a secure snippet. */
export function createSecureClickProxy(this: void, parent: FrameParent, name: string): Result<SecureProxy> {
    if (isCombatLocked() || !attributeName(name)) return fail("A secure click proxy needs a valid name outside combat");
    return protect(() => {
        const controller = createFrame("Frame", undefined, parent, "SecureHandlerBaseTemplate");
        const button = createFrame("Button", name, parent, "SecureActionButtonTemplate");
        button.RegisterForClicks("AnyDown", "AnyUp");
        setAttribute(button, "useOnKeyDown", true);
        setAttribute(button, "checkselfcast", false);
        setAttribute(button, "checkfocuscast", false);
        setAttribute(button, "checkmouseovercast", false);
        return { controller, button };
    });
}

/** Install once on a caller-owned unit button. Explicit click chords keep precedence over the fallback. */
export function createUnitMenuFallback(this: void, owner: Button, name: string): Result<Button> {
    if (isCombatLocked() || !attributeName(name)) return fail("A unit menu needs a valid name outside combat");
    return protect(() => {
        const menu = createFrame("Button", name, owner, "SecureActionButtonTemplate");
        fillNativeRegion(menu, owner);
        menu.SetAlpha(0);
        menu.EnableMouse(false);
        menu.RegisterForClicks("AnyUp");
        setAttribute(menu, "useparent-unit", true);
        setAttribute(menu, "useOnKeyDown", false);
        menu.SetAttribute("type", "togglemenu");
        menu.SetAttribute("*type1", "togglemenu");
        menu.SetAttribute("*type2", "togglemenu");
        owner.SetAttribute("*macrotext2", "/click " + name);
        owner.SetAttribute("*type2", "macro");
        return menu;
    });
}
