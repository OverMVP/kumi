import type { NodeRef, RuntimeScope } from "@kumi/core";
import type { ReadonlyRef } from "@kumi/state";
import type { EventApi } from "@kumi/wow";
import type { BarStore } from "../model/quick-bar.store";


export type EditorPage = "/actions" | "/appearance";

export interface EditorContext {
    readonly store: BarStore;
    readonly scope: RuntimeScope;
    readonly events: EventApi;

    readonly locked: ReadonlyRef<boolean>;
    readonly path: EditorPage;
    readonly ref?: NodeRef<"frame">;
    navigate(this: void, path: EditorPage): void;
    close(this: void): void;
}
