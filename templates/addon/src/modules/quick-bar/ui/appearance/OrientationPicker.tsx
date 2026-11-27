import type { Binding, FocusRef } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import controls from "@kumi/styles/shared/ui/Controls";
import { Button } from "../../../../shared/ui/Button";
import { focusNodeRef } from "../../../../shared/ui/focus-ref";

interface OrientationPickerProps {
    readonly label: string;
    readonly horizontalLabel: string;
    readonly verticalLabel: string;
    readonly value: ReadonlyRef<boolean>;
    readonly disabled?: Binding<boolean>;
    readonly ref?: FocusRef;
    onChange(this: void, vertical: boolean): void;
    onBlur?(this: void): void;
}

export function OrientationPicker(props: OrientationPickerProps) {
    function select(vertical: boolean) {
        props.onChange(vertical);
        props.onBlur?.();
    }
    return (
        <div className={styles.setting}>
            <span className={styles.settingLabel} value={props.label} />
            <Button className={[controls.control, styles.orientationOption]} label={props.horizontalLabel} checked={computed(() => !props.value.value)}
                disabled={props.disabled} onClick={() => select(false)} ref={focusNodeRef<"button">(props.ref)} />
            <Button className={[controls.control, styles.orientationOption]} label={props.verticalLabel} checked={props.value}
                disabled={props.disabled} onClick={() => select(true)} />
        </div>
    );
}
