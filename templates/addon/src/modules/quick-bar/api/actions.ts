
import { api, readableApi, type CursorAction } from "@kumi/wow";

export { readCursorAction as readDroppedAction } from "@kumi/wow";

export const emptyIcon = 134400;

export function canEdit(): boolean {
    return readableApi.InCombatLockdown() === false;
}

export function actionIcon(action?: CursorAction): number {
    if (action === undefined) return emptyIcon;
    if (action.kind === "spell") return api.C_Spell.GetSpellInfo(action.id)?.iconID ?? emptyIcon;
    return api.C_Item.GetItemIconByID(action.id) ?? emptyIcon;
}

export function actionName(kind: CursorAction["kind"], id: number): string | undefined {
    return kind === "spell" ? api.C_Spell.GetSpellInfo(id)?.name : api.C_Item.GetItemNameByID(id);
}

export function actionAvailable(action: CursorAction): boolean {
    if (action.kind === "toy") return readableApi.PlayerHasToy(action.id) === true;
    if (action.kind === "spell") return api.C_SpellBook.IsSpellKnownOrInSpellBook(action.id) === true;
    return (api.C_Item.GetItemCount(action.id) ?? 0) > 0;
}


export function clearActionCursor() {
    api.ClearCursor();
}
