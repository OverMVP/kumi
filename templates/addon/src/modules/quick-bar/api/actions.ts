
import { fail, ok, type Result, type RuntimeScope } from "@kumi/core";
import { api, readableApi, type Button } from "@kumi/wow";
import { actionId, type Action } from "../model/state";

export { readCursorAction as readDroppedAction } from "@kumi/wow";

export const emptyIcon = 134400;

export function canEdit(): boolean {
    return readableApi.InCombatLockdown() === false;
}

export function actionIcon(action?: Action): number {
    if (action === undefined) return emptyIcon;
    if (action.kind === "spell") return api.C_Spell.GetSpellInfo(action.id)?.iconID ?? emptyIcon;
    return api.C_Item.GetItemIconByID(action.id) ?? emptyIcon;
}

export function actionName(action?: Action): string {
    if (action === undefined) return "Empty slot";
    const name = action.kind === "spell"
        ? api.C_Spell.GetSpellInfo(action.id)?.name
        : api.C_Item.GetItemNameByID(action.id);
    return name ?? action.kind + " #" + String(action.id);
}

export function validateAction(action: Action): Result<Action> {
    if (!actionId(action.id)) return fail("Enter a positive action ID.");
    if (action.kind === "toy") return readableApi.PlayerHasToy(action.id) === true
        ? ok(action) : fail("This toy is not in your collection.");
    if (action.kind === "spell") return api.C_SpellBook.IsSpellKnownOrInSpellBook(action.id) === true
        ? ok(action) : fail("This spell is not in your spellbook.");
    return (api.C_Item.GetItemCount(action.id) ?? 0) > 0
        ? ok(action) : fail("This item is not in your bags.");
}

type DropButton = Button & { SetScript(this: object, event: "OnReceiveDrag", callback?: (this: void) => void): void };

export function bindActionDrop(scope: RuntimeScope, button: Button | undefined, receive: (this: void) => void) {
    if (button === undefined) return;
    const target = button as DropButton;
    target.SetScript("OnReceiveDrag", receive);
    scope.onDispose(() => target.SetScript("OnReceiveDrag", undefined));
}

export function clearActionCursor() {
    api.ClearCursor();
}
