import { createSecureClickProxy, createUnitMenuFallback, type Button } from "../../wow";
import { createElement, type UIElement } from "@kumi/core";
import { SecureUnitButton, SecureActionButton } from "kumi/ui";
declare function error(this: void, reason: string): never;
const unit: UIElement = (
    <SecureUnitButton unit="party1" menu ping>
        <text value="Party" />
    </SecureUnitButton>
);
const cast: UIElement = <SecureActionButton action={{ kind: "spell", id: 123 }} />;
const proxy: UIElement = <SecureActionButton clickTarget="MyTarget" />;
if (
    unit.kind !== "button" ||
    unit.props.secureUnit !== "party1" ||
    !unit.props.secureUnitMenu ||
    !unit.props.secureUnitPing ||
    unit.children.length !== 1
)
    error("Unit button lost native inputs");
if (cast.kind !== "button" || !cast.props.secureAction || cast.props.secureUnit !== undefined)
    error("Expected a single action");
if (proxy.kind !== "button" || proxy.props.secureClickTarget !== "MyTarget" || proxy.props.secureAction !== undefined)
    error("Expected a single click target");

declare function loadstring(this: void, code: string): (this: void) => void;
declare const unitOwner: Button;
loadstring(`
local function write(self, key, value) self[key] = value end
unitOwner = { SetAttribute = write, type2 = "spell", spell2 = 123 }
locked, allocated = true, 0
function InCombatLockdown() return locked end
function CreateFrame(kind, name, parent, template)
    assert(not locked and parent == unitOwner)
    allocated = allocated + 1
    local f = { SetAttribute = write, template = template }
    function f:SetAllPoints(target) assert(target == parent) end
    function f:SetAlpha(a) assert(a == 0) end
    function f:EnableMouse(yes) assert(yes == false) end
    function f:RegisterForClicks(a,b) self.first, self.second = a,b end
    if name then _G[name] = f end
    return f
end
`)();
if (createUnitMenuFallback(unitOwner, "TestMenu").ok || createSecureClickProxy(unitOwner, "TestClick").ok)
    error("Secure setup must wait for combat to end");
loadstring("assert(allocated == 0) locked = false")();
if (createUnitMenuFallback(unitOwner, "bad name").ok) error("Reject invalid macro target names");
if (!createUnitMenuFallback(unitOwner, "TestMenu").ok || !createSecureClickProxy(unitOwner, "TestClick").ok)
    error("Expected both secure routes to install");
loadstring(`
assert(allocated == 3 and unitOwner.type2 == "spell" and unitOwner.spell2 == 123)
assert(unitOwner["*type2"] == "macro" and unitOwner["*macrotext2"] == "/click TestMenu")
assert(TestMenu.first == "AnyUp" and TestMenu["useparent-unit"] == true and TestMenu["*type2"] == "togglemenu")
assert(TestClick.first == "AnyDown" and TestClick.second == "AnyUp" and TestClick.checkmouseovercast == false)
`)();
