import { Form, useForm } from "@kumi/form";
import { computed } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../../shared/ui/Button";
import { DEFAULT_APPEARANCE, type Appearance } from "../../domain/appearance";
import { APPEARANCE_TEXT, validateAppearance } from "../../model/appearance-controls";
import { AppearanceFields } from "../../ui/appearance/AppearanceFields";
import type { EditorContext } from "../../ui/editor-context";
import { EditorFooter } from "../../ui/EditorFooter";

export function AppearancePage(props: EditorContext) {
    const form = useForm<Appearance>({
        defaultValues: DEFAULT_APPEARANCE,
        values: props.store,
        commit: props.store.updateAppearance,
        protect: props.scope.protect,
        validate: validateAppearance,
    });
    props.onActivate(scope => {
        scope.onDispose(() => { form.revert(); });
    });
    const { locked } = props;
    const feedback = computed(() => locked.value ? APPEARANCE_TEXT.locked
        : form.issues.value[0]?.message ?? APPEARANCE_TEXT.saved);

    return (
        <div directKeyedLayout className={styles.page} shown={props.shown} nodeRef={props.ref}>
            <Form form={form}>{() => <AppearanceFields disabled={locked} />}</Form>
            <EditorFooter feedback={feedback}>
                <Button width={styles.resetButton.width} label={APPEARANCE_TEXT.reset} disabled={locked}
                    onClick={() => { form.reset(); }} />
            </EditorFooter>
        </div>
    );
}

export default function renderAppearance(this: void, props: EditorContext) {
    return <AppearancePage {...props} key={props.path} />;
}
