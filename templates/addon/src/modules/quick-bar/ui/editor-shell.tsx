import type { UIElement } from "@kumi/core";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { Glyph } from "../../../shared/ui/Glyph";
import type { EditorContext } from "./editor-context";

export function editorShell(context: EditorContext, content: UIElement, footer: UIElement) {
    return (
        <div className={styles.editor}>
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
            {content}
            {footer}
        </div>
    );
}
