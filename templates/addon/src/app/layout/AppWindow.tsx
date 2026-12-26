import { computed, storeToRefs } from "@kumi/state";
import { RouterView } from "@kumi/router";
import styles from "@/app/layout/AppWindow.module.css";
import { useWindow } from "@kumi/wow";
import { Button } from "../../shared/ui/Button";
import { Glyph } from "../../shared/ui/Glyph";

/** The frame of the addon window: title, page tabs and the active page. */
export function AppWindow() {
    const window = useWindow();
    // storeToRefs gives refs, so the tab list follows pages that plugins add later.
    const { pages, path } = storeToRefs(window);
    return (
        <div fullWidth className={styles.window}>
            <div className={styles.header}>
                <span className={styles.title} value="__ADDON_NAME__" />
                <button unstyled className={styles.close} onClick={window.close}>
                    <Glyph name="Close" />
                </button>
            </div>
            <div className={styles.tabs}>
                {pages.value.map((page) => {
                    const isSelected = computed(() => path.value === page.path);
                    return (
                        <Button
                            key={page.path}
                            label={page.title}
                            checked={isSelected}
                            onClick={() => {
                                window.navigate(page.path);
                            }}
                        />
                    );
                })}
            </div>
            <div className={styles.content}>
                <RouterView className={styles.page} />
            </div>
        </div>
    );
}
