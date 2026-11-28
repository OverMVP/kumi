import { createContext } from "../src/context";
import { createElement } from "../src/elements";
import { installModuleUi, modulePages, type ModulePage, type ModuleReplacement, type ModuleUi, type ModuleView, type ModuleWindow, type ViewComponent } from "../src/module-ui";
import type { OwnedReadonlyArray, OwnedRecord } from "../src/owned-collections";
import { computed } from "../src/reactive-scope";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { fail, formatFailure, ok, type Result } from "../src/result";
import type { Runtime, RuntimeScope } from "../src/runtime";
import { withRouterHost, type RoutePage, type RouterHost } from "../router/router-view";
import { defineStore, readonly } from "../state/setup-store";
import type { EventApi } from "./contract";
import type { FrameStrata } from "./frame-layer";
import { mountModuleReplacements } from "./module-replacements";
import { createNativePanel } from "./panel-host";
import { mountProtectedView } from "./protected-view";
import type { NativeViewOptions } from "./view";

/** App-wide options for every view Kumi mounts: textures, fonts, control skins and media queries. */
export type AppTheme = Omit<NativeViewOptions, "rootLayer" | "bindings" | "manualTextBindings" | "layoutDiagnostics" | "regionsOnly"
    | "rootBackdrop" | "rootScale" | "unanchoredRoot" | "portalRoot">;

interface FileRouter {
    readonly pages: OwnedReadonlyArray<{ readonly path: string; readonly title?: string; readonly order?: number }>;
    has(this: void, path: string): boolean;
    render(this: void, path: string, context: object): ReturnType<ViewComponent> | undefined;
}

interface AppContext {
    readonly runtime: Runtime;
    readonly scope: RuntimeScope;
    readonly events: EventApi;
    readonly theme: AppTheme;
}

interface ViewHost {
    /** Apply pending changes to the view now instead of on the next frame. */
    refresh(this: void): Result<void>;
    /** The size of one physical pixel in the view's units. */
    readonly pixel: ReadonlyRef<number>;
}

interface WindowState {
    readonly config: ModuleWindow;
    readonly router: FileRouter;
    readonly owner: RuntimeScope;
    show?: (this: void) => void;
    hide?: (this: void) => void;
}

let app: AppContext | undefined;
const windowState = ref<WindowState | undefined>(undefined);
const windowOpen = ref(false);
const windowPath = ref<string | undefined>(undefined);
const viewContext = createContext<ViewHost>();

/** @internal The running addon, for hooks such as useEvent. */
export function appContext(this: void): AppContext | undefined {
    return app;
}

function routeExists(path: string) {
    const state = windowState.value;
    if (state === undefined) return false;
    if (state.router.has(path)) return true;
    for (const page of modulePages().value as OwnedReadonlyArray<ModulePage>) if (page.path === path) return true;
    return false;
}

function firstPath(state: WindowState) {
    if (state.config.start !== undefined) return state.config.start;
    for (const page of state.router.pages) return page.path;
    for (const page of modulePages().value as OwnedReadonlyArray<ModulePage>) return page.path;
    return undefined;
}

function mountWindow(state: WindowState): Result<void> {
    const context = app;
    if (context === undefined) return fail("The addon window needs a running addon");
    const { config } = state;
    const panel = createNativePanel(state.owner, context.events, config.width, config.height,
        (config.strata ?? "DIALOG") as FrameStrata, 0);
    if (!panel.ok) return panel;
    const host: RouterHost = {
        navigation: { path: windowPath as ReadonlyRef<string | undefined>, navigate: path => { navigateWindow(path); } },
        render: path => state.router.has(path) ? state.router.render(path, {}) : undefined,
        modulePages: modulePages(),
    };
    const mounted = panel.value.mount(context.runtime, owner => {
        const layout = withRouterHost(host, () => createElement(config.layout, {}), owner.protect);
        if (!layout.ok) throw new Error(layout.reason);
        return layout.value;
    }, {
        cssFlow: true, initialLayout: "sync", ...context.theme as OwnedRecord<NativeViewOptions>,
    });
    if (!mounted.ok) return mounted;
    state.owner.onDispose(mounted.value.dispose);
    state.show = panel.value.show;
    state.hide = panel.value.hide;
    return ok(undefined);
}

function navigateWindow(path: string): Result<void> {
    if (!routeExists(path)) return fail("The window has no page at " + path);
    windowPath.value = path;
    return ok(undefined);
}

