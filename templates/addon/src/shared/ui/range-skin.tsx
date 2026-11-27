import type { AppTheme } from "@kumi/wow";
import styles from "@kumi/styles/shared/ui/Controls";
import { Glyph } from "./Glyph";

/** How range sliders draw their track, fill and thumb. */
export const rangeSkin: NonNullable<AppTheme["rangeSkin"]> = {
    control: styles.slider,
    caption: styles.sliderCaption,
    thumbSize: 16,
    render: () => ({
        track: <div fullWidth anchor={{ point: "CENTER" }} className={styles.track} />,
        fill: <div fullWidth anchor={{ point: "CENTER" }} className={styles.fill} />,
        thumb: <Glyph name="Dot" className={styles.thumb} />,
    }),
};
