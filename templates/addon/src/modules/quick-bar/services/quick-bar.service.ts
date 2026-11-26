import { Inject, Injectable, moduleScope, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { addonRuntime, moduleEvents, type EventApi } from "@kumi/wow";
import { startHud } from "../api/hud";
import { createEditor } from "../ui/editor";
import { QuickBarSettingsService } from "./quick-bar-settings.service";

@Injectable()
export class QuickBarService {
    constructor(
        @Inject(addonRuntime) private readonly runtime: Runtime,
        @Inject(moduleEvents) private readonly events: EventApi,
        @Inject(moduleScope) private readonly scope: RuntimeScope,
        @Inject(QuickBarSettingsService) private readonly settings: QuickBarSettingsService,
    ) {}

    onModuleInit(): Result<void> {
        const { runtime, events, scope, settings } = this;
        const store = settings.open();
        if (!store.ok) return store;
        const editor = createEditor(runtime, scope, events, store.value, settings);
        if (!editor.ok) return editor;
        return startHud(runtime, scope, events, store.value, settings, editor.value.toggle);
    }
}
