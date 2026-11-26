
import { fail, ok, type Result } from "@kumi/core";
import { api } from "@kumi/wow";
import { actionOnCursor, canEdit, validateAction } from "./actions";
import { appearanceDefaults, readAppearance, writeSlot, type Action, type Appearance, type BarStore } from "./state";

export interface BarCommands {
    assign(this: void, index: number, action?: Action): Result<void>;
    drop(this: void, index: number): Result<boolean>;
    appearance(this: void, patch: Partial<Appearance>): Result<void>;
    reset(this: void): Result<void>;
}

export function createCommands(store: BarStore, refresh: (this: void) => Result<void>): BarCommands {
    function apply(change: (this: void) => Result<void>): Result<void> {
        if (!canEdit()) return fail("The action bar can only be edited outside combat.");
        const saved = change();
        return saved.ok ? refresh() : saved;
    }

    function assign(index: number, action?: Action): Result<void> {
        if (index < 0 || index >= readAppearance(store.snapshot()).count) return fail("Choose a visible slot.");
        if (action !== undefined) {
            const valid = validateAction(action);
            if (!valid.ok) return valid;
        }
        return apply(() => writeSlot(store, index, action));
    }

    function appearance(patch: Partial<Appearance>): Result<void> {
        return apply(() => store.patch(readAppearance({ ...store.snapshot(), ...patch })));
    }

    return {
        assign,
        drop: index => {
            const action = actionOnCursor();
            if (action === undefined) return ok(false);
            const saved = assign(index, action);
            if (!saved.ok) return saved;
            api.ClearCursor();
            return ok(true);
        },
        appearance,
        reset: () => appearance(appearanceDefaults()),
    };
}