function openWindow(path?: string): Result<void> {
    const state = windowState.value;
    if (state === undefined) return fail("The addon has no window. Declare window in the app module.");
    if (!state.owner.isActive()) return fail("The addon window has closed");
    const target = path ?? windowPath.value ?? firstPath(state);
    if (target === undefined) return fail("The addon window has no pages");
    const navigated = navigateWindow(target);
    if (!navigated.ok) return navigated;
    if (state.show === undefined) {
        const mounted = mountWindow(state);
        if (!mounted.ok) return mounted;
    }
    state.show?.();
    windowOpen.value = true;
    return ok(undefined);
}

function closeWindow() {
    windowState.value?.hide?.();
    windowOpen.value = false;
}

/**
 * The addon window declared by the app module. Open it from a button, a slash command or a store.
 *
 * ```ts
 * const window = useWindow();
 * window.toggle("/settings");
 * ```
 */
export const useWindow = defineStore("kumi/window", () => {
    const pages = computed(() => {
        const rows: RoutePage[] = [];
        const state = windowState.value;
        if (state === undefined) return rows;
        for (const page of state.router.pages) rows.push({ path: page.path, title: page.title ?? page.path, order: page.order ?? 0 });
        for (const page of modulePages().value as OwnedReadonlyArray<ModulePage>) rows.push({ path: page.path, title: page.title, order: page.order ?? 0 });
        return rows.sort((left, right) => left.order - right.order);
    });

    function open(this: void, path?: string): Result<void> {
        return openWindow(path);
    }

    function close(this: void): void {
        closeWindow();
    }

    function toggle(this: void, path?: string): Result<void> {
        if (windowOpen.value && (path === undefined || path === windowPath.value)) {
            closeWindow();
            return ok(undefined);
        }
        return openWindow(path);
    }

    function navigate(this: void, path: string): Result<void> {
        return navigateWindow(path);
    }

    return { isOpen: readonly(windowOpen), path: readonly(windowPath), pages, open, close, toggle, navigate };
});

/** Inside a HUD view: refresh it now, or read the size of one physical pixel. */
export function useViewHost(this: void): ViewHost {
    const host = viewContext.use();
    if (host === undefined) throw new Error("useViewHost works during the setup of a module view");
    return host;
}

function mountView(context: AppContext, component: ViewComponent, strata: string, scope: RuntimeScope): Result<void> {
    const mounted = mountProtectedView(context.runtime, scope, (_view, refresh, pixel) => {
        const rendered = viewContext.run({ refresh, pixel }, () => createElement(component, {}), scope.protect);
        if (!rendered.ok) throw new Error(formatFailure(rendered));
        return rendered.value;
    }, { ...context.theme as OwnedRecord<NativeViewOptions>, rootLayer: { strata: strata as FrameStrata } });
    return mounted.ok ? ok(undefined) : mounted;
}

function mountViews(context: AppContext, id: string, views: OwnedReadonlyArray<ViewComponent | ModuleView>, scope: RuntimeScope): Result<void> {
    for (const view of views) {
        const component = typeof view === "function" ? view : view.component;
        const strata = typeof view === "function" ? "MEDIUM" : view.strata ?? "MEDIUM";
        const mounted = mountView(context, component, strata, scope);
        if (!mounted.ok) return fail("Module " + id + ": " + mounted.reason);
    }
    return ok(undefined);
}

function mountUi(id: string, ui: ModuleUi, scope: RuntimeScope): Result<void> {
    const context = app;
    if (context === undefined) return fail("Module " + id + " declares UI but the addon is not running");
    if (ui.window !== undefined) {
        if (windowState.value !== undefined) return fail("Module " + id + ": the addon already has a window");
        const router = ui.window.routes as Result<FileRouter>;
        if (router === undefined || typeof router !== "object" || !("ok" in router)) {
            return fail("Module " + id + ": window.routes must be the router from @kumi/routes");
        }
        if (!router.ok) return fail("Module " + id + ": " + router.reason);
        windowState.value = { config: ui.window, router: router.value, owner: scope };
        const released = scope.onDispose(() => {
            closeWindow();
            windowState.value = undefined;
        });
        if (!released.ok) return released;
    }
    const views = (ui.views ?? []) as OwnedReadonlyArray<ViewComponent | ModuleView>;
    const replacements = ui.replaces as OwnedReadonlyArray<ModuleReplacement> | undefined;
    if (replacements !== undefined && replacements.length > 0) {
        return mountModuleReplacements(context.runtime, scope, id, replacements,
            viewScope => mountViews(context, id, views, viewScope));
    }
    return mountViews(context, id, views, scope);
}

/** @internal Called by startAddon before the root module activates. */
export function installAppUi(this: void, runtime: Runtime, scope: RuntimeScope, events: EventApi, theme: AppTheme): void {
    app = { runtime, scope, events, theme };
    installModuleUi(mountUi);
    scope.onDispose(() => {
        if (app?.scope === scope) app = undefined;
        installModuleUi(undefined);
    });
}

