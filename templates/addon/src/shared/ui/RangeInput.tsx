import type { Binding } from "@kumi/core";
import type { NativeViewOptions } from "@kumi/wow";
import styles from "@kumi/styles/shared/ui/Controls";
import { Glyph } from "./Glyph";

interface RangeInputProps {
    label: string;
    width: number;
    min: number;
    max: number;
    value: Binding<number>;
    disabled?: Binding<boolean>;
    onChange(this: void, value: number): void;
}

export function RangeInput({ label, width, min, max, value, disabled, onChange }: RangeInputProps) {
    return <input type="range" hideLabel width={width} height={24} min={min} max={max} step={1} label={label}
        value={value} disabled={disabled} onChange={onChange} />;
}

export const rangeSkin: NonNullable<NativeViewOptions["rangeSkin"]> = {
    control: styles.slider,
    caption: styles.rangeCaption,
    thumbSize: 16,
    render: () => ({
        track: <div fullWidth anchor={{ point: "CENTER" }} className={styles.track} />,
        fill: <div fullWidth anchor={{ point: "CENTER" }} className={styles.fill} />,
        thumb: <Glyph name="Dot" size={16} classes={styles.thumb} />,
    }),
};
