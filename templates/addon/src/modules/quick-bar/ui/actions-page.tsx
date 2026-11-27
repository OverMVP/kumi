import type { Binding, NodeRef } from "@kumi/core";
import { useForm } from "@kumi/form";
import { computed, ref, type ReadonlyRef } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { SearchField } from "../../../shared/ui/SearchField";
import { actionIcon } from "../api/actions";
import { observeSearchCatalog } from "../api/search";
import { searchActions, type SearchResult } from "../model/search";
import { readSlot, slotKeys, type ActionKind } from "../model/state";
import { ActionIcon } from "./ActionIcon";
import type { EditorContext } from "./editor-context";
import { EditorShell } from "./editor-shell";

const sources = [
    { kind: "item", tab: "Bags" },
    { kind: "spell", tab: "Spells" },
    { kind: "toy", tab: "Toys" },
] as const;

const sourceNames: Record<ActionKind, string> = { item: "Bag item", spell: "Spell", toy: "Toy" };

interface SlotButtonProps {
    readonly index: number;
    readonly stored: ReadonlyRef<string>;
    readonly checked: Binding<boolean>;
    readonly reduced: ReadonlyRef<boolean>;
    readonly ref?: NodeRef<"button">;
    select(this: void, index: number): void;
}

function SlotButton(props: SlotButtonProps) {
    const select = () => props.select(props.index);
    return (
        <Button directKeyedLayout width={42} height={42} classes={styles.slot} checked={props.checked} ref={props.ref}
            accessibleLabel={"Slot " + String(props.index + 1)} onClick={select} onReceiveDrag={select}>
            <ActionIcon size={36} reduced={props.reduced} read={() => actionIcon(readSlot(props.stored.value))} />
        </Button>
    );
}

export function ActionsPage(props: EditorContext) {
    const { store, scope } = props;
    const count = store.field("count");
    const reduced = store.field("reducedMotion");
    const selected = ref(0);
    const kind = ref<ActionKind>("item");
    const actionId = ref(0);
    const results = ref<SearchResult[]>([]);
    const message = ref("");
    const searchForm = useForm({ defaultValues: { query: "" } });
    const query = searchForm.register("query");
    const searchJob = {};

    function refresh() {
        const rows = searchActions(kind.value, searchForm.formState.getValues("query"));
        results.value = rows;
        let selectedId = 0;
        for (const row of rows) {
            if (row.id !== actionId.value) continue;
            selectedId = row.id;
            break;
        }
        actionId.value = selectedId === 0 ? (rows[0]?.id ?? 0) : selectedId;
    }

    function queueSearch() {
        scope.frameJobs.queue(searchJob, refresh, { lane: "user", label: "Kumi Demo action search" });
    }

    scope.onDispose(() => { scope.frameJobs.cancel(searchJob); });
    observeSearchCatalog(props.events, scope, queueSearch);

    function pick(slot: number) {
        selected.value = slot;
        const dropped = store.drop(slot);
        if (!dropped.ok) message.value = dropped.reason;
        else if (dropped.value) message.value = "Assigned to slot " + String(slot + 1);
    }

    function activeSlot() {
        return Math.min(selected.value, count.value - 1);
    }

    function assign() {
        const id = actionId.value;
        if (id === 0) return;
        const slot = activeSlot();
        const result = store.assign(slot, { kind: kind.value, id });
        message.value = result.ok ? "Assigned to slot " + String(slot + 1) : result.reason;
    }

    function clear() {
        const result = store.assign(activeSlot());
        message.value = result.ok ? "Slot cleared" : result.reason;
    }

    function changeSource(next: ActionKind) {
        if (kind.value === next) return;
        scope.frameJobs.cancel(searchJob);
        kind.value = next;
        query.onChange("");
        message.value = "";
        refresh();
    }

    function changeQuery(value: string) {
        query.onChange(value);
        message.value = "";
        queueSearch();
    }

    function confirmSearch() {
        refresh();
        assign();
    }

    const empty = computed(() => results.value.length === 0);
    const emptyText = computed(() => query.value.value === "" ? "Enter a name or ID, or drop an action onto a slot." : "No matching actions.");
    const assignDisabled = computed(() => props.locked.value || actionId.value === 0);
    const footer = computed(() => props.locked.value ? "Editing resumes after combat." : message.value || "Drag an action onto any slot");

    const footerActions = (
        <>
            <Button width={96} label="Assign" disabled={assignDisabled} classes={styles.primary} onClick={assign} />
            <Button width={78} label="Clear" disabled={props.locked} onClick={clear} />
        </>
    );

    return (
        <EditorShell context={props} feedback={footer} footerActions={footerActions} ref={props.ref}>
            <div className={styles.body}>
                <div className={styles.row}>
                    {slotKeys.slice(0, count.value).map((key, index) => (
                        <SlotButton key={key} index={index} stored={store.field(key)} reduced={reduced}
                            checked={computed(() => activeSlot() === index)} select={pick} />
                    ))}
                </div>
                <div className={styles.rule} />
                <div className={styles.sourceTabs}>
                    {sources.map(source => (
                        <Button key={source.kind} width={81} label={source.tab} checked={computed(() => kind.value === source.kind)}
                            onClick={() => changeSource(source.kind)} />
                    ))}
                </div>
                <div className={styles.searchRow}>
                    <SearchField label="Action name or ID" placeholder="Search by name or ID" maxLetters={160} value={query.value}
                        onChange={changeQuery} onEnter={confirmSearch} onEscape={props.close} />
                </div>
                <div className={styles.results}>
                    <span className={styles.copy} shown={empty} value={emptyText} />
                    {results.value.map(row => (
                        <Button key={row.id} directKeyedLayout width={486} height={42} classes={styles.result}
                            checked={computed(() => row.id === actionId.value)} accessibleLabel={row.name}
                            onClick={() => { actionId.value = row.id; }}>
                            <div className={styles.resultBody}>
                                <ActionIcon size={32} read={() => row.icon} />
                                <div className={styles.resultCopy}>
                                    <span className={styles.resultName} value={row.name} />
                                    <span className={styles.resultKind} value={computed(() => sourceNames[kind.value])} />
                                </div>
                            </div>
                        </Button>
                    ))}
                </div>
            </div>
        </EditorShell>
    );
}
