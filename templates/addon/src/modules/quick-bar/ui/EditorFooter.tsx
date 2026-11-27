import type { Binding, NodeRef, UINode } from "@kumi/core";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";

interface EditorFooterProps {
    readonly feedback: Binding<string>;
    readonly children?: UINode;
    readonly ref?: NodeRef<"frame">;
}

export function EditorFooter(props: EditorFooterProps) {
    return (
        <div className={styles.footer} nodeRef={props.ref}>
            <span className={styles.feedback} value={props.feedback} />
            {props.children}
        </div>
    );
}
