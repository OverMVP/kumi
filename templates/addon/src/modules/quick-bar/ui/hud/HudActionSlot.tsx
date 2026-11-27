import type { Anchor, NodeRef } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { actionIcon } from "../../api/actions";
import { readCooldownTiming, type useActionBarLayout } from "../../api/hud";
import { readSlot, SLOT_KEYS } from "../../domain/slots";
import type { BarStore } from "../../model/quick-bar.store";
import { ActionIcon } from "../ActionIcon";

interface HudActionSlotProps {
    readonly slot: number;
    readonly store: BarStore;
    readonly count: ReadonlyRef<number>;
    readonly reduced: ReadonlyRef<boolean>;
    readonly cooldownRevision: ReadonlyRef<number>;
    readonly layout: ReturnType<typeof useActionBarLayout>;
    readonly ref?: NodeRef<"button">;
    repaint(this: void): void;
}

const COOLDOWN_ANCHOR: Anchor = { point: "TOPLEFT" };

export function HudActionSlot(props: HudActionSlotProps) {
    const { slot, store, layout } = props;
    const field = store.field(SLOT_KEYS[slot]);
    const action = computed(() => slot < props.count.value ? readSlot(field.value) : undefined);
    const timing = computed(() => {
        const revision = props.cooldownRevision.value;
        const source = action.value;
        if (revision < 0 || !source.ok || source.value === undefined) return undefined;
        return readCooldownTiming(source.value.kind, source.value.id);
    });

    function receive() {
        const result = store.drop(slot);
        if (result.ok && result.value) props.repaint();
        return result;
    }

    return (
        <button {...layout.slot(slot)} unstyled deferContentUntilShown className={styles.hudSlot}
            secureAction={action} onReceiveDrag={receive} nodeRef={props.ref}>
            <ActionIcon size={layout.iconSize} reduced={props.reduced}
                read={() => { const source = action.value; return source.ok ? actionIcon(source.value) : undefined; }} />
            <cooldown anchor={COOLDOWN_ANCHOR} width={layout.cellSize} height={layout.cellSize} value={timing} />
        </button>
    );
}
