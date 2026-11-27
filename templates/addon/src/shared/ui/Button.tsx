
import type { Binding, ClassNames, NodeRef, UINode } from "@kumi/core";
import styles from "@kumi/styles/shared/ui/Controls";

interface ButtonProps {
    readonly width?: number;
    height?: number;
    label?: Binding<string>;
    accessibleLabel?: string;
    checked?: Binding<boolean>;
    disabled?: Binding<boolean>;
    directKeyedLayout?: true;
    classes?: ClassNames;
    onClick(this: void): void;
    onReceiveDrag?(this: void): void;
    ref?: NodeRef<"button">;
    children?: UINode;
}

export function Button(props: ButtonProps) {
    const { width, height = 28, label, accessibleLabel, checked, disabled, classes, onClick, children } = props;
    const ariaLabel = accessibleLabel ?? (typeof label === "string" ? label : undefined);
    return (
        <button unstyled width={width} height={height} ariaLabel={ariaLabel} checked={checked}
            disabled={disabled} onClick={onClick} onReceiveDrag={props.onReceiveDrag} nodeRef={props.ref}
            directKeyedLayout={props.directKeyedLayout} className={classes ?? styles.control}>
            {label === undefined ? children : <span width={width === undefined ? undefined : width - 8} height={height} align="CENTER" value={label} />}
        </button>
    );
}
