import type { NodeRef, RuntimeScope } from "@kumi/core";
import type { ReadonlyRef } from "@kumi/state";
import type { EventApi } from "@kumi/wow";
import type { BarStore } from "../model/quick-bar.store";

export type PageActivation = (this: void, scope: RuntimeScope) => void;

export interface EditorContext {
    readonly store: BarStore;
    readonly scope: RuntimeScope;
    readonly events: EventApi;
    readonly locked: ReadonlyRef<boolean>;
    readonly ref?: NodeRef<"frame">;
    onActivate(this: void, run: PageActivation): void;
    close(this: void): void;
}
