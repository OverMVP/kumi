import type { NodeRef, Result, UIElement } from "@kumi/core";
import { computed, ref, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { reportNativeError } from "../../../../shared/api/errors";
import { useActionBarLayout, type ActionBarPosition } from "../../api/hud";
import { SLOT_KEYS } from "../../domain/slots";
import type { BarStore } from "../../model/quick-bar.store";
import { HudActionSlot } from "./HudActionSlot";
import { HudControl } from "./HudControl";

interface QuickBarHudProps {
    readonly store: BarStore;
    readonly pixel: ReadonlyRef<number>;
    readonly cooldownRevision: ReadonlyRef<number>;
    readonly ref?: NodeRef<"frame">;
    refresh(this: void): Result<void>;
    edit(this: void): void;
}

export function QuickBarHud(props: QuickBarHudProps) {
    const { store, pixel } = props;
    const count = store.field("count");
    const opacity = store.field("opacity");
    const reduced = store.field("reducedMotion");
    const moving = ref<ActionBarPosition | undefined>(undefined);
    const layout = useActionBarLayout({
        count,
        slotSize: store.field("size"),
        vertical: store.field("vertical"),
        x: store.field("x"),
        y: store.field("y"),
        preview: moving,
        pixel,
        gap: styles.hudLayout.columnGap,
        padding: styles.hudLayout.padding,
        controlSize: styles.hudControl.width,
        controlGap: styles.hudLayout.rowGap,
        iconInsetPixels: 2,
    });
    let origin: ActionBarPosition | undefined;

    function repaint() {
        const updated = props.refresh();
        if (!updated.ok) reportNativeError(updated.reason);
    }

    function position(x: number, y: number): ActionBarPosition {
        const start = origin ??= { x: store.appearance.x, y: store.appearance.y };
        return { x: start.x + x, y: start.y + y };
    }

    function move(x: number, y: number) {
        moving.value = position(x, y);
        repaint();
    }

    function cancelMove() {
        moving.value = undefined;
        origin = undefined;
        repaint();
    }

    function finishMove(x: number, y: number) {
        const result = store.patch(position(x, y));
        if (!result.ok) reportNativeError(result.reason);
        cancelMove();
    }

    const slots: UIElement[] = [];
    for (let slot = 0; slot < SLOT_KEYS.length; ++slot) {
        slots.push(<HudActionSlot key={slot} slot={slot} store={store} count={count} reduced={reduced}
            layout={layout} cooldownRevision={props.cooldownRevision} repaint={repaint} />);
    }

    return (
        <div {...layout.bar} nodeRef={props.ref} opacity={computed(() => opacity.value / 100)}>
            <HudControl key="move" placement={layout.start} glyph="Grip" label="Move bar"
                onMove={move} onMoveEnd={finishMove} onMoveCancel={cancelMove} />
            <HudControl key="edit" placement={layout.end} glyph="Gear" label="Edit Kumi Demo" onClick={props.edit} />
            <div {...layout.tray} key="tray" nativeRoundedArt className={styles.hudTray} />
            {slots}
        </div>
    );
}
