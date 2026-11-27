import { ok, type Result, type Runtime, type RuntimeScope } from "@kumi/core";
import { router } from "@kumi/routes";
import type { RoutePath } from "@kumi/routes/paths";
import type { EventApi } from "@kumi/wow";
import { reportNativeError } from "../../../shared/api/errors";
import { rounded, uiFont } from "../../../shared/api/native-art";
import { RANGE_SKIN } from "../../../shared/ui/range-skin";
import { searchSkin, styleSearchInput } from "../../../shared/ui/SearchField";
import { createEditorHost } from "../api/editor-host";
import type { BarStore } from "../model/quick-bar.store";

interface Editor {
    toggle(this: void): void;
}

export function mountQuickBarEditor(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore): Result<Editor> {
    if (!router.ok) return router;
    const routes = router.value;
    const nativeHost = createEditorHost(scope, events, 520, 464);
    if (!nativeHost.ok) return nativeHost;
    const host = nativeHost.value;
    let activePath: RoutePath = "/actions";
    let view: { dispose(this: void): Result<void> } | undefined;

    function unmount() {
        const previous = view;
        view = undefined;
        const disposed = previous?.dispose();
        if (disposed && !disposed.ok) reportNativeError(disposed.reason);
    }

    function close() {
        unmount();
        host.hide();
    }

    function navigate(path: RoutePath) {
        if (view !== undefined && path === activePath) return;
        unmount();
        if (!host.isShown()) host.show();
        const mounted = host.mount(runtime, viewScope => {
            const screen = routes.render(path, { scope: viewScope, store, events, locked: host.locked, path, navigate, close });
            if (screen === undefined) throw new Error("Missing Quick Bar view " + path);
            return screen;
        }, {
            cssFlow: true, initialLayout: "sync", rounded, rangeSkin: RANGE_SKIN, fontSize: uiFont,
            input: styleSearchInput,
            inputSkin: searchSkin,
            reduceMotion: () => store.field("reducedMotion").value,
        });
        if (!mounted.ok) {
            host.hide();
            reportNativeError(mounted.reason);
            return;
        }
        activePath = path;
        view = mounted.value;
    }

    scope.onDispose(close);
    return ok({ toggle: () => {
        if (host.isShown()) close();
        else navigate(activePath);
    } });
}
