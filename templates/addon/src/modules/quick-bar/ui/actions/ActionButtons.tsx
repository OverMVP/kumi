import type { Binding, NodeRef } from "@kumi/core";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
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
            <Button width={96} label="Assign" disabled={props.assignDisabled} classes={styles.primary}
                onClick={props.onAssign} ref={props.ref} />
            <Button width={78} label="Clear" disabled={props.locked} onClick={props.onClear} />
        </>
    );
}
