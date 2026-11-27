import type { NativeIntrinsicElements, NodeRef } from "@kumi/core";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Glyph } from "../../../../shared/ui/Glyph";

type Placement = Pick<NativeIntrinsicElements["button"], "width" | "height" | "anchor">;

interface HudControlProps {
    readonly placement: Placement;
    readonly label: string;
    readonly glyph: "Grip" | "Gear";
    readonly ref?: NodeRef<"button">;
    onClick?(this: void): void;
    onMove?(this: void, x: number, y: number): void;
    onMoveEnd?(this: void, x: number, y: number): void;
    onMoveCancel?(this: void): void;
}

export function HudControl(props: HudControlProps) {
    return (
        <button {...props.placement} unstyled nativeRoundedArt className={styles.hudControl} ariaLabel={props.label}
            nodeRef={props.ref} onClick={props.onClick} onMove={props.onMove} onMoveEnd={props.onMoveEnd} onMoveCancel={props.onMoveCancel}>
            <Glyph name={props.glyph} size={20} />
        </button>
    );
}
