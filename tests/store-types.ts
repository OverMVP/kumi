import { createModuleContainer } from "../src/module";
import { createRuntime } from "../src/runtime";
import { defineModule } from "../src";
import { defineStore, readonly, ref, storeToRefs, type StoreStorage } from "@kumi/state";

interface Preferences {
    enabled: boolean;
    scale: number;
    mode: "quiet" | "full";
}

const defaults: Preferences = { enabled: true, scale: 100, mode: "quiet" };
declare const storage: StoreStorage<Preferences>;

const usePreferences = defineStore("preferences", () => ({
    enabled: ref(defaults.enabled),
    scale: ref(defaults.scale),
    mode: ref<Preferences["mode"]>(defaults.mode),
}), { persist: { pick: ["enabled", "scale", "mode"], storage } });

const owner = createRuntime(() => () => {}).scope();
const PreferencesModule = defineModule({
    id: "tests/preferences",
    imports: () => ({}),
    providers: () => ({ store: usePreferences(owner) }),
    exports: ({ store }) => ({
        enabled: () => readonly(storeToRefs(store).enabled),
    }),
});

const preferences = createModuleContainer().resolve(PreferencesModule);
if (preferences.ok) {
    const enabled = preferences.value.enabled();
    // @ts-expect-error Exported refs can only be read.
    enabled.value = false;
    // @ts-expect-error The store is a private provider.
    preferences.value.store;
}

const store = usePreferences(owner);
store.enabled = false;
store.$patch({ scale: 90, mode: "full" });
// @ts-expect-error Unknown keys cannot be read.
store.missing;
// @ts-expect-error A key determines the value type.
store.enabled = 1;
// @ts-expect-error The mode is a string union.
store.$patch({ mode: "unknown" });
owner.dispose();
