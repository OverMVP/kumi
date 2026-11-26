import type { Binding, NodeRef, UIElement } from "@kumi/core";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { Glyph } from "../../../shared/ui/Glyph";
import type { EditorContext } from "./editor-context";

interface EditorShellProps {
    readonly context: EditorContext;
    readonly content: UIElement;
    readonly feedback: Binding<string>;
    readonly footerActions: UIElement;
    readonly ref?: NodeRef<"frame">;
}

export function EditorShell(props: EditorShellProps) {
    const { context } = props;
    return (
        <div className={styles.editor} nodeRef={props.ref}>
            <div nativeRoundedArt className={styles.header}>
                <span className={styles.brand}>KUMI DEMO</span>
                <span className={styles.title}>Quick bar</span>
                <Button width={26} height={26} accessibleLabel="Close" onClick={context.close} classes={styles.close}>
                    <Glyph name="Close" size={17} />
                </Button>
            </div>
            <div className={styles.rule} />
            <div className={styles.tabs}>
                <Button width={86} label="Actions" checked={context.path === "/actions"} onClick={() => context.navigate("/actions")} />
                <Button width={108} label="Appearance" checked={context.path === "/appearance"} onClick={() => context.navigate("/appearance")} />
            </div>
            {props.content}
            <div className={styles.footer}>
                <span className={styles.feedback} value={props.feedback} />
                {props.footerActions}
            </div>
        </div>
    );
}
