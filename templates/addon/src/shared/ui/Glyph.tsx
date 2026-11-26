import type { ClassNames } from "@kumi/core";
import styles from "@kumi/styles/shared/ui/Controls";
import { artwork } from "../api/native-art";

export function Glyph({ name, size, classes }: { name: string; size: number; classes?: ClassNames }) {
    return <image width={size} height={size} src={artwork(name)} className={classes ?? styles.glyph} nativePixelSnap={false} />;
}
