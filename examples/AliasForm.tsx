import * as UI from "../src";
import { mountNative, type FrameParent } from "../wow";

export interface AliasValues {
    alias: string;
}

export const validateAlias: UI.FormValidator<AliasValues> = ({ alias }) => alias.trim().length >= 2
    ? []
    : [{ path: ["alias"], message: "Enter at least two characters." }];

interface AliasFormProps {
    scope: UI.RuntimeScope;
    save(this: void, values: AliasValues): void | UI.Failure;
}

export function AliasForm({ scope, save }: AliasFormProps) {
    const form = UI.createForm({ alias: "" }, validateAlias, scope.protect);
    const alias = form.field("alias");
    const feedback = UI.ref("");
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
        <frame width={260} height={112}>
            <text value="Display name" anchor={{ point: "TOP", y: -8 }} />
            <editbox value={alias.value} onChange={edit} onBlur={alias.blur} width={212} height={24}
                maxLetters={24} anchor={{ point: "TOP", y: -25 }} />
            <UI.Transition enter="fade-in" exit="fade-out" duration={0.14}>
                <text value={message} width={240} anchor={{ point: "BOTTOM", y: 34 }} />
            </UI.Transition>
            <button value="Save" width={96} height={24} onClick={submit} anchor={{ point: "BOTTOM", y: 4 }} />
        </frame>
    );
}

export function mountAliasForm(parent: FrameParent, runtime: UI.Runtime, save: AliasFormProps["save"]) {
    return mountNative(parent, runtime, scope => <AliasForm scope={scope} save={save} />);
}
