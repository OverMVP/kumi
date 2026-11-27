import type { EditorContext } from "../../../../modules/quick-bar/ui/editor-context";
import { ActionsPage } from "../../../../modules/quick-bar/widgets/actions/ActionsPage";

export default function renderActions(this: void, props: EditorContext) {
    return <ActionsPage {...props} />;
}
