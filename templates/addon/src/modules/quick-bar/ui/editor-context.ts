import type { NodeRef, RuntimeScope } from "@kumi/core";
import type { RoutePath } from "@kumi/routes/paths";
import type { ReadonlyRef } from "@kumi/state";
import type { EventApi } from "@kumi/wow";
import type { BarStore } from "../model/quick-bar.store";

export interface EditorContext {
    readonly store: BarStore;
    readonly scope: RuntimeScope;
    readonly events: EventApi;
    readonly locked: ReadonlyRef<boolean>;
    readonly path: RoutePath;
    readonly ref?: NodeRef<"frame">;
    navigate(this: void, path: RoutePath): void;
    close(this: void): void;
}
