import { useForm } from "@kumi/form";
import { computed } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../../shared/ui/Button";
import { DEFAULT_APPEARANCE, type Appearance } from "../../domain/appearance";
import { APPEARANCE_FIELDS, APPEARANCE_TEXT } from "../../model/appearance-controls";
import { OrientationPicker } from "../../ui/appearance/OrientationPicker";
import { RangeSlider } from "../../ui/appearance/RangeSlider";
import { SwitchRow } from "../../ui/appearance/SwitchRow";
import type { EditorContext } from "../../ui/editor-context";
import { EditorFooter } from "../../ui/EditorFooter";

export function AppearancePage(props: EditorContext) {
    const form = useForm<Appearance>({ defaultValues: DEFAULT_APPEARANCE, values: props.store });
    const { register } = form;
    const { locked } = props;
    const feedback = computed(() => locked.value ? APPEARANCE_TEXT.locked
        : form.issues.value[0]?.message ?? APPEARANCE_TEXT.saved);
    const reset = <Button width={styles.resetButton.width} label={APPEARANCE_TEXT.reset} disabled={locked}
        onClick={() => { form.reset(); }} />;

    return (
        <div directKeyedLayout className={styles.page} shown={props.shown} nodeRef={props.ref}>
            <div className={styles.appearance}>
                <RangeSlider {...register("count")} {...APPEARANCE_FIELDS.count} disabled={locked} />
                <RangeSlider {...register("size")} {...APPEARANCE_FIELDS.size} disabled={locked} />
                <RangeSlider {...register("opacity")} {...APPEARANCE_FIELDS.opacity} disabled={locked} />
                <OrientationPicker {...register("vertical")} {...APPEARANCE_FIELDS.vertical} disabled={locked} />
                <SwitchRow {...register("reducedMotion")} {...APPEARANCE_FIELDS.reducedMotion} disabled={locked} />
            </div>
            <EditorFooter feedback={feedback}>{reset}</EditorFooter>
        </div>
    );
}

export default function renderAppearance(this: void, props: EditorContext) {
    return <AppearancePage {...props} key={props.path} />;
}
