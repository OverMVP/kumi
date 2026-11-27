import {
    computed, ok, ref, type Anchor, type NodeRef, type ReadonlyRef, type Result, type Runtime, type RuntimeScope,
    type UIElement,
} from "@kumi/core";
import type { EventApi } from "@kumi/wow";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { reportNativeError } from "../../../shared/api/errors";
import { rounded } from "../../../shared/api/native-art";
import { Glyph } from "../../../shared/ui/Glyph";
import { actionIcon } from "../api/actions";
import { mountProtectedView, readCooldownTiming, useActionBarLayout, type ActionBarPosition } from "../api/hud";
import { readSlot, slotKeys } from "../domain/slots";
import type { BarStore } from "../model/quick-bar.store";
import { ActionIcon } from "./ActionIcon";

interface QuickBarHudProps {
    readonly store: BarStore;
    readonly pixel: ReadonlyRef<number>;
    readonly cooldownRevision: ReadonlyRef<number>;
    readonly ref?: NodeRef<"frame">;
    refresh(this: void): Result<void>;
    edit(this: void): void;
}

const corner: Anchor = { point: "TOPLEFT" };
function QuickBarHud(props: QuickBarHudProps) {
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

    const slots: UIElement[] = [];
    for (let index = 0; index < slotKeys.length; ++index) {
        const slot = index;
        const field = store.field(slotKeys[slot]);
        const action = computed(() => slot < count.value ? readSlot(field.value) : undefined);
        const timing = computed(() => {
            const revision = props.cooldownRevision.value;
            const source = action.value;
            if (revision < 0 || !source.ok || source.value === undefined) return undefined;
            return readCooldownTiming(source.value.kind, source.value.id);
        });
        slots.push(
            <button {...layout.slot(slot)} key={slot} unstyled deferContentUntilShown className={styles.hudSlot}
                secureAction={action}
                onReceiveDrag={() => {
                    const result = store.drop(slot);
                    if (result.ok && result.value) repaint();
                    return result;
                }}>
                <ActionIcon size={layout.iconSize} reduced={reduced}
                    read={() => { const source = action.value; return source.ok ? actionIcon(source.value) : undefined; }} />
                <cooldown anchor={corner} width={layout.cellSize} height={layout.cellSize} value={timing} />
            </button>,
        );
    }

    return (
        <div {...layout.bar} nodeRef={props.ref} opacity={computed(() => opacity.value / 100)}>
            <button {...layout.start} key="move" unstyled nativeRoundedArt className={styles.hudControl} ariaLabel="Move bar"
                onMove={(x, y) => { moving.value = position(x, y); repaint(); }}
                onMoveEnd={(x, y) => {
                    const result = store.patch(position(x, y));
                    if (!result.ok) reportNativeError(result.reason);
                    moving.value = undefined;
                    origin = undefined;
                    repaint();
                }}
                onMoveCancel={() => { moving.value = undefined; origin = undefined; repaint(); }}>
                <Glyph name="Grip" size={20} />
            </button>
            <button {...layout.end} key="edit" unstyled nativeRoundedArt className={styles.hudControl}
                ariaLabel="Edit Kumi Demo" onClick={props.edit}>
                <Glyph name="Gear" size={20} />
            </button>
            <div {...layout.tray} key="tray" nativeRoundedArt className={styles.hudTray} />
            {slots}
        </div>
    );
}

export function createQuickBarHud(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore,
    edit: (this: void) => void): Result<void> {
    const cooldownRevision = ref(0);
    const mounted = mountProtectedView(runtime, scope, (_view, refresh, pixel) =>
        <QuickBarHud store={store} pixel={pixel} cooldownRevision={cooldownRevision} refresh={refresh} edit={edit} />,
    { rootLayer: { strata: "MEDIUM" }, rounded });
    if (!mounted.ok) return mounted;
    const { refresh, refreshDisplay } = mounted.value;
    const display = () => {
        const result = refreshDisplay();
        if (!result.ok) return result;
    };
    const catalog = () => {
        cooldownRevision.value++;
        const result = refresh();
        if (!result.ok) return result;
    };
    const subscriptions = [
        events.on(scope, "UI_SCALE_CHANGED", display),
        events.on(scope, "DISPLAY_SIZE_CHANGED", display),
        events.on(scope, "BAG_UPDATE_DELAYED", catalog),
        events.on(scope, "BAG_UPDATE_COOLDOWN", catalog),
        events.on(scope, "SPELL_UPDATE_COOLDOWN", catalog),
        events.on(scope, "SPELLS_CHANGED", catalog),
        events.on(scope, "TOYS_UPDATED", catalog),
        events.on(scope, "GET_ITEM_INFO_RECEIVED", catalog),
    ];
    for (const subscription of subscriptions) if (!subscription.ok) return subscription;
    return ok(undefined);
}
