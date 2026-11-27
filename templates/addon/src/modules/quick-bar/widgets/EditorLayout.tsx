import type { Binding, NodeRef, UIElement } from "@kumi/core";
import { useNavigation } from "@kumi/router";
import type { RoutePath } from "@kumi/routes/paths";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import controls from "@kumi/styles/shared/ui/Controls";
import { Button } from "../../../shared/ui/Button";
import { Glyph } from "../../../shared/ui/Glyph";

export interface EditorPage {
    readonly path: RoutePath;
    readonly shown: Binding<boolean>;
    readonly content: UIElement;
}

interface EditorLayoutProps {
    readonly pages: ReadonlyRef<readonly EditorPage[]>;
    readonly ref?: NodeRef<"frame">;
    close(this: void): void;
}

export function EditorLayout(props: EditorLayoutProps) {
    const navigation = useNavigation<RoutePath>();
    if (!navigation.ok) throw new Error(navigation.reason);
    const { path, navigate } = navigation.value;
    return (
        <div fullWidth className={styles.editor} nodeRef={props.ref}>
            <div className={styles.header}>
                <span className={styles.brand}>KUMI DEMO</span>
                <span className={styles.title}>Quick bar</span>
                <Button className={styles.close} accessibleLabel="Close" onClick={props.close}>
                    <Glyph name="Close" size={17} />
                </Button>
            </div>
            <div className={styles.rule} />
            <div className={styles.tabs}>
                <Button className={[controls.control, styles.actionsTab]} label="Actions" checked={computed(() => path.value === "/main")}
                    onClick={() => navigate("/main")} />
                <Button className={[controls.control, styles.appearanceTab]} label="Appearance" checked={computed(() => path.value === "/appearance")}
                    onClick={() => navigate("/appearance")} />
            </div>
            <div className={styles.pageDeck}>
                {props.pages.value.map(page => (
                    <div key={page.path} className={styles.page} shown={page.shown}>
                        {page.content}
                    </div>
                ))}
            </div>
        </div>
    );
}
