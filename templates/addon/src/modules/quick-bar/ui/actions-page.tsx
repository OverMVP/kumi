import type { UIElement } from "@kumi/core";
import { useForm } from "@kumi/form";
import { computed, ref } from "@kumi/state";
import { api } from "@kumi/wow";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { Button } from "../../../shared/ui/Button";
import { SearchField } from "../../../shared/ui/SearchField";
import { actionIcon, bindActionDrop } from "../api/actions";
import { searchActions, type SearchResult } from "../api/search";
import { readAppearance, readSlot, slotKeys, type ActionKind } from "../model/state";
import { ActionIcon } from "./ActionIcon";
import type { EditorContext } from "./editor-context";
import { editorShell } from "./editor-shell";

const sources = [
    { kind: "item", tab: "Bags" },
    { kind: "spell", tab: "Spells" },
    { kind: "toy", tab: "Toys" },
] as const;

const sourceNames: Record<ActionKind, string> = { item: "Bag item", spell: "Spell", toy: "Toy" };

export function actionsPage(this: void, context: EditorContext) {
    const { store, scope, commands } = context;
    const count = readAppearance(store.snapshot()).count;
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
        for (const row of rows) if (row.id === actionId.value) selectedId = row.id;
        actionId.value = selectedId === 0 ? (rows[0]?.id ?? 0) : selectedId;
    }

    function queueSearch() {
        scope.frameJobs.queue(searchJob, refresh, { lane: "user", label: "Kumi Demo action search" });
    }

    scope.onDispose(() => { scope.frameJobs.cancel(searchJob); });
    for (const event of ["BAG_UPDATE_DELAYED", "TOYS_UPDATED", "SPELLS_CHANGED", "GET_ITEM_INFO_RECEIVED"] as const) {
        const subscribed = context.events.on(scope, event, queueSearch);
        if (!subscribed.ok) api.geterrorhandler()(subscribed.reason);
    }

    function pick(slot: number) {
        selected.value = slot;
        const dropped = commands.drop(slot);
        if (!dropped.ok) message.value = dropped.reason;
        else if (dropped.value) message.value = "Assigned to slot " + String(slot + 1);
    }

    function assign() {
        const id = actionId.value;
        if (id === 0) return;
        const result = commands.assign(selected.value, { kind: kind.value, id });
        message.value = result.ok ? "Assigned to slot " + String(selected.value + 1) : result.reason;
    }

    const slotButtons: UIElement[] = [];
    for (let index = 0; index < count; index += 1) {
        const slot = index;
        const stored = store.field(slotKeys[slot]);
        slotButtons.push(
            <Button width={42} height={42} classes={styles.slot} checked={computed(() => selected.value === slot)}
                accessibleLabel={"Slot " + String(slot + 1)} onClick={() => pick(slot)}
                ref={button => bindActionDrop(scope, button, () => pick(slot))}>
                <ActionIcon size={36} scope={scope} reduced={store.field("reducedMotion")} read={() => actionIcon(readSlot(stored.value))} />
            </Button>,
        );
    }

    const empty = computed(() => results.value.length === 0);
    const emptyText = computed(() => query.value.value === "" ? "Enter a name or ID, or drop an action onto a slot." : "No matching actions.");
    const assignDisabled = computed(() => context.locked.value || actionId.value === 0);
    const footer = computed(() => context.locked.value ? "Editing resumes after combat." : message.value || "Drag an action onto any slot");

    return editorShell(context, (
        <div className={styles.body}>
            <div className={styles.row}>{slotButtons}</div>
            <div className={styles.rule} />
            <div className={styles.sourceTabs}>
                {sources.map(source => (
                    <Button key={source.kind} width={81} label={source.tab} checked={computed(() => kind.value === source.kind)}
                        onClick={() => {
                            if (kind.value === source.kind) return;
                            scope.frameJobs.cancel(searchJob);
                            kind.value = source.kind;
                            query.onChange("");
                            message.value = "";
                            refresh();
                        }} />
                ))}
            </div>
            <div className={styles.searchRow}>
                <SearchField label="Action name or ID" placeholder="Search by name or ID" maxLetters={160} value={query.value} onChange={value => {
                        query.onChange(value);
                        message.value = "";
                        queueSearch();
                    }} onEnter={() => { refresh(); assign(); }} onEscape={context.close} />
            </div>
            <div className={styles.results}>
                <span className={styles.copy} shown={empty} value={emptyText} />
                {results.value.map(row => (
                    <Button key={row.id} width={486} height={42} classes={styles.result}
                        checked={computed(() => row.id === actionId.value)} accessibleLabel={row.name}
                        onClick={() => { actionId.value = row.id; }}>
                        <div className={styles.resultBody}>
                            <ActionIcon size={32} scope={scope} read={() => row.icon} />
                            <div className={styles.resultCopy}>
                                <span className={styles.resultName} value={row.name} />
                                <span className={styles.resultKind} value={computed(() => sourceNames[kind.value])} />
                            </div>
                        </div>
                    </Button>
                ))}
            </div>
        </div>
    ), (
        <div className={styles.footer}>
            <span className={styles.feedback} value={footer} />
            <Button width={96} label="Assign" disabled={assignDisabled} classes={styles.primary} onClick={assign} />
            <Button width={78} label="Clear" disabled={context.locked} onClick={() => {
                const result = commands.assign(selected.value);
                message.value = result.ok ? "Slot cleared" : result.reason;
            }} />
        </div>
    ));
}
