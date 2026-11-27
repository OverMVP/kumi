import { Inject, Injectable, moduleScope, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { addonRuntime, moduleEvents, type EventApi } from "@kumi/wow";
import { QuickBarStore, type BarStoreFactory } from "../model/quick-bar.store";
import { mountQuickBarEditor } from "./mount-quick-bar-editor";
import { mountQuickBarHud } from "./mount-quick-bar-hud";

@Injectable()
export class QuickBarService {
    constructor(
        @Inject(addonRuntime) private readonly runtime: Runtime,
        @Inject(moduleEvents) private readonly events: EventApi,
        @Inject(moduleScope) private readonly scope: RuntimeScope,
        @Inject(QuickBarStore) private readonly useStore: BarStoreFactory,
    ) {}

    onModuleInit(): Result<void> {
        const { runtime, events, scope, useStore } = this;
        const store = scope.protect(() => useStore(scope));
        if (!store.ok) return store;
        const editor = mountQuickBarEditor(runtime, scope, events, store.value);
        if (!editor.ok) return editor;
        return mountQuickBarHud(runtime, scope, events, store.value, editor.value.toggle);
    }
}
