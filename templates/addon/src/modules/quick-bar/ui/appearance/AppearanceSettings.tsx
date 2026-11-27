import type { NodeRef } from "@kumi/core";
import type { FormBinding } from "@kumi/form";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../../shared/ui/Button";
import { RangeInput } from "../../../../shared/ui/RangeInput";
import { Toggle } from "../../../../shared/ui/Toggle";

interface SettingProps<Value> {
    readonly field: FormBinding<Value>;
    readonly locked: ReadonlyRef<boolean>;
    readonly ref?: NodeRef<"frame">;
}

interface RangeSettingProps extends SettingProps<number> {
    readonly label: string;
    readonly min: number;
    readonly max: number;
    readonly suffix?: string;
}

export function RangeSetting(props: RangeSettingProps) {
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

export function OrientationSetting(props: SettingProps<boolean>) {
    const { field } = props;
    return (
        <div className={styles.setting} nodeRef={props.ref}>
            <span className={styles.settingLabel}>Orientation</span>
            <Button width={123} label="Horizontal" checked={computed(() => !field.value.value)}
                disabled={props.locked} onClick={() => field.onChange(false)} />
            <Button width={123} label="Vertical" checked={field.value} disabled={props.locked} onClick={() => field.onChange(true)} />
        </div>
    );
}

export function MotionSetting(props: SettingProps<boolean>) {
    return (
        <div className={styles.setting} nodeRef={props.ref}>
            <span className={styles.settingLabel}>Reduce motion</span>
            <div className={styles.spacer} />
            <Toggle field={props.field} label="Reduce motion" disabled={props.locked} />
        </div>
    );
}
