import { fail, ok, withReactiveScope, type Result, type Runtime, type RuntimeScope, type UIElement } from "@kumi/core";
import { router } from "@kumi/routes";
import type { RoutePath } from "@kumi/routes/paths";
import { ref, storeToRefs } from "@kumi/state";
import styles from "@kumi/styles/modules/quick-bar/ui/QuickBar";
import breakpoints from "@kumi/styles/shared/styles/breakpoints";
import type { EventApi } from "@kumi/wow";
import { reportNativeError } from "../../../shared/api/errors";
import { rounded, uiFont } from "../../../shared/api/native-art";
import { RANGE_SKIN } from "../../../shared/ui/range-skin";
import { searchSkin, styleSearchInput } from "../../../shared/ui/SearchField";
import { createEditorHost } from "../api/editor-host";
import type { BarStore } from "../model/quick-bar.store";
import type { PageActivation } from "../ui/editor-context";
import { EditorLayout } from "../views/EditorLayout";

interface Editor {
    toggle(this: void): void;
}

export function mountQuickBarEditor(runtime: Runtime, scope: RuntimeScope, events: EventApi, store: BarStore): Result<Editor> {
    if (!router.ok) return router;
    const routes = router.value;
    const nativeHost = createEditorHost(scope, events, styles.editorWidth.width, styles.editor.height);
    if (!nativeHost.ok) return nativeHost;
    const host = nativeHost.value;
    const { reducedMotion } = storeToRefs(store);
    const activePath = ref<RoutePath | undefined>(undefined);
    const pages = ref<readonly UIElement[]>([]);
    const visited = new Map<RoutePath, { readonly owner: RuntimeScope; readonly activate: readonly PageActivation[] }>();
    let lastPath: RoutePath = "/actions";
    let viewScope: RuntimeScope | undefined;
    let activity: RuntimeScope | undefined;

    function deactivate() {
        const previous = activity;
        activity = undefined;
        const disposed = previous?.dispose();
        if (disposed && !disposed.ok) reportNativeError(disposed.reason);
    }

    function close() {
        deactivate();
        activePath.value = undefined;
        host.hide();
    }

    function select(owner: RuntimeScope, path: RoutePath): Result<void> {
        let page = visited.get(path);
        if (page === undefined) {
            const pageScope = owner.fork();
            const activate: PageActivation[] = [];
            const prepared = withReactiveScope(pageScope, () => {
                const shown = pageScope.computed(() => activePath.value === path);
                return routes.render(path, {
                    scope: pageScope, store, events, locked: host.locked, path, shown, close,
                    onActivate: run => { activate.push(run); },
                });
            });
            if (!prepared.ok || prepared.value === undefined) {
                pageScope.dispose();
                return prepared.ok ? fail("Missing Quick Bar view " + path) : prepared;
            }
            page = { owner: pageScope, activate };
            visited.set(path, page);
            pages.value = [...pages.value, prepared.value];
        }
        deactivate();
        const activeScope = page.owner.fork();
        activity = activeScope;
        activePath.value = path;
        for (const activate of page.activate) activate(activeScope);
        lastPath = path;
        return ok(undefined);
    }

    function navigate(path: RoutePath) {
        const owner = viewScope;
        if (owner === undefined || !owner.isActive() || activePath.value === path) return;
        const selected = select(owner, path);
        if (!selected.ok) reportNativeError(selected.reason);
    }

    function open() {
        if (viewScope !== undefined) {
            navigate(lastPath);
            host.show();
            return;
        }
        const mounted = host.mount(runtime, owner => {
            viewScope = owner;
            const selected = select(owner, lastPath);
            if (!selected.ok) throw new Error(selected.reason);
            return <EditorLayout path={activePath} pages={pages} navigate={navigate} close={close} />;
        }, {
            cssFlow: true, initialLayout: "sync", rounded, rangeSkin: RANGE_SKIN, fontSize: uiFont,
            input: styleSearchInput,
            inputSkin: searchSkin,
            media: { breakpoints, events, reducedMotion },
            reduceMotion: () => reducedMotion.value,
        });
        if (!mounted.ok) {
            viewScope = undefined;
            activity = undefined;
            activePath.value = undefined;
            pages.value = [];
            visited.clear();
            reportNativeError(mounted.reason);
            return;
        }
        scope.onDispose(mounted.value.dispose);
        host.show();
    }

    scope.onDispose(close);
    return ok({ toggle: () => {
        if (!scope.isActive()) return;
        if (host.isShown()) close();
        else open();
    } });
}
