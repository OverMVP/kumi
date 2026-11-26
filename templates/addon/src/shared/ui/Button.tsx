
import type { Binding, ClassNames, ElementRef, UINode } from "@kumi/core";
import styles from "@kumi/styles/shared/ui/Controls";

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

export function Button({ width, height = 28, label, accessibleLabel, checked, disabled, classes, onClick, ref, children }: ButtonProps) {
    const ariaLabel = accessibleLabel ?? (typeof label === "string" ? label : undefined);
    return (
        <button unstyled width={width} height={height} ariaLabel={ariaLabel} checked={checked}
            disabled={disabled} onClick={onClick} ref={ref} className={classes ?? styles.control}>
            {label === undefined ? children : <span width={width - 8} height={height} align="CENTER" value={label} />}
        </button>
    );
}
