import { createElement, type Failure, type Runtime } from "@kumi/core";
import { useForm, type FormValidator } from "@kumi/form";
import { computed, ref } from "@kumi/state";
import { mountNative, type FrameParent } from "@kumi/wow";

export interface AliasValues {
    alias: string;
}

export const validateAlias: FormValidator<AliasValues> = ({ alias }) => alias.trim().length >= 2
    ? []
    : [{ path: ["alias"], message: "Enter at least two characters." }];

interface AliasFormProps {
    save(this: void, values: AliasValues): void | Failure;
}

export function AliasForm({ save }: AliasFormProps) {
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
        <div width={260} height={112}>
            <span anchor={{ point: "TOP", y: -8 }}>Display name</span>
            <input value={alias.value} onChange={edit} onBlur={alias.onBlur} ref={alias.ref} onEnter={submit}
                width={212} height={24} maxLetters={24} anchor={{ point: "TOP", y: -25 }} />
            <span value={message} width={240} anchor={{ point: "BOTTOM", y: 34 }} />
            <button width={96} height={24} onClick={submit} anchor={{ point: "BOTTOM", y: 4 }}>Save</button>
        </div>
    );
}

export function mountAliasForm(parent: FrameParent, runtime: Runtime, save: AliasFormProps["save"]) {
    return mountNative(parent, runtime, () => <AliasForm save={save} />);
}
