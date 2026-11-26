
import type { Binding, ClassNames, ElementRef, ReadonlyRef, RuntimeScope, UINode } from "@kumi/core";
import { useAnimation } from "@kumi/wow";
import { presets } from "@kumi/animation";
import styles from "../../build/bar.styles";
import { emptyIcon } from "./actions";

interface ButtonProps {
    width: number;
    height?: number;
    label?: Binding<string>;
    accessibleLabel?: string;
    checked?: Binding<boolean>;
    disabled?: Binding<boolean>;
    classes?: ClassNames;
    onClick(this: void): void;
    ref?: ElementRef<"button">;
    children?: UINode;
}

export function Control({ width, height = 28, label, accessibleLabel, checked, disabled, classes, onClick, ref, children }: ButtonProps) {
    const ariaLabel = accessibleLabel ?? (typeof label === "string" ? label : undefined);
    return (
        <button unstyled width={width} height={height} ariaLabel={ariaLabel} checked={checked}
            disabled={disabled} onClick={onClick} ref={ref} className={classes ?? styles.control}>
            {label === undefined ? children : <span width={width - 8} height={height} align="CENTER" value={label} />}
        </button>
    );
}

const placeholder = { path: "Interface\\Icons\\INV_Misc_QuestionMark" };

export function ActionIcon({ size, scope, read, reduced }: {
    size: number;
    scope: RuntimeScope;
    read(this: void): number | undefined;
    reduced?: ReadonlyRef<boolean>;
}) {
    const feedback = useAnimation(presets.popIn(), { motion: () => reduced?.value === true ? "reduced" : "full" });
    let stop: (() => void) | undefined;
    return <image width={size} height={size} src={placeholder} ref={texture => {
        stop?.();
        stop = undefined;
        feedback.ref(texture);
        if (texture === undefined) return;
        let previous: number | undefined;
        const watched = scope.watchEffect(() => {
            const icon = read() ?? emptyIcon;
            texture.SetTexture(icon);
            texture.SetAlpha(icon === emptyIcon ? 0.26 : 1);
            if (previous !== undefined && previous !== icon) feedback.play();
            previous = icon;
        });
        if (watched.ok) stop = watched.value;
    }} />;
}
