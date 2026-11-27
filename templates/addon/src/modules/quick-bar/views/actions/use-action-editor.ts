import type { RuntimeScope } from "@kumi/core";
import { useForm } from "@kumi/form";
import { ref } from "@kumi/state";
import type { EventApi } from "@kumi/wow";
import { observeSearchCatalog } from "../../api/search";
import type { ActionKind } from "../../domain/actions";
import type { BarStore } from "../../model/quick-bar.store";
import { searchActions, type SearchResult } from "../../model/search";

export function useActionEditor(store: BarStore, scope: RuntimeScope, events: EventApi) {
    const count = store.field("count");
    const slot = ref(0);
    const kind = ref<ActionKind>("item");
    const selectedId = ref(0);
    const results = ref<SearchResult[]>([]);
    const message = ref("");
    const form = useForm({ defaultValues: { query: "" } });
    const query = form.register("query");
    const job = {};

    function refresh() {
        const rows = searchActions(kind.value, form.formState.getValues("query"));
        results.value = rows;
        const id = selectedId.value;
        for (const row of rows) if (row.id === id) return;
        selectedId.value = rows[0]?.id ?? 0;
    }

    function queueSearch() {
        scope.frameJobs.queue(job, refresh, { lane: "user", label: "Kumi Demo action search" });
    }

    scope.onDispose(() => { scope.frameJobs.cancel(job); });
    observeSearchCatalog(events, scope, queueSearch);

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
        scope.frameJobs.cancel(job);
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
