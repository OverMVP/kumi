import type { ClassNames, NodeRef } from "@kumi/core";
import styles from "@kumi/styles/shared/ui/Controls";
import { artwork } from "../api/native-art";
import closeIcon from "../assets/close.png";

interface GlyphProps {
    readonly name: string;
    readonly size: number;
    readonly classes?: ClassNames;
    readonly ref?: NodeRef<"image">;
}

export function Glyph(props: GlyphProps) {
    return <image width={props.size} height={props.size} src={props.name === "Close" ? closeIcon : artwork(props.name)}
        className={props.classes ?? styles.glyph} nodeRef={props.ref} nativePixelSnap={false} />;
}
