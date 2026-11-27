import type { RuntimeScope } from "@kumi/core";
import { createNativePanel, type EventApi } from "@kumi/wow";

export function createEditorHost(scope: RuntimeScope, events: EventApi, width: number, height: number) {
    return createNativePanel(scope, events, width, height, "DIALOG", 70);
}
