import { jsxList, type NodeRef, type UIElement } from "@kumi/core";
import type { RoutePath } from "@kumi/routes/paths";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { Glyph } from "../../../shared/ui/Glyph";

interface EditorLayoutProps {
    readonly path: ReadonlyRef<RoutePath | undefined>;
    readonly pages: ReadonlyRef<readonly UIElement[]>;
    readonly ref?: NodeRef<"frame">;
    navigate(this: void, path: RoutePath): void;
    close(this: void): void;
}

export function EditorLayout(props: EditorLayoutProps) {
    return (
        <div fullWidth className={styles.editor} nodeRef={props.ref}>
            <div nativeRoundedArt className={styles.header}>
                <span className={styles.brand}>KUMI DEMO</span>
                <span className={styles.title}>Quick bar</span>
                <Button width={26} height={26} accessibleLabel="Close" onClick={props.close} classes={styles.close}>
                    <Glyph name="Close" size={17} />
                </Button>
            </div>
            <div className={styles.rule} />
            <div className={styles.tabs}>
                <Button width={86} label="Actions" checked={computed(() => props.path.value === "/actions")}
                    onClick={() => props.navigate("/actions")} />
                <Button width={108} label="Appearance" checked={computed(() => props.path.value === "/appearance")}
                    onClick={() => props.navigate("/appearance")} />
            </div>
            {jsxList(() => props.pages.value)}
        </div>
    );
}
