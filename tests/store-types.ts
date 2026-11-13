import { createModuleContainer, defineModule } from "../src";
import { createStateStore, type StoreStorage } from "@kumi/state";

interface Preferences {
    enabled: boolean;
    scale: number;
    mode: "quiet" | "full";
}

const defaults: Preferences = { enabled: true, scale: 100, mode: "quiet" };
declare const storage: StoreStorage<Preferences>;

const PreferencesModule = defineModule({
    id: "tests/preferences",
    imports: () => ({}),
    providers: () => {
        const store = createStateStore(defaults, storage);
        return { store };
    },
    exports: ({ store }) => ({
        enabled: () => store.ok ? store.value.field("enabled") : undefined,
    }),
});

const preferences = createModuleContainer().resolve(PreferencesModule);
if (preferences.ok) {
    const enabled = preferences.value.enabled();
    if (enabled) {
        // @ts-expect-error Exported refs can only be read.
        enabled.value = false;
    }
    // @ts-expect-error The store is a private provider.
    preferences.value.store;
}

const result = createStateStore(defaults);
if (result.ok) {
    result.value.set("enabled", false);
    result.value.patch({ scale: 90, mode: "full" });
    // @ts-expect-error Unknown keys cannot be read.
    result.value.field("missing");
    // @ts-expect-error A key determines the value type.
    result.value.set("enabled", 1);
    // @ts-expect-error The mode is a string union.
    result.value.patch({ mode: "unknown" });
}
