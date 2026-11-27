import type { FocusRef } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import controls from "@kumi/styles/shared/ui/Controls";
import { Button } from "../../../../shared/ui/Button";
import { SearchField } from "../../../../shared/ui/SearchField";
import type { ActionKind } from "../../domain/actions";
import { ACTION_SOURCE_ORDER, ACTION_SOURCES } from "../../model/action-sources";

interface ActionSearchProps {
    readonly kind: ReadonlyRef<ActionKind>;
    readonly value: ReadonlyRef<string>;
    onChange(this: void, value: string): void;
    onBlur?(this: void): void;
    readonly ref?: FocusRef;
    onSourceChange(this: void, kind: ActionKind): void;
    onEdit(this: void): void;
    onConfirm(this: void): void;
    onClose(this: void): void;
}

export function ActionSearch(props: ActionSearchProps) {
    return (
        <>
            <div className={styles.sourceTabs}>
                {ACTION_SOURCE_ORDER.map(kind => (
                    <Button key={kind} className={[controls.control, styles.sourceTab]} label={ACTION_SOURCES[kind].tab}
                        checked={computed(() => props.kind.value === kind)} onClick={() => props.onSourceChange(kind)} />
                ))}
            </div>
            <div className={styles.searchRow}>
                <SearchField value={props.value} onChange={props.onChange} onBlur={props.onBlur} ref={props.ref} label="Action name or ID"
                    placeholder="Search by name or ID" maxLetters={160}
                    onEdit={props.onEdit} onEnter={props.onConfirm} onEscape={props.onClose} />
            </div>
        </>
    );
}
