// Constructor injection tokens must be in scope for the compiler when it builds this module.
import { Module, ModuleType, moduleScope } from "@kumi/core";
import { addonRuntime, moduleEvents } from "@kumi/wow";
import { createQuickBarStorage } from "./api/storage";
import { defineQuickBarStore, QuickBarStore } from "./model/state";
import { QuickBarService } from "./services/quick-bar.service";
import { QuickBarSettingsService } from "./services/quick-bar-settings.service";

function createQuickBarStoreFactory(this: void) {
    return defineQuickBarStore(createQuickBarStorage());
}

const metadata = {
    id: "kumi/demo/quick-bar",
    providers: [
        { provide: QuickBarStore, inject: [], useFactory: createQuickBarStoreFactory },
        QuickBarSettingsService,
        QuickBarService,
    ],
    exports: { quickBar: QuickBarService },
} as const;

@Module(metadata)
export class QuickBarModule extends ModuleType<typeof metadata> {}
