import { ok, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { createRouter } from "@kumi/router";
import { ref } from "@kumi/state";
import { api, mountNative, type EventApi } from "@kumi/wow";
import { rounded, uiFont } from "../../../shared/ui/native-art";
import { rangeSkin } from "../../../shared/ui/RangeInput";
import { searchSkin, styleSearchInput } from "../../../shared/ui/SearchField";
import { canEdit } from "../api/actions";
import { createEditorHost } from "../api/editor-host";
import type { BarStore } from "../model/state";
import type { QuickBarSettingsService } from "../services/quick-bar-settings.service";
import { actionsPage } from "./actions-page";
import { appearancePage } from "./appearance-page";
import type { EditorPage } from "./editor-context";

export interface Editor {
    toggle(this: void): void;
}

const width = 520;
const height = 464;

const pages = createRouter({
    pages: { "./actions/page.tsx": { default: actionsPage }, "./appearance/page.tsx": { default: appearancePage } },
    layouts: {},
    paths: ["/actions", "/appearance"] as const,
});

export function createEditor(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore,
    commands: QuickBarSettingsService): Result<Editor> {
    if (!pages.ok) return pages;
    const router = pages.value;
    const locked = ref(!canEdit());
    const refreshCombat = () => { locked.value = !canEdit(); };
    const lockedEvent = events.on(scope, "PLAYER_REGEN_DISABLED", refreshCombat);
    if (!lockedEvent.ok) return lockedEvent;
    const unlockedEvent = events.on(scope, "PLAYER_REGEN_ENABLED", refreshCombat);
    if (!unlockedEvent.ok) return unlockedEvent;

    const nativeHost = createEditorHost(scope, events, width, height);
    if (!nativeHost.ok) return nativeHost;
    const host = nativeHost.value;
    let page: EditorPage = "/actions";
    let view: { dispose(this: void): Result<void> } | undefined;

    function close() {
        view?.dispose();
        view = undefined;
        host.Hide();
    }

    function navigate(path: EditorPage) {
        close();
        page = path;
        host.Show();
        const mounted = mountNative(host, runtime, viewScope => router.render(path,
            { scope: viewScope, store, events, commands, locked, path, navigate, close })!, {
            cssFlow: true, initialLayout: "sync", rounded, rangeSkin, fontSize: uiFont,
            input: styleSearchInput,
            inputSkin: searchSkin,
            reduceMotion: () => store.field("reducedMotion").value,
        });
        if (mounted.ok) view = mounted.value;
        else {
            host.Hide();
            api.geterrorhandler()(mounted.reason);
        }
    }

    scope.onDispose(close);
    return ok({ toggle: () => {
        if (host.IsShown()) close();
        else navigate(page);
    } });
}
