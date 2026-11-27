import type { FocusRef, FocusTarget } from "@kumi/core";
import type { FormBinding } from "@kumi/form";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../../shared/ui/Button";
import { SearchField } from "../../../../shared/ui/SearchField";
import type { ActionKind } from "../../domain/actions";

const sources = [
    { kind: "item", tab: "Bags" },
    { kind: "spell", tab: "Spells" },
    { kind: "toy", tab: "Toys" },
] as const;

interface ActionSearchProps {
    readonly kind: ReadonlyRef<ActionKind>;
    readonly field: FormBinding<string>;
    readonly ref?: FocusRef;
    onSourceChange(this: void, kind: ActionKind): void;
    onEdit(this: void): void;
    onConfirm(this: void): void;
    onClose(this: void): void;
}

export function ActionSearch(props: ActionSearchProps) {
    const { field } = props;
    const searchRef = props.ref === undefined ? field.ref : (target?: FocusTarget) => {
        field.ref(target);
        props.ref?.(target);
    };

    return (
        <>
            <div className={styles.sourceTabs}>
                {sources.map(source => (
                    <Button key={source.kind} width={81} label={source.tab}
                        checked={computed(() => props.kind.value === source.kind)}
                        onClick={() => props.onSourceChange(source.kind)} />
                ))}
            </div>
            <div className={styles.searchRow}>
                <SearchField {...field} ref={searchRef} label="Action name or ID"
                    placeholder="Search by name or ID" maxLetters={160}
                    onEdit={props.onEdit} onEnter={props.onConfirm} onEscape={props.onClose} />
            </div>
        </>
    );
}
