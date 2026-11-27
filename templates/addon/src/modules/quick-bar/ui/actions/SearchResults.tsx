import type { Binding, NodeRef } from "@kumi/core";
import { computed, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../../shared/ui/Button";
import type { ActionKind } from "../../domain/actions";
import type { SearchResult } from "../../model/search";
import { ActionIcon } from "../ActionIcon";

const sourceNames: Record<ActionKind, string> = { item: "Bag item", spell: "Spell", toy: "Toy" };

interface SearchResultButtonProps {
    readonly row: SearchResult;
    readonly kind: Binding<string>;
    readonly selected: ReadonlyRef<number>;
    readonly ref?: NodeRef<"button">;
    onSelect(this: void, id: number): void;
}

function SearchResultButton(props: SearchResultButtonProps) {
    return (
        <Button directKeyedLayout width={486} height={42} classes={styles.result} ref={props.ref}
            checked={computed(() => props.row.id === props.selected.value)} accessibleLabel={props.row.name}
            onClick={() => props.onSelect(props.row.id)}>
            <div className={styles.resultBody}>
                <ActionIcon size={32} read={() => props.row.icon} />
                <div className={styles.resultCopy}>
                    <span className={styles.resultName} value={props.row.name} />
                    <span className={styles.resultKind} value={props.kind} />
                </div>
            </div>
        </Button>
    );
}

interface SearchResultsProps {
    readonly rows: ReadonlyRef<readonly SearchResult[]>;
    readonly kind: ReadonlyRef<ActionKind>;
    readonly query: ReadonlyRef<string>;
    readonly selected: ReadonlyRef<number>;
    readonly ref?: NodeRef<"frame">;
    onSelect(this: void, id: number): void;
}

export function SearchResults(props: SearchResultsProps) {
    const empty = computed(() => props.rows.value.length === 0);
    const hint = computed(() => props.query.value === ""
        ? "Enter a name or ID, or drop an action onto a slot."
        : "No matching actions.");
    const kind = computed(() => sourceNames[props.kind.value]);

    return (
        <div className={styles.results} nodeRef={props.ref}>
            <span className={styles.copy} shown={empty} value={hint} />
            {props.rows.value.map(row => (
                <SearchResultButton key={row.id} row={row} kind={kind} selected={props.selected} onSelect={props.onSelect} />
            ))}
        </div>
    );
}
