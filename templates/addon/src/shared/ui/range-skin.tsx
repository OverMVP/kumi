import type { NativeViewOptions } from "@kumi/wow";
import styles from "@kumi/styles/shared/ui/Controls";
import { Glyph } from "./Glyph";

export const RANGE_SKIN: NonNullable<NativeViewOptions["rangeSkin"]> = {
    control: styles.slider,
    caption: styles.rangeCaption,
    thumbSize: 16,
    render: () => ({
        track: <div fullWidth anchor={{ point: "CENTER" }} className={styles.track} />,
        fill: <div fullWidth anchor={{ point: "CENTER" }} className={styles.fill} />,
        thumb: <Glyph name="Dot" size={16} classes={styles.thumb} />,
    }),
};
