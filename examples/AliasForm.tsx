import * as UI from "../src";
import { ref, Transition, type Failure, type Runtime, type RuntimeScope } from "../src";
import { Form, useForm, type FormValidator } from "@kumi/form";
import { mountNative, type FrameParent } from "../wow";

export interface AliasValues {
    alias: string;
}

export const validateAlias: FormValidator<AliasValues> = ({ alias }) => alias.trim().length >= 2
    ? []
    : [{ path: ["alias"], message: "Enter at least two characters." }];

interface AliasFormProps {
    scope: RuntimeScope;
    save(this: void, values: AliasValues): void | Failure;
}

export function AliasForm({ scope, save }: AliasFormProps) {
    const form = useForm({ defaultValues: { alias: "" }, validate: validateAlias, protect: scope.protect });
    const alias = form.field("alias");
    const feedback = ref("");
    const message = scope.computed(() => alias.error.value ?? feedback.value);
    function edit(text: string) {
        feedback.value = "";
        alias.set(text);
    }
    function submit() {
        const result = form.submit(save);
        feedback.value = result.ok ? "Saved" : result.reason;
    }
    return (
        <Form form={form}>
            {({ bind }) => {
                const binding = bind("alias");
                return <frame width={260} height={112}>
                    <text value="Display name" anchor={{ point: "TOP", y: -8 }} />
                    <editbox value={binding.value} onChange={edit} onBlur={binding.onBlur} width={212} height={24}
                        maxLetters={24} anchor={{ point: "TOP", y: -25 }} />
                    <Transition enter="fade-in" exit="fade-out" duration={0.14}>
                        <text value={message} width={240} anchor={{ point: "BOTTOM", y: 34 }} />
                    </Transition>
                    <button value="Save" width={96} height={24} onClick={submit} anchor={{ point: "BOTTOM", y: 4 }} />
                </frame>;
            }}
        </Form>
    );
}

export function mountAliasForm(parent: FrameParent, runtime: Runtime, save: AliasFormProps["save"]) {
    return mountNative(parent, runtime, scope => <AliasForm scope={scope} save={save} />);
}
