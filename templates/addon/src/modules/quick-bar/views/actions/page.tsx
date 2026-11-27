import { computed } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import { ActionButtons } from "../../ui/actions/ActionButtons";
import { ActionSearch } from "../../ui/actions/ActionSearch";
import { SearchResults } from "../../ui/actions/SearchResults";
import { SlotPicker } from "../../ui/actions/SlotPicker";
import type { EditorContext } from "../../ui/editor-context";
import { EditorShell } from "../../ui/editor-shell";
import { useActionEditor } from "./use-action-editor";

export function ActionsPage(props: EditorContext) {
    const editor = useActionEditor(props.store, props.scope, props.events);
    const feedback = computed(() => props.locked.value ? "Editing resumes after combat."
        : editor.message.value || "Drag an action onto any slot");
    const assignDisabled = computed(() => props.locked.value || editor.selectedId.value === 0);
    const buttons = <ActionButtons assignDisabled={assignDisabled} locked={props.locked}
        onAssign={editor.assign} onClear={editor.clear} />;

    return (
        <EditorShell context={props} feedback={feedback} footerActions={buttons} ref={props.ref}>
            <div className={styles.body}>
                <SlotPicker store={props.store} activeSlot={editor.activeSlot} onPick={editor.pickSlot} />
                <div className={styles.rule} />
                <ActionSearch kind={editor.kind} field={editor.query} onSourceChange={editor.changeSource}
                    onEdit={editor.editQuery} onConfirm={editor.confirmQuery} onClose={props.close} />
                <SearchResults rows={editor.results} kind={editor.kind} query={editor.query.value}
                    selected={editor.selectedId} onSelect={id => { editor.selectedId.value = id; }} />
            </div>
        </EditorShell>
    );
}

export default function renderActions(this: void, props: EditorContext) {
    return <ActionsPage {...props} />;
}
