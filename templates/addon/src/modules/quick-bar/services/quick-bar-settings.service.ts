import { fail, Inject, Injectable, moduleScope, ok, type Result, type RuntimeScope } from "@kumi/core";
import { canEdit, clearActionCursor, readDroppedAction, validateAction } from "../api/actions";
import { appearanceDefaults, QuickBarStore, type Action, type Appearance, type BarStore, type BarStoreFactory } from "../model/state";

@Injectable()
export class QuickBarSettingsService {
    private store?: BarStore;

    constructor(
        @Inject(QuickBarStore) private readonly useStore: BarStoreFactory,
        @Inject(moduleScope) private readonly owner: RuntimeScope,
    ) {}

    open(): Result<BarStore> {
        if (this.store !== undefined) return ok(this.store);
        const opened = this.owner.protect(() => this.useStore(this.owner));
        if (!opened.ok) return opened;
        const cleanup = this.owner.onDispose(() => { this.store = undefined; });
        if (!cleanup.ok) return cleanup;
        this.store = opened.value;
        return opened;
    }

    private apply(change: (this: void, store: BarStore) => Result<void>): Result<void> {
        if (!canEdit()) return fail("The action bar can only be edited outside combat.");
        const store = this.store;
        if (store === undefined) return fail("The action bar is not active.");
        const changed = this.owner.protect(() => change(store));
        return changed.ok ? changed.value : changed;
    }

    readonly assign = (index: number, action?: Action): Result<void> => this.apply(store => {
        if (!store.hasVisibleSlot(index)) return fail("Choose a visible slot.");
        if (action !== undefined) {
            const valid = validateAction(action);
            if (!valid.ok) return valid;
        }
        return store.assign(index, action);
    });

    readonly drop = (index: number): Result<boolean> => {
        const action = readDroppedAction();
        if (action === undefined) return ok(false);
        const saved = this.assign(index, action);
        if (!saved.ok) return saved;
        clearActionCursor();
        return ok(true);
    };

    readonly appearance = (patch: Partial<Appearance>): Result<void> =>
        this.apply(store => store.applyAppearance(patch));

    readonly reset = (): Result<void> => this.appearance(appearanceDefaults());
}
