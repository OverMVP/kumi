import type { Binding } from "@kumi/core";
import type { ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/shared/ui/Controls";

interface SliderProps {
    readonly label: string;
    readonly value: ReadonlyRef<number>;
    readonly min: number;
    readonly max: number;
    readonly step?: number;
    readonly disabled?: Binding<boolean>;
    onChange(this: void, value: number): void;
    onBlur?(this: void): void;
}

/** A range slider. The app theme draws its track and thumb. */
export function Slider(props: SliderProps) {
    return (
        <input
            type="range"
            hideLabel
            className={styles.slider}
            label={props.label}
            min={props.min}
            max={props.max}
            step={props.step}
            value={props.value}
            disabled={props.disabled}
            onChange={props.onChange}
            onCommit={props.onBlur}
        />
    );
}
