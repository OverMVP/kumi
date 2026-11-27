import type { Binding, NodeRef } from "@kumi/core";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import controls from "@kumi/styles/shared/ui/Controls";
import { Button } from "../../../../shared/ui/Button";

interface ActionButtonsProps {
    readonly assignDisabled: Binding<boolean>;
    readonly locked: Binding<boolean>;
    readonly ref?: NodeRef<"button">;
    onAssign(this: void): void;
    onClear(this: void): void;
}

export function ActionButtons(props: ActionButtonsProps) {
    return (
        <>
            <Button className={styles.primary} label="Assign" disabled={props.assignDisabled}
                onClick={props.onAssign} ref={props.ref} />
            <Button className={[controls.control, styles.clearButton]} label="Clear" disabled={props.locked} onClick={props.onClear} />
        </>
    );
}
