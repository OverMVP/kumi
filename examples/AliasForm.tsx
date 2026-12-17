import { createElement, type Result, type StyleClass } from "@kumi/core";
import { useForm, type FormValidator } from "@kumi/form";
import { computed, ref } from "@kumi/state";

export interface AliasValues {
    alias: string;
}

export const validateAlias: FormValidator<AliasValues> = ({ alias }) => alias.trim().length >= 2
    ? []
    : [{ path: ["alias"], message: "Enter at least two characters." }];

interface AliasFormProps {
    readonly styles: Record<"form" | "input" | "message" | "button", StyleClass>;
    save(this: void, values: AliasValues): Result<void>;
}

export function AliasForm({ save, styles }: AliasFormProps) {
    const form = useForm({ defaultValues: { alias: "" }, validate: validateAlias });
    const alias = form.register("alias");
    const error = form.field("alias").error;
    const feedback = ref("");
    const message = computed(() => error.value ?? feedback.value);

    function edit(text: string) {
        feedback.value = "";
        alias.onChange(text);
    }

    function submit() {
        const result = form.submit(save, { focusFirstError: true });
        feedback.value = result.ok ? "Saved" : result.reason;
    }

    return (
        <div className={styles.form}>
            <span>Display name</span>
            <input className={styles.input} value={alias.value} onChange={edit} onBlur={alias.onBlur}
                ref={alias.ref} onEnter={submit} maxLetters={24} />
            <span className={styles.message} value={message} />
            <button className={styles.button} onClick={submit}>Save</button>
        </div>
    );
}
