import type { Binding, ClassNames, NodeRef, UINode } from "@kumi/core";
import styles from "@kumi/styles/shared/ui/Controls";

interface ButtonProps {
    readonly label?: Binding<string>;
    readonly accessibleLabel?: string;
    readonly checked?: Binding<boolean>;
    readonly disabled?: Binding<boolean>;
    readonly directKeyedLayout?: true;
    readonly className?: ClassNames;
    readonly ref?: NodeRef<"button">;
    readonly children?: UINode;
    onClick(this: void): void;
    onReceiveDrag?(this: void): void;
}

export function Button(props: ButtonProps) {
    const { label, accessibleLabel, checked, disabled, className, onClick, children } = props;
    const ariaLabel = accessibleLabel ?? (typeof label === "string" ? label : undefined);
    return (
        <button unstyled ariaLabel={ariaLabel} checked={checked} disabled={disabled}
            onClick={onClick} onReceiveDrag={props.onReceiveDrag} nodeRef={props.ref}
            directKeyedLayout={props.directKeyedLayout} className={className ?? styles.control}>
            {label === undefined ? children : <span className={styles.buttonLabel} value={label} />}
        </button>
    );
}
