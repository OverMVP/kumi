import type { FocusTarget, RuntimeScope } from "@kumi/core";
import { useForm } from "@kumi/form";
import { ref } from "@kumi/state";
import { observeSearchCatalog } from "../../api/search";
import type { ActionKind } from "../../domain/actions";
import { searchActions, type SearchResult } from "../../model/search";
import type { EditorContext } from "../../ui/editor-context";

export function useActionEditor(context: EditorContext) {
    const { store, events } = context;
    const count = store.field("count");
    const slot = ref(0);
    const kind = ref<ActionKind>("item");
    const selectedId = ref(0);
    const results = ref<SearchResult[]>([]);
    const message = ref("");
    const form = useForm({ defaultValues: { query: "" } });
    const binding = form.register("query");
    let focus: FocusTarget | undefined;
    let activeScope: RuntimeScope | undefined;
    const query = {
        ...binding,
        ref(this: void, target?: FocusTarget) {
            focus = target;
            binding.ref(target);
        },
    };
    const job = {};

    function refresh() {
        const rows = searchActions(kind.value, form.formState.getValues("query"));
        results.value = rows;
        const id = selectedId.value;
        for (const row of rows) if (row.id === id) return;
        selectedId.value = rows[0]?.id ?? 0;
    }

    function queueSearch() {
        activeScope?.frameJobs.queue(job, refresh, { lane: "user", label: "Kumi Demo action search" });
    }

    context.onActivate(scope => {
        activeScope = scope;
        observeSearchCatalog(events, scope, queueSearch);
        scope.onDispose(() => {
            activeScope = undefined;
            scope.frameJobs.cancel(job);
            focus?.blur?.();
            form.reset();
            kind.value = "item";
            slot.value = 0;
            selectedId.value = 0;
            if (results.value.length > 0) results.value = [];
            message.value = "";
        });
    });

    function activeSlot() {
        return Math.min(slot.value, count.value - 1);
    }

    function pickSlot(index: number) {
        slot.value = index;
        const dropped = store.drop(index);
        if (!dropped.ok) message.value = dropped.reason;
        else if (dropped.value) message.value = "Assigned to slot " + String(index + 1);
    }

    function assign() {
        const id = selectedId.value;
        if (id === 0) return;
        const index = activeSlot();
        const result = store.assign(index, { kind: kind.value, id });
        message.value = result.ok ? "Assigned to slot " + String(index + 1) : result.reason;
    }

    function clear() {
        const result = store.assign(activeSlot());
        message.value = result.ok ? "Slot cleared" : result.reason;
    }

    function changeSource(next: ActionKind) {
        if (kind.value === next) return;
        activeScope?.frameJobs.cancel(job);
        kind.value = next;
        query.onChange("");
        message.value = "";
        refresh();
    }

    function editQuery() {
        message.value = "";
        queueSearch();
    }

    function confirmQuery() {
        refresh();
        assign();
    }

    return { kind, selectedId, results, message, query, activeSlot, pickSlot, assign, clear, changeSource, editQuery, confirmQuery };
}
