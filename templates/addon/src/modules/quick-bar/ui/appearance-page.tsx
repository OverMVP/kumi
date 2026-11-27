import type { NodeRef } from "@kumi/core";
import { useForm } from "@kumi/form";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { RangeInput } from "../../../shared/ui/RangeInput";
import { Toggle } from "../../../shared/ui/Toggle";
import { appearanceDefaults, type Appearance } from "../model/state";
import type { EditorContext } from "./editor-context";
import { EditorShell } from "./editor-shell";

interface RangeSettingProps {
    readonly label: string;
    readonly value: ReadonlyRef<number>;
    readonly min: number;
    readonly max: number;
    readonly suffix?: string;
    readonly locked: ReadonlyRef<boolean>;
    readonly ref?: NodeRef<"frame">;
    onChange(this: void, value: number): void;
}

function RangeSetting(props: RangeSettingProps) {
    return (
        <div className={styles.setting} nodeRef={props.ref}>
            <span className={styles.settingLabel} value={props.label} />
            <RangeInput width={254} min={props.min} max={props.max} label={props.label}
                value={props.value} disabled={props.locked} onChange={props.onChange} />
            <div className={styles.chip}>
                <span className={styles.settingValue} value={computed(() => String(props.value.value) + (props.suffix ?? ""))} />
            </div>
        </div>
    );
}

export function AppearancePage(props: EditorContext) {
    const form = useForm<Appearance>({ defaultValues: appearanceDefaults(), values: props.store });
    const message = computed(() => props.locked.value ? "Editing resumes after combat."
        : form.issues.value[0]?.message ?? "Changes saved");

    const slots = form.register("count");
    const size = form.register("size");
    const opacity = form.register("opacity");
    const vertical = form.register("vertical");
    const reduceMotion = form.register("reducedMotion");

    const reset = <Button width={72} label="Reset" disabled={props.locked} onClick={() => { form.reset(); }} />;

    return (
        <EditorShell context={props} feedback={message} footerActions={reset} ref={props.ref}>
            <div className={styles.appearance}>
                <RangeSetting label="Slots" value={slots.value} min={1} max={10} locked={props.locked} onChange={slots.onChange} />
                <RangeSetting label="Icon size" value={size.value} min={26} max={54} locked={props.locked} onChange={size.onChange} />
                <RangeSetting label="Opacity" value={opacity.value} min={30} max={100} suffix="%" locked={props.locked} onChange={opacity.onChange} />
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
                    <Toggle label="Reduce motion" checked={reduceMotion.value} disabled={props.locked}
                        onChange={reduceMotion.onChange} />
                </div>
            </div>
        </EditorShell>
    );
}
