import type { Binding, FocusRef } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { focusNodeRef } from "../../../../shared/ui/focus-ref";

interface RangeSliderProps {
    readonly label: string;
    readonly value: ReadonlyRef<number>;
    readonly min: number;
    readonly max: number;
    readonly step?: number;
    readonly suffix?: string;
    readonly disabled?: Binding<boolean>;
    readonly ref?: FocusRef;
    onChange(this: void, value: number): void;
    onBlur?(this: void): void;
}

export function RangeSlider(props: RangeSliderProps) {
    return (
        <div className={styles.setting}>
            <span className={styles.settingLabel} value={props.label} />
            <input type="range" hideLabel width={styles.appearanceSlider.width} height={styles.appearanceSlider.height}
                min={props.min} max={props.max} step={props.step} label={props.label} value={props.value}
                disabled={props.disabled} nodeRef={focusNodeRef<"range">(props.ref)} onChange={props.onChange} onCommit={props.onBlur} />
            <div className={styles.chip}>
                <span className={styles.settingValue} value={computed(() => String(props.value.value) + (props.suffix ?? ""))} />
            </div>
        </div>
    );
}
