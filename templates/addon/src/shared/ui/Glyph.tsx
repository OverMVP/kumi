import type { ClassNames, NodeRef } from "@kumi/core";
import styles from "@kumi/styles/shared/ui/Controls";
import { artwork } from "../api/native-art";
import closeIcon from "../assets/close.png";

export type GlyphName = "Close" | "Gear" | "Grip" | "Dot" | "Search";

interface GlyphProps {
    readonly name: GlyphName;
    readonly className?: ClassNames;
    readonly ref?: NodeRef<"image">;
}

/** A small icon from Assets/Art. Size and color it with a class. */
export function Glyph(props: GlyphProps) {
    const source = props.name === "Close" ? closeIcon : artwork(props.name);
    return (
        <image src={source} className={props.className ?? styles.glyph} nodeRef={props.ref} nativePixelSnap={false} />
    );
}
