import type { EditorContext } from "../../../../modules/quick-bar/ui/editor-context";
import { AppearancePage } from "../../../../modules/quick-bar/widgets/appearance/AppearancePage";

export default function renderAppearance(this: void, props: EditorContext) {
    return <AppearancePage {...props} />;
}
