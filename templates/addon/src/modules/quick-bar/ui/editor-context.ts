import type { Binding, NodeRef, RuntimeScope } from "@kumi/core";
import type { RoutePath } from "@kumi/routes/paths";
import type { ReadonlyRef } from "@kumi/state";
import type { EventApi } from "@kumi/wow";
import type { BarStore } from "../model/quick-bar.store";

export type PageActivation = (this: void, scope: RuntimeScope) => void;

export interface EditorContext {
    readonly store: BarStore;
    readonly scope: RuntimeScope;
    readonly events: EventApi;
    readonly locked: ReadonlyRef<boolean>;
    readonly path: RoutePath;
    readonly shown: Binding<boolean>;
    readonly ref?: NodeRef<"frame">;
    onActivate(this: void, run: PageActivation): void;
    close(this: void): void;
}
