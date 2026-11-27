import type { Binding, FocusRef } from "@kumi/core";
import type { ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Toggle } from "../../../../shared/ui/Toggle";

interface SwitchRowProps {
    readonly label: string;
    readonly value: ReadonlyRef<boolean>;
    readonly disabled?: Binding<boolean>;
    readonly ref?: FocusRef;
    onChange(this: void, value: boolean): void;
    onBlur?(this: void): void;
}

export function SwitchRow(props: SwitchRowProps) {
    return (
        <div className={styles.setting}>
            <span className={styles.settingLabel} value={props.label} />
            <div className={styles.spacer} />
            <Toggle {...props} />
        </div>
    );
}
