import { Inject, Injectable, moduleScope, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { addonRuntime, createProtectedLayoutUpdate, moduleEvents, type EventApi } from "@kumi/wow";
import { mountHud } from "../api/hud";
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
        const toggle = editor.value.toggle;

        const mount = createProtectedLayoutUpdate(() => {
            const hud = mountHud(runtime, scope, events, store.value, settings, toggle);
            if (!hud.ok) return hud;
            settings.attachHud(hud.value.sync);
        }, { scope, label: "Mount Kumi Demo" });
        return mount.ok ? mount.value.request() : mount;
    }
}
