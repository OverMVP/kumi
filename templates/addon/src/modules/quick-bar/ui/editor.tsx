import { ok, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { createRouter } from "@kumi/router";
import type { EventApi } from "@kumi/wow";
import { reportNativeError } from "../../../shared/api/errors";
import { rounded, uiFont } from "../../../shared/api/native-art";
import { rangeSkin } from "../../../shared/ui/RangeInput";
import { searchSkin, styleSearchInput } from "../../../shared/ui/SearchField";
import { createEditorHost } from "../api/editor-host";
import type { BarStore } from "../model/quick-bar.store";

import { ActionsPage } from "./actions-page";
import { AppearancePage } from "./appearance-page";
import type { EditorContext, EditorPage } from "./editor-context";

export interface Editor {
    toggle(this: void): void;
}

const width = 520;
const height = 464;

function renderActions(this: void, props: EditorContext) { return <ActionsPage {...props} />; }
function renderAppearance(this: void, props: EditorContext) { return <AppearancePage {...props} />; }

const pages = createRouter({
    pages: { "./actions/page.tsx": { default: renderActions }, "./appearance/page.tsx": { default: renderAppearance } },
    layouts: {},
    paths: ["/actions", "/appearance"] as const,
});

export function createEditor(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore): Result<Editor> {
    if (!pages.ok) return pages;
    const router = pages.value;
    const nativeHost = createEditorHost(scope, events, width, height);
    if (!nativeHost.ok) return nativeHost;
    const host = nativeHost.value;
    let page: EditorPage = "/actions";
    let view: { dispose(this: void): Result<void> } | undefined;

    function close() {
        view?.dispose();
        view = undefined;
        host.hide();
    }

    function navigate(path: EditorPage) {
        close();
        page = path;
        host.show();
        const mounted = host.mount(runtime, viewScope => router.render(path,
            { scope: viewScope, store, events, locked: host.locked, path, navigate, close })!, {
            cssFlow: true, initialLayout: "sync", rounded, rangeSkin, fontSize: uiFont,
            input: styleSearchInput,
            inputSkin: searchSkin,
            reduceMotion: () => store.field("reducedMotion").value,
        });
        if (mounted.ok) view = mounted.value;
        else {
            host.hide();
            reportNativeError(mounted.reason);
        }
    }

    scope.onDispose(close);
    return ok({ toggle: () => {
        if (host.isShown()) close();
        else navigate(page);
    } });
}
