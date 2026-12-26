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
const useEditor = defineStore("test/editor", () => {
    const deleting = ref(false);
    return { deleting: readonly(deleting), begin: () => { deleting.value = true; } };
});
const editor = useEditor(owner);
editor.begin();
// @ts-expect-error The exposed field only supports reads.
editor.deleting = true;
// @ts-expect-error Extracting the ref must preserve its public type.
storeToRefs(editor).deleting.value = true;
// @ts-expect-error Stores without any writable keys cannot accept a patch.
editor.$patch({ deleting: true });
const useMixed = defineStore("test/mixed", () => ({ deleting: readonly(ref(false)), label: ref("") }));
const mixed = useMixed(owner);
const update = { label: "new", deleting: true };
// @ts-expect-error A variable with extra keys must also be rejected.
mixed.$patch(update);
// @ts-expect-error A spread cannot overwrite a read-only field.
mixed.$patch({ ...update });
// @ts-expect-error The binding table itself is read-only.
storeToRefs(mixed).deleting = ref(false);
storeToRefs(mixed).label.value = "ok";
mixed.$patch({ label: "ok" });
owner.dispose();
