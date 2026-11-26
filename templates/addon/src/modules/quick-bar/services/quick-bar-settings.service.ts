import { fail, Injectable, ok, type Result } from "@kumi/core";
import { readCursorAction } from "@kumi/wow";
import { canEdit, clearActionCursor, validateAction } from "../api/actions";
import { openQuickBarStore } from "../api/storage";
import { appearanceDefaults, readAppearance, writeSlot, type Action, type Appearance, type BarStore } from "../model/state";

@Injectable()
export class QuickBarSettingsService {
    private readonly state = openQuickBarStore();

    open(): Result<BarStore> {
        return this.state;
    }

    private apply(change: (this: void, store: BarStore) => Result<void>): Result<void> {
        if (!canEdit()) return fail("The action bar can only be edited outside combat.");
        if (!this.state.ok) return this.state;
        return change(this.state.value);
    }

    readonly assign = (index: number, action?: Action): Result<void> => this.apply(store => {
        if (index < 0 || index >= readAppearance(store.snapshot()).count) return fail("Choose a visible slot.");
        if (action !== undefined) {
            const valid = validateAction(action);
            if (!valid.ok) return valid;
        }
        return writeSlot(store, index, action);
    });

    readonly drop = (index: number): Result<boolean> => {
        const action = readCursorAction();
        if (action === undefined) return ok(false);
        const saved = this.assign(index, action);
        if (!saved.ok) return saved;
        clearActionCursor();
        return ok(true);
    };

    readonly appearance = (patch: Partial<Appearance>): Result<void> =>
        this.apply(store => store.patch(readAppearance({ ...store.snapshot(), ...patch })));

    readonly reset = (): Result<void> => this.appearance(appearanceDefaults());
}
