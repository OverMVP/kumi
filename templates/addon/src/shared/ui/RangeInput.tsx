import type { Binding, NodeRef } from "@kumi/core";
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
    ref?: NodeRef<"range">;
    onChange(this: void, value: number): void;
}

export function RangeInput(props: RangeInputProps) {
    return <input type="range" hideLabel width={props.width} height={24} min={props.min} max={props.max} step={1}
        label={props.label} value={props.value} disabled={props.disabled} nodeRef={props.ref} onChange={props.onChange} />;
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
