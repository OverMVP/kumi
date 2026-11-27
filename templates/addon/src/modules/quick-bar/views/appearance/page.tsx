import { useForm } from "@kumi/form";
import { computed } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../../shared/ui/Button";
import { appearanceRanges, defaultAppearance, type Appearance } from "../../domain/appearance";
import { MotionSetting, OrientationSetting, RangeSetting } from "../../ui/appearance/AppearanceSettings";
import type { EditorContext } from "../../ui/editor-context";
import { EditorShell } from "../../ui/editor-shell";

export function AppearancePage(props: EditorContext) {
    const form = useForm<Appearance>({ defaultValues: defaultAppearance, values: props.store });
    const { register } = form;
    const feedback = computed(() => props.locked.value ? "Editing resumes after combat."
        : form.issues.value[0]?.message ?? "Changes saved");
    const reset = <Button width={72} label="Reset" disabled={props.locked} onClick={() => { form.reset(); }} />;

    return (
        <EditorShell context={props} feedback={feedback} footerActions={reset} ref={props.ref}>
            <div className={styles.appearance}>
                <RangeSetting field={register("count")} label="Slots" {...appearanceRanges.count} locked={props.locked} />
                <RangeSetting field={register("size")} label="Icon size" {...appearanceRanges.size} locked={props.locked} />
                <RangeSetting field={register("opacity")} label="Opacity" {...appearanceRanges.opacity} suffix="%" locked={props.locked} />
                <OrientationSetting field={register("vertical")} locked={props.locked} />
                <MotionSetting field={register("reducedMotion")} locked={props.locked} />
            </div>
        </EditorShell>
    );
}

export default function renderAppearance(this: void, props: EditorContext) {
    return <AppearancePage {...props} />;
}
