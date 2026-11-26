import { fail, Injectable, ok, type Result } from "@kumi/core";
import { actionOnCursor, canEdit, clearActionCursor, validateAction } from "../api/actions";
import { openQuickBarStore } from "../api/storage";
import { appearanceDefaults, readAppearance, writeSlot, type Action, type Appearance, type BarStore } from "../model/state";

@Injectable()
export class QuickBarSettingsService {
    private readonly state = openQuickBarStore();
    private reconcile: (this: void) => Result<void> = () => ok(undefined);

    open(): Result<BarStore> {
        return this.state;
    }

    attachHud(reconcile: (this: void) => Result<void>): void {
        this.reconcile = reconcile;
    }

    private apply(change: (this: void, store: BarStore) => Result<void>): Result<void> {
        if (!canEdit()) return fail("The action bar can only be edited outside combat.");
        if (!this.state.ok) return this.state;
        const saved = change(this.state.value);
        return saved.ok ? this.reconcile() : saved;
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
        const action = actionOnCursor();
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
