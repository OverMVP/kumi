import {
    computed, computedResult, ok, ref, type Anchor, type ComputedRef, type NodeRef, type ReadonlyRef, type Result, type Runtime, type RuntimeScope,
    type UIElement,
} from "@kumi/core";
import type { EventApi } from "@kumi/wow";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { reportNativeError } from "../../../shared/api/errors";
import { rounded } from "../../../shared/api/native-art";
import { Glyph } from "../../../shared/ui/Glyph";
import { actionIcon } from "../api/actions";
import { mountProtectedView, readCooldownTiming, snapPixel } from "../api/hud";
import { readSlot, slotKeys, type BarStore } from "../model/state";
import { ActionIcon } from "./ActionIcon";

interface Position {
    x: number;
    y: number;
}

interface HudGeometry {
    readonly cell: number;
    readonly step: number;
    readonly first: number;
    readonly cellCenter: number;
    readonly control: number;
    readonly controlCenter: number;
    readonly trayInset: number;
    readonly across: number;
}
interface QuickBarHudProps {
    readonly store: BarStore;
    readonly pixel: ReadonlyRef<number>;
    readonly cooldownRevision: ReadonlyRef<number>;
    readonly ref?: NodeRef<"frame">;
    refresh(this: void): Result<void>;
    edit(this: void): void;
}

function readGeometry(size: number, pixel: number): HudGeometry {
    const cell = snapPixel(size, pixel);
    const step = cell + snapPixel(5, pixel);
    const control = snapPixel(28, pixel);
    const padding = snapPixel(6, pixel);
    const trayInset = control + snapPixel(8, pixel);
    const first = trayInset + padding;
    const across = Math.max(cell, control) + 2 * padding;
    return {
        cell, step, first, control, trayInset, across,
        cellCenter: snapPixel((across - cell) / 2, pixel), controlCenter: snapPixel((across - control) / 2, pixel),

    };
}

function select<T>(source: ComputedRef<HudGeometry>, read: (this: void, value: HudGeometry) => T) {
    return computedResult(() => {
        const value = source.value;
        return value.ok ? ok(read(value.value)) : value;
    });
}

const corner: Anchor = { point: "TOPLEFT" };
function QuickBarHud(props: QuickBarHudProps) {
    const { store, pixel } = props;
    const count = store.field("count");
    const size = store.field("size");
    const vertical = store.field("vertical");
    const x = store.field("x");
    const y = store.field("y");
    const opacity = store.field("opacity");
    const reduced = store.field("reducedMotion");
    const geometry = computed(() => readGeometry(size.value, pixel.value));

    function length(value: HudGeometry) {
        return 2 * value.first + value.cell + (count.value - 1) * value.step;
    }
    const moving = ref<Position | undefined>(undefined);
    let origin: Position | undefined;

    function repaint() {
        const updated = props.refresh();
        if (!updated.ok) reportNativeError(updated.reason);
    }

    function position(x: number, y: number): Position {
        const start = origin ??= { x: store.appearance.x, y: store.appearance.y };
        return { x: start.x + x, y: start.y + y };
    }

    const anchor = computed<Anchor>(() => {
        const current = moving.value;
        return { point: "BOTTOM", x: snapPixel(current?.x ?? x.value, pixel.value), y: snapPixel(current?.y ?? y.value, pixel.value) };
    });
    const control = select(geometry, value => value.control);
    const cell = select(geometry, value => value.cell);
    const iconSize = select(geometry, value => value.cell - 4 * pixel.value);
    const grip = select(geometry, (value): Anchor => vertical.value
        ? { point: "TOPLEFT", x: value.controlCenter }
        : { point: "TOPLEFT", y: -value.controlCenter });
    const edit = select(geometry, (value): Anchor => vertical.value
        ? { point: "BOTTOMLEFT", x: value.controlCenter }
        : { point: "TOPRIGHT", y: -value.controlCenter });

    const slots: UIElement[] = [];
    for (let index = 0; index < slotKeys.length; ++index) {
        const slot = index;
        const field = store.field(slotKeys[slot]);
        const shown = computed(() => slot < count.value);
        const action = computed(() => slot < count.value ? readSlot(field.value) : undefined);
        const placement = select(geometry, (value): Anchor => {
            const offset = value.first + slot * value.step;
            return vertical.value
                ? { point: "TOPLEFT", x: value.cellCenter, y: -offset }
                : { point: "TOPLEFT", x: offset, y: -value.cellCenter };
        });
        const timing = computed(() => {
            const revision = props.cooldownRevision.value;
            const source = action.value;
            if (revision < 0 || !source.ok || source.value === undefined) return undefined;
            return readCooldownTiming(source.value.kind, source.value.id);
        });
        slots.push(
            <button key={slot} unstyled deferContentUntilShown className={styles.hudSlot}
                width={cell} height={cell} shown={shown} anchor={placement} secureAction={action}
                onReceiveDrag={() => {
                    const result = store.drop(slot);
                    if (result.ok && result.value) repaint();
                    return result;
                }}>
                <ActionIcon size={iconSize} reduced={reduced}
                    read={() => { const source = action.value; return source.ok ? actionIcon(source.value) : undefined; }} />
                <cooldown anchor={corner} width={cell} height={cell} value={timing} />
            </button>,
        );
    }

    return (
        <div nodeRef={props.ref} anchor={anchor} opacity={computed(() => opacity.value / 100)}
            width={select(geometry, value => vertical.value ? value.across : length(value))}
            height={select(geometry, value => vertical.value ? length(value) : value.across)}>
            <button key="move" unstyled nativeRoundedArt className={styles.hudControl} ariaLabel="Move bar"
                width={control} height={control} anchor={grip}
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
            <button key="edit" unstyled nativeRoundedArt className={styles.hudControl} ariaLabel="Edit Kumi Demo"
                width={control} height={control} anchor={edit} onClick={props.edit}>
                <Glyph name="Gear" size={20} />
            </button>
            <div key="tray" nativeRoundedArt className={styles.hudTray}
                width={select(geometry, value => vertical.value ? value.across : length(value) - 2 * value.trayInset)}
                height={select(geometry, value => vertical.value ? length(value) - 2 * value.trayInset : value.across)}
                anchor={select(geometry, (value): Anchor => vertical.value
                    ? { point: "TOPLEFT", y: -value.trayInset }
                    : { point: "TOPLEFT", x: value.trayInset })} />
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
