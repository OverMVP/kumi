import type { Result } from "@kumi/core";
import type { StateStore } from "@kumi/state";
import { useForm, type FormIssue } from "@kumi/form";

const { formState } = useForm({
    defaultValues: {
        alias: "",
        zoom: 100,
        locked: false,
    },
});

const snapshot: { alias: string; zoom: number; locked: boolean } = formState.getValues();
const zoom: number = formState.getValues("zoom");
const partial = formState.getValues(["alias", "locked"]);
const picked: { alias: string; locked: boolean } = partial;
const errors: readonly FormIssue[] = formState.getFieldErrors("alias");
const flags: { dirty: boolean; touched: boolean; errors: readonly FormIssue[] } = formState.getFieldState("alias");
const globalErrors: readonly FormIssue[] = formState.getFormErrors();

// @ts-expect-error Field queries are limited to the form's keys.
formState.getValues(["alias", "missing"]);
// @ts-expect-error A selection only contains the requested fields.
partial.zoom;
// @ts-expect-error Form-wide errors use getFormErrors.
formState.getFieldErrors("root");

void [snapshot, zoom, picked, errors, flags, globalErrors];

interface ArenaSettings {
    width: number;
    portrait: boolean;
}

declare const arena: StateStore<ArenaSettings>;
const arenaForm = useForm({
    defaultValues: { width: 180, portrait: true },
    values: arena,
    mode: "onChange",
});
const width: Result<void> = arenaForm.setValue("width", 140, { shouldTouch: true });
const patch: Result<void> = arenaForm.setValues({ width: 190, portrait: false });
const save = arenaForm.handleSubmit(() => {});
const submission: Result<ArenaSettings> = save();
arenaForm.resetField("width");
arenaForm.revertField("portrait");

// @ts-expect-error The key controls the type of the change.
arenaForm.setValue("width", true);
// @ts-expect-error Unknown members cannot be written to the profile.
arenaForm.setValues({ scale: 80 });

void [width, patch, submission];
