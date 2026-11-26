import type { RuntimeScope } from "@kumi/core";
import type { ReadonlyRef } from "@kumi/state";
import type { EventApi } from "@kumi/wow";
import type { BarStore } from "../model/state";
import type { QuickBarSettingsService } from "../services/quick-bar-settings.service";

export type EditorPage = "/actions" | "/appearance";

export interface EditorContext {
    readonly store: BarStore;
    readonly scope: RuntimeScope;
    readonly events: EventApi;
    readonly commands: QuickBarSettingsService;
    readonly locked: ReadonlyRef<boolean>;
    readonly path: EditorPage;
    navigate(this: void, path: EditorPage): void;
    close(this: void): void;
}
