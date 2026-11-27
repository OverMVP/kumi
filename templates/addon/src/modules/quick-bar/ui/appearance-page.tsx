import type { NodeRef } from "@kumi/core";
import { useForm, type FormBinding } from "@kumi/form";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { RangeInput } from "../../../shared/ui/RangeInput";
import { Toggle } from "../../../shared/ui/Toggle";
import { appearanceDefaults, appearanceRanges, type Appearance } from "../domain/appearance";
import type { EditorContext } from "./editor-context";
import { EditorShell } from "./editor-shell";

interface RangeSettingProps {
    readonly label: string;
    readonly field: FormBinding<number>;
    readonly min: number;
    readonly max: number;
    readonly suffix?: string;
    readonly locked: ReadonlyRef<boolean>;
    readonly ref?: NodeRef<"frame">;
}

function RangeSetting(props: RangeSettingProps) {
    const { field } = props;
    return (
        <div className={styles.setting} nodeRef={props.ref}>
            <span className={styles.settingLabel} value={props.label} />
            <RangeInput width={254} min={props.min} max={props.max} label={props.label}
                value={field.value} disabled={props.locked} onChange={field.onChange} />
            <div className={styles.chip}>
                <span className={styles.settingValue} value={computed(() => String(field.value.value) + (props.suffix ?? ""))} />
            </div>
        </div>
    );
}

export function AppearancePage(props: EditorContext) {
    const form = useForm<Appearance>({ defaultValues: appearanceDefaults(), values: props.store });
    const message = computed(() => props.locked.value ? "Editing resumes after combat."
        : form.issues.value[0]?.message ?? "Changes saved");

    const { register } = form;
    const vertical = register("vertical");

    const reset = <Button width={72} label="Reset" disabled={props.locked} onClick={() => { form.reset(); }} />;

    return (
        <EditorShell context={props} feedback={message} footerActions={reset} ref={props.ref}>
            <div className={styles.appearance}>
                <RangeSetting field={register("count")} label="Slots" {...appearanceRanges.count} locked={props.locked} />
                <RangeSetting field={register("size")} label="Icon size" {...appearanceRanges.size} locked={props.locked} />
                <RangeSetting field={register("opacity")} label="Opacity" {...appearanceRanges.opacity} suffix="%" locked={props.locked} />
                <div className={styles.setting}>
                    <span className={styles.settingLabel}>Orientation</span>
                    <Button width={123} label="Horizontal" checked={computed(() => !vertical.value.value)}
                        disabled={props.locked} onClick={() => vertical.onChange(false)} />
                    <Button width={123} label="Vertical" checked={vertical.value}
                        disabled={props.locked} onClick={() => vertical.onChange(true)} />
                </div>
                <div className={styles.setting}>
                    <span className={styles.settingLabel}>Reduce motion</span>
                    <div className={styles.spacer} />
                    <Toggle field={register("reducedMotion")} label="Reduce motion" disabled={props.locked} />
                </div>
            </div>
        </EditorShell>
    );
}
