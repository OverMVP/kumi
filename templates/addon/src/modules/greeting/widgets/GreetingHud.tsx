import { Extensions } from "@kumi/core";
import { computed, ref, storeToRefs } from "@kumi/state";
import styles from "@kumi/styles/modules/greeting/ui/Greeting";
import { useWindow } from "@kumi/wow";
import { Button } from "../../../shared/ui/Button";
import { Glyph } from "../../../shared/ui/Glyph";
import { useGreetingStore } from "../model/greeting.store";
import { GreetingCard } from "../ui/GreetingCard";

/**
 * The on-screen panel. The greeting module lists it in `views`, so Kumi mounts it while the module runs.
 * Plugins add rows to its footer through the "hud.footer" extension point.
 */
export function GreetingHud() {
    const greeting = useGreetingStore();
    const window = useWindow();
    const { message, money, notice, opacity, showHud, waves, x, y } = storeToRefs(greeting);
    const dragging = ref<{ x: number; y: number } | undefined>(undefined);

    function move(dx: number, dy: number) {
        dragging.value = { x: greeting.x + dx, y: greeting.y + dy };
    }

    function drop(dx: number, dy: number) {
        dragging.value = undefined;
        greeting.moveHud(greeting.x + dx, greeting.y + dy);
    }

    const anchor = computed(() => {
        const preview = dragging.value;
        return { point: "TOP" as const, x: preview?.x ?? x.value, y: preview?.y ?? y.value };
    });

    return (
        <div className={styles.hud} anchor={anchor} shown={showHud} opacity={computed(() => opacity.value / 100)}>
            <div className={styles.hudHeader}>
                <button
                    unstyled
                    className={styles.grip}
                    ariaLabel="Move"
                    onMove={move}
                    onMoveEnd={drop}
                    onMoveCancel={() => {
                        dragging.value = undefined;
                    }}
                >
                    <Glyph name="Grip" />
                </button>
                <span className={styles.hudTitle} value="__ADDON_NAME__" />
                <Button
                    className={styles.iconButton}
                    accessibleLabel="Settings"
                    onClick={() => {
                        window.toggle();
                    }}
                >
                    <Glyph name="Gear" />
                </Button>
            </div>
            <GreetingCard message={message} money={money} waves={waves} notice={notice} />
            <div className={styles.footer}>
                <Button primary label="Wave" onClick={greeting.wave} />
                <div className={styles.spacer} />
                <Extensions name="hud.footer" />
            </div>
        </div>
    );
}
