import { useForm, type FormValueStore } from "../../form";
import { createStore, defineStore, ref } from "../../state";
import { createRuntime } from "../../src/runtime";
import { fail, ok } from "../../src/result";

function check(condition: boolean, message: string) {
    if (!condition) throw new Error(message);
}

type Settings = { enabled: boolean; count: number; label: string; optional?: string; nullable: string | null };
const defaults: Settings = { enabled: true, count: 1, label: "initial", optional: undefined, nullable: null };
const edits: Partial<Settings> = { enabled: false, count: 0, label: "" };
const mixed = { ...edits, extra: "undeclared" };

let validations = 0;
const local = useForm({ defaultValues: defaults, validate: () => { validations++; return []; }, mode: "onChange" });
check(!local.setValues({ enabled: false, optional: "lost default" }).ok, "a form rejects writes to undefined defaults");
check(!local.setValues({ nullable: "lost default" }).ok, "a form rejects writes to null defaults");
check(!local.setValues(mixed).ok, "a form rejects unknown keys in a mixed patch");
check(local.field("enabled").value.value && validations === 0, "a rejected patch changes no values and skips validation");
check(!local.setValue("label", undefined as unknown as string, { shouldTouch: true }).ok, "an explicit nil form value fails");
check(!local.field("label").touched.value, "a rejected write never touches the field");
local.register("nullable").onChange(null);
check(local.formState.getFieldErrors("nullable")[0]?.code === "form-write", "void field callbacks publish write failures");
check(local.setValues({ enabled: undefined, nullable: null }).ok && validations === 0, "nil patch members are omitted");
check(local.setValues(edits).ok, "a form accepts concrete falsy values");
const values = local.values();
check(!values.enabled && values.count === 0 && values.label === "", "falsy form values are preserved");
check(local.formState.getFieldErrors("label").length === 0, "success clears the edited field's write error");
check(local.issues.value.length > 0 && local.reset().ok && local.issues.value.length === 0, "reset clears write errors");

const bound = useForm({ defaultValues: { enabled: true }, fields: { enabled: { get: () => false, set: () => {} } } });
const adapted = useForm({ defaultValues: { enabled: true }, values: { get: () => false, set: () => {} } });
check(bound.values().enabled === false && bound.field("enabled").value.value === false, "keyed field bindings retain false");
check(adapted.values().enabled === false && adapted.field("enabled").value.value === false, "imperative values adapters retain false");

let rejectWrite = false;
let writes = 0;
let validated: Readonly<Settings> | undefined;
let rejectDisabled = false;
let persisted: Partial<Settings> = {};
const slice = createStore<Settings>(key => {
    const saved = persisted[key];
    if (saved != null) return saved;
    return defaults[key];
});
const storage: FormValueStore<Settings> = {
    field: slice.field,
    patch: patch => {
        const keys = Object.keys(patch) as (keyof Settings)[];
        check(validated !== undefined && keys.every(key => validated?.[key] === patch[key]),
            "the forwarded values match the validated candidate");
        if (writes === 1) check(validated?.enabled === false, "subsequent validation sees the saved false");
        if (rejectWrite) return fail("Storage unavailable");
        writes++;
        persisted = { ...persisted, ...patch };
        slice.sync();
        return ok(undefined);
    },
};
const form = useForm({
    defaultValues: defaults,
    values: storage,
    validate: candidate => {
        validated = candidate;
        if (rejectDisabled && !candidate.enabled) return [{ path: ["enabled"], message: "Enable this setting" }];
        return [];
    },
});
check(!form.setValues(mixed).ok && writes === 0 && validated === undefined && form.field("enabled").value.value,
    "a rejected batch skips validation and cannot reach a permissive store");
check(form.setValues({ ...edits, optional: undefined, nullable: null }).ok, "a concrete patch can include omitted values");
check(writes === 1 && Object.keys(persisted).length === 3, "only concrete, declared keys reach storage");
check(!form.field("enabled").value.value && !form.values().enabled, "the linked field and snapshot expose the saved false");
check(form.setValue("count", 3).ok, "unrelated edits preserve the saved false");
check(form.setValue("enabled", true).ok, "the form accepts a valid enabled setting");
rejectDisabled = true;
check(!form.setValue("enabled", false, { shouldTouch: true }).ok && writes === 3 && persisted.enabled === true,
    "validation rejects a concrete value before persistence");
check(!form.field("enabled").value.value && form.field("enabled").error.value === "Enable this setting",
    "an invalid false draft remains visible with its validation error");
check(form.setValue("count", 7).ok && persisted.count === 7 && persisted.enabled === true
    && !form.field("enabled").value.value, "a valid edit commits without the invalid draft of another field");
rejectWrite = true;
check(!form.setValue("count", 8).ok && persisted.count === 7 && form.values().count === 8,
    "a failed write keeps its draft without changing storage");
check(!form.reset().ok && persisted.count === 7 && form.formState.getFormErrors()[0]?.code === "store-write",
    "a rejected reset reports the storage failure");
check(form.revert().ok && form.values().count === 7 && form.values().enabled && writes === 4,
    "reverting failed writes reads saved values without writing defaults");
rejectWrite = false;
check(!form.setValue("nullable", "lost default", { shouldTouch: true }).ok && !form.field("nullable").touched.value,
    "rejecting a missing default leaves a persisted field untouched");
check(form.revert().ok && form.issues.value.length === 0, "revert clears persisted form write errors");

const owner = createRuntime(() => () => {}).scope();
let saves = 0;
const useSettings = defineStore("settings", () => ({
    enabled: ref(true), count: ref(1), label: ref("initial"),
}), { persist: { pick: ["enabled", "count", "label"], storage: {
    read: () => ok({ count: 2 }),
    write: () => { saves++; return ok(undefined); },
} } });
const settings = useSettings(owner);
const linked = useForm({
    defaultValues: { enabled: true, count: 1, label: "initial" },
    values: settings,
    commit: settings.$patch,
});
check(linked.values().count === 2, "A linked form reads the restored settings");
check(linked.setValues({ enabled: false, count: 0, label: "" }).ok && saves === 1,
    "The form commits all settings with one patch");
check(!settings.enabled && settings.count === 0 && settings.label === "", "Saving retains falsy settings");
check(linked.reset().ok && saves === 2 && settings.enabled && settings.count === 1,
    "Resetting the form writes its defaults in one patch");
owner.dispose();
