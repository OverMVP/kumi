import { useForm, type FormValidator } from "@kumi/form";
import { COUNTER_DEFAULTS, useCounterStore } from "./counter.store";

type Settings = typeof COUNTER_DEFAULTS;

const validate: FormValidator<Settings> = ({ alias }) =>
    alias.trim().length === 0 ? [{ path: ["alias"], message: "Enter a counter name." }] : [];

export function useCounterForm() {
    const counter = useCounterStore();
    return useForm<Settings>({
        defaultValues: COUNTER_DEFAULTS,
        values: counter,
        commit: counter.$patch,
        mode: "onChange",
        validate,
    });
}
