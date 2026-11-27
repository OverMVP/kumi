import type { Binding, NodeRef, UINode } from "@kumi/core";
import type { RoutePath } from "@kumi/routes/paths";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { Glyph } from "../../../shared/ui/Glyph";
import type { EditorContext } from "./editor-context";

interface EditorHeaderProps {
    readonly ref?: NodeRef<"frame">;
    close(this: void): void;
}

function EditorHeader(props: EditorHeaderProps) {
    return (
        <div nativeRoundedArt className={styles.header} nodeRef={props.ref}>
            <span className={styles.brand}>KUMI DEMO</span>
            <span className={styles.title}>Quick bar</span>
            <Button width={26} height={26} accessibleLabel="Close" onClick={props.close} classes={styles.close}>
                <Glyph name="Close" size={17} />
            </Button>
        </div>
    );
}

interface EditorTabsProps {
    readonly path: RoutePath;
    readonly ref?: NodeRef<"frame">;
    navigate(this: void, path: RoutePath): void;
}

function EditorTabs(props: EditorTabsProps) {
    return (
        <div className={styles.tabs} nodeRef={props.ref}>
            <Button width={86} label="Actions" checked={props.path === "/actions"} onClick={() => props.navigate("/actions")} />
            <Button width={108} label="Appearance" checked={props.path === "/appearance"}
                onClick={() => props.navigate("/appearance")} />
        </div>
    );
}

interface EditorFooterProps {
    readonly feedback: Binding<string>;
    readonly children?: UINode;
    readonly ref?: NodeRef<"frame">;
}

function EditorFooter(props: EditorFooterProps) {
    return (
        <div className={styles.footer} nodeRef={props.ref}>
            <span className={styles.feedback} value={props.feedback} />
            {props.children}
        </div>
    );
}

interface EditorShellProps {
    readonly context: EditorContext;
    readonly children?: UINode;
    readonly feedback: Binding<string>;
    readonly footerActions: UINode;
    readonly ref?: NodeRef<"frame">;
}

export function EditorShell(props: EditorShellProps) {
    const { context } = props;
    return (
        <div className={styles.editor} nodeRef={props.ref}>
            <EditorHeader close={context.close} />
            <div className={styles.rule} />
            <EditorTabs path={context.path} navigate={context.navigate} />
            {props.children}
            <EditorFooter feedback={props.feedback}>{props.footerActions}</EditorFooter>
        </div>
    );
}
