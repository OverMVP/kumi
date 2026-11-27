import type { Binding, NodeRef } from "@kumi/core";
import { computed, storeToRefs, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../../shared/ui/Button";
import { actionIcon } from "../../api/actions";
import { readSlot, SLOT_KEYS } from "../../domain/slots";
import type { BarStore } from "../../model/quick-bar.store";
import { ActionIcon } from "../ActionIcon";

interface SlotButtonProps {
    readonly index: number;
    readonly stored: ReadonlyRef<string>;
    readonly checked: Binding<boolean>;
    readonly reduced: ReadonlyRef<boolean>;
    readonly ref?: NodeRef<"button">;
    onPick(this: void, index: number): void;
}

function SlotButton(props: SlotButtonProps) {
    const pick = () => props.onPick(props.index);
    return (
        <Button directKeyedLayout width={42} height={42} classes={styles.slot} checked={props.checked} ref={props.ref}
            accessibleLabel={"Slot " + String(props.index + 1)} onClick={pick} onReceiveDrag={pick}>
            <ActionIcon size={36} reduced={props.reduced} read={() => actionIcon(readSlot(props.stored.value))} />
        </Button>
    );
}

interface SlotPickerProps {
    readonly store: BarStore;
    readonly ref?: NodeRef<"frame">;
    activeSlot(this: void): number;
    onPick(this: void, index: number): void;
}

export function SlotPicker(props: SlotPickerProps) {
    const { store } = props;
    const fields = storeToRefs(store);
    const { count, reducedMotion } = fields;
    return (
        <div className={styles.row} nodeRef={props.ref}>
            {SLOT_KEYS.slice(0, count.value).map((key, index) => (
                <SlotButton key={key} index={index} stored={fields[key]} reduced={reducedMotion}
                    checked={computed(() => props.activeSlot() === index)} onPick={props.onPick} />
            ))}
        </div>
    );
}
