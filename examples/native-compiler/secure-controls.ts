import { secureSnippet as compileClick } from "../../wow/secure-snippet";
import type { SecureFrame } from "../../wow/secure-transaction";

export { secureOverrideBindings } from "../../wow/secure-bindings";
export { secureClickPassthrough, secureFlyout } from "../../wow/secure-clicks";
export { secureSnippet, wrapSecureSnippet } from "../../wow/secure-snippet";

export function hideOnClick(child: SecureFrame) {
    return compileClick((_self, _button, _down, control) => {
        const target = control.GetFrameRef("child");
        if (target !== undefined) target.Hide();
        return false;
    }, { event: "OnClick", refs: { child } });
}
