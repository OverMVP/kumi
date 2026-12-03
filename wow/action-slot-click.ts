import { ok, type Failure } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import { api } from "./native";
import { installSecure, type SecureFrame } from "./secure-transaction";

// Keep slot lookup on the hardware click so page changes in combat use the current action.
// WoW validates the complete body, including string literals, before it executes the click.
const selectSlotClick = `
    local suffix
    if button == "LeftButton" then suffix = "1"
    elseif button == "RightButton" then suffix = "2"
    else return end

    local typeKey = "*type" .. suffix
    local actionKey = "*action" .. suffix
    local outfitKey = "*outfit-index" .. suffix
    local mouseoverKey = "*checkmouseovercast" .. suffix
    local previous = self:GetAttribute(typeKey)
    if previous == "outfit" then
        self:SetAttribute(typeKey, nil)
        self:SetAttribute(actionKey, nil)
        self:SetAttribute(outfitKey, nil)
        self:SetAttribute(mouseoverKey, nil)
    elseif previous == "item" and suffix == "2" then
        self:SetAttribute(typeKey, nil)
        self:SetAttribute("*item2", nil)
    end

    local slot = tonumber(self:GetAttribute("action"))
    if not slot then return end
    local kind, id = GetActionInfo(slot)
    if kind == "flyout" and self:GetAttribute("kumi-stock-flyout") and PlayerInCombat() then return false end
    if kind == "outfit" then
        local index = GetTransmogOutfitIndex and type(id) == "number" and id > 0 and GetTransmogOutfitIndex(id)
        if type(index) ~= "number" or index < 1 then return false end
        self:SetAttribute(outfitKey, index)
        self:SetAttribute(actionKey, "toggle")
        self:SetAttribute(mouseoverKey, false)
        self:SetAttribute(typeKey, "outfit")
    elseif kind == "item" and suffix == "2" and type(id) == "number" and id > 0 then
        self:SetAttribute("*item2", "item:" .. id)
        self:SetAttribute(typeKey, "item")
    end
`;

const clickAttributes = [
    "*type1", "*type2", "*action1", "*action2", "*outfit-index1", "*outfit-index2", "*item2", "*checkmouseovercast1", "*checkmouseovercast2",
] as const;

export function bindActionSlotClick(this: void, button: SecureFrame, scope: RuntimeScope): Failure | undefined {
    if (api.GetActionInfo === undefined) return undefined;
    const installed = installSecure(button, "action-slot-click", { scope }, [], (transaction, dispose) => {
        for (const key of clickAttributes) {
            const captured = transaction.capture(button, key);
            if (!captured.ok) return captured;
        }
        const wrapped = transaction.wrap(button, "OnClick", button, selectSlotClick, undefined, "OnClick-action-slot");
        return wrapped.ok ? ok({ dispose }) : wrapped;
    });
    return installed.ok ? undefined : installed;
}
