
import { defineModule, moduleScope, ok, serviceToken, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { addonRuntime, createProtectedLayoutUpdate, moduleEvents, type EventApi } from "@kumi/wow";
import { createEditor } from "./editor";
import { createCommands } from "./commands";
import { mountHud, type Hud } from "./hud";
import { openBarStore } from "./state";

interface BarService {
    toggleEditor(this: void): void;
}

function activate(this: void, runtime: Runtime, events: EventApi, scope: RuntimeScope): Result<BarService> {
    const store = openBarStore();
    if (!store.ok) return store;

    let hud: Hud | undefined;
    const commands = createCommands(store.value, () => hud?.sync() ?? ok(undefined));
    const editor = createEditor(runtime, scope, events, store.value, commands);
    if (!editor.ok) return editor;
    const toggleEditor = editor.value.toggle;

    const init = createProtectedLayoutUpdate(() => {
        const mounted = mountHud(runtime, scope, events, store.value, commands, toggleEditor);
        if (!mounted.ok) return mounted;
        hud = mounted.value;
    }, { scope, label: "Mount Kumi Demo" });
    if (!init.ok) return init;
    const started = init.value.request();
    return started.ok ? ok({ toggleEditor }) : started;
}

// The provider owns its runtime scope. The addon entry uses the standard login lifecycle.
const Bar = serviceToken<Result<BarService>>("kumi/demo/bar");
export const BarModule = defineModule({
    id: "kumi/demo",
    providers: [{ provide: Bar, inject: [addonRuntime, moduleEvents, moduleScope], useFactory: activate }],
    exports: { bar: Bar },
});
