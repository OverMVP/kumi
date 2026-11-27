// Constructor injection tokens must be in scope for the compiler when it builds this module.
import { Module, ModuleType, moduleScope, ok } from "@kumi/core";
import { addonRuntime, moduleEvents } from "@kumi/wow";
import { createQuickBarStorage } from "./api/storage";
import { readAppearance } from "./domain/appearance";
import { defineQuickBarStore, QUICK_BAR_DEFAULTS, QuickBarStore } from "./model/quick-bar.store";
import { QuickBarService } from "./services/quick-bar.service";

function createQuickBarStoreFactory(this: void) {
    const storage = createQuickBarStorage(QUICK_BAR_DEFAULTS);
    return defineQuickBarStore({
        read: () => {
            const saved = storage.read();
            if (!saved.ok) return saved;
            if (saved.value === undefined) return ok(undefined);
            const restored = { ...QUICK_BAR_DEFAULTS, ...saved.value };
            return ok({ state: { ...restored, ...readAppearance(restored) } });
        },
        write: snapshot => storage.write(snapshot.state),
    });
}

const metadata = {
    id: "kumi/demo/quick-bar",
    providers: [
        { provide: QuickBarStore, inject: [], useFactory: createQuickBarStoreFactory },
        QuickBarService,
    ],
    exports: { quickBar: QuickBarService },
} as const;

@Module(metadata)
export class QuickBarModule extends ModuleType<typeof metadata> {}
