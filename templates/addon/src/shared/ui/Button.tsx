import type { Binding, NodeRef, StyleClass, UINode } from "@kumi/core";
import styles from "@kumi/styles/shared/ui/Controls";

interface ButtonProps {
    readonly label?: Binding<string>;
    readonly checked?: Binding<boolean>;
    readonly disabled?: Binding<boolean>;
    readonly shown?: Binding<boolean>;
    readonly primary?: boolean;
    /** One extra class for this button, added after the base style. */
    readonly className?: string | StyleClass;
    readonly children?: UINode;
    readonly ref?: NodeRef<"button">;
    onClick(this: void): void;
}

/** A text or icon button. Pass `label` for text, or children for an icon. */
export function Button(props: ButtonProps) {
    const base = props.primary === true ? styles.primary : styles.button;
    return (
        <button
            unstyled
            checked={props.checked}
            disabled={props.disabled}
            shown={props.shown}
            className={props.className === undefined ? base : [base, props.className]}
            nodeRef={props.ref}
            onClick={props.onClick}
        >
            {props.label === undefined ? props.children : <span className={styles.label} value={props.label} />}
        </button>
    );
}
