import type { RegisteredPath } from "@kumi/core";
import { hostFrames } from "../src/frame-scheduler";
import { createContext } from "../src/context";
import { createElement } from "../src/elements";
import { installModuleUi, modulePages, type ModulePage, type ModuleReplacement, type ModuleUi, type ModuleView, type ModuleWindow, type ViewComponent } from "../src/module-ui";
import { mergePages, orderPages } from "../src/page-order";
import { ownedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { computed } from "../src/reactive-scope";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { fail, formatFailure, ok, type Failure, type Result } from "../src/result";
import type { Runtime, RuntimeScope } from "../src/runtime";
import { bindModuleSetup, runModuleSetup } from "../src/service-context";
import type { Inject } from "../src/store-host";
import { withRouterHost, type RoutePage, type RouterHost } from "../router/router-view";
import { defineStore, readonly } from "../state/setup-store";
import { unlockedActionSlot } from "./action-button";
import type { EventApi } from "./contract";
import type { FrameStrata } from "./frame-layer";
import { mountModuleReplacements } from "./module-replacements";
import { createNativePanel } from "./panel-host";
import { mountProtectedView } from "./protected-view";
import type { NativeViewOptions } from "./view";

/** App-wide options for every view Kumi mounts: textures, fonts, control skins and media queries. */
export type AppTheme = Omit<NativeViewOptions, "rootLayer" | "bindings" | "manualTextBindings" | "layoutDiagnostics" | "regionsOnly"
    | "rootBackdrop" | "rootScale" | "unanchoredRoot" | "portalRoot" | "unprotectedOnly" | "completeStagedMount">;

interface FileRouter {
    readonly pages: OwnedReadonlyArray<{ readonly path: RegisteredPath; readonly title?: string; readonly order?: number }>;
    has(this: void, path: string): boolean;
    render(this: void, path: string, context: object): ReturnType<ViewComponent> | undefined;
}

interface AppContext {
    readonly runtime: Runtime;
    readonly scope: RuntimeScope;
    readonly events: EventApi;
    readonly theme: AppTheme;
    combat?: ReadonlyRef<boolean>;
}

interface ViewHost {
    /** Apply pending changes to the view now instead of on the next frame. */
    refresh(this: void): Result<void>;
    /** The size of one physical pixel in the view's units. */
    readonly pixel: ReadonlyRef<number>;
}

interface WindowState {
    readonly config: ModuleWindow;
    readonly resolve?: Inject;
    readonly router: FileRouter;
    readonly filePages: OwnedReadonlyArray<RoutePage>;
    readonly owner: RuntimeScope;
    panel?: WindowPanel;
    opening?: RuntimeScope;
    inCombat?: boolean;
    resumePath?: string;
}

type WindowPanel = Extract<ReturnType<typeof createNativePanel>, { ok: true }>["value"];

let app: AppContext | undefined;
const windowState = ref<WindowState | undefined>(undefined);
const windowOpen = ref(false);
const windowOpening = ref(false);
const windowPath = ref<RegisteredPath | undefined>(undefined);
const viewContext = createContext<ViewHost>();

/** @internal The running addon, for hooks such as useEvent. */
export function appContext(this: void): AppContext | undefined {
    return app;
}

function routeExists(path: string): path is RegisteredPath {
    const state = windowState.value;
    if (state === undefined) return false;
    if (state.router.has(path)) return true;
    for (const page of modulePages().value as OwnedReadonlyArray<ModulePage>) if (page.path === path) return true;
    return false;
}

function firstPath(state: WindowState) {
    if (state.config.start !== undefined && routeExists(state.config.start)) return state.config.start;
    for (const page of state.router.pages) return page.path;
    for (const page of modulePages().value as OwnedReadonlyArray<ModulePage>) return page.path;
    return undefined;
}

function mountWindow(state: WindowState, owner: RuntimeScope,
    complete?: NativeViewOptions["completeStagedMount"]): Result<WindowPanel> {
    const context = app;
    if (context === undefined) return fail("The addon window needs a running addon");
    const { config } = state;
    const panel = createNativePanel(owner, context.events, config.width, config.height,
        (config.strata ?? "DIALOG") as FrameStrata, 0);
    if (!panel.ok) return panel;
    const host: RouterHost = {
        navigation: { path: windowPath as ReadonlyRef<string | undefined>, navigate: path => { navigateSettings(path); } },
        visible: windowOpen,
        render: path => state.router.has(path)
            ? runModuleSetup(state.owner, state.resolve, () => state.router.render(path, {})) : undefined,
        modulePages: modulePages(),
        fallback: () => firstPath(state),
    };
    const mounted = panel.value.mount(context.runtime, owner => {
        const layout = withRouterHost(host, () => createElement(bindModuleSetup(state.owner, state.resolve, config.layout), {}), owner.protect);
        if (!layout.ok) throw new Error(layout.reason);
        return layout.value;
    }, {
        cssFlow: true, initialLayout: "sync", ...context.theme as OwnedRecord<NativeViewOptions>, layoutLabel: "addon window",
        completeStagedMount: complete, unprotectedOnly: complete === undefined ? undefined : true,
    });
    if (!mounted.ok) return mounted;
    const cleanup = owner.onDispose(mounted.value.dispose);
    if (cleanup.ok) return panel;
    mounted.value.dispose();
    return cleanup;
}

function cancelOpening(state: WindowState) {
    const opening = state.opening;
    state.opening = undefined;
    windowOpening.value = false;
    opening?.dispose();
}

function showWindow(panel: WindowPanel) {
    panel.show();
    windowOpen.value = panel.isShown();
}

function windowBlocked(state: WindowState): boolean {
    return state.config.suspendInCombat === true && (state.inCombat === true || !unlockedActionSlot());
}

function hideWindow(state: WindowState) {
    cancelOpening(state);
    state.panel?.hide();
    windowOpen.value = false;
}

function suspendWindow(state: WindowState) {
    if (!windowOpen.value && !windowOpening.value) return;
    state.resumePath = windowPath.value;
    hideWindow(state);
}

function installWindowCombat(state: WindowState, events: EventApi): Result<void> {
    if (state.config.suspendInCombat !== true) return ok(undefined);
    const entering = events.on(state.owner, "PLAYER_REGEN_DISABLED", () => {
        state.inCombat = true;
        suspendWindow(state);
    });
    if (!entering.ok) return entering;
    const leaving = events.on(state.owner, "PLAYER_REGEN_ENABLED", () => {
        state.inCombat = false;
        state.owner.nextTick(() => {
            const path = state.resumePath;
            if (path === undefined || windowBlocked(state)) return;
            state.resumePath = undefined;
            const target = routeExists(path) ? path : firstPath(state);
            if (target === undefined) return;
            const opened = openWindow(target);
            if (!opened.ok) return opened;
        }, "Next tick / resume addon window");
    });
    return leaving.ok ? ok(undefined) : leaving;
}

function stageWindow(state: WindowState) {
    const attempt = state.owner.fork();
    const key = {};
    let panel: WindowPanel | undefined;
    state.opening = attempt;
    windowOpening.value = true;
    attempt.onDispose(() => { hostFrames(attempt).cancel(key); });

    function finish(failure?: Failure) {
        if (state.opening !== attempt) return;
        if (windowBlocked(state)) { suspendWindow(state); return; }
        if (failure !== undefined || panel === undefined) {
            cancelOpening(state);
            return failure ?? fail("The initial window mount did not create a panel");
        }
        state.panel = panel;
        state.opening = undefined;
        windowOpening.value = false;
        showWindow(panel);
    }

    hostFrames(attempt).queue(key, () => {
        if (!attempt.isActive()) return;
        const mounted = attempt.protect(() => mountWindow(state, attempt, finish));
        const result = mounted.ok ? mounted.value : mounted;
        if (!result.ok) return finish(result);
        panel = result.value;
    }, { lane: "user", label: "Prepare window JSX" });
}

function navigateWindow(path: string): Result<void> {
    if (!routeExists(path)) return fail("The window has no page at " + String(path));
    windowPath.value = path;
    return ok(undefined);
}

function navigateSettings(path: string): Result<void> {
    const state = windowState.value;
    if (state !== undefined && windowBlocked(state)) return ok(undefined);
    return windowOpening.value ? openWindow(path) : navigateWindow(path);
}

function openWindow(path?: string): Result<void> {
    const state = windowState.value;
    if (state === undefined) return fail("The addon has no window. Declare window in the app module.");
    if (!state.owner.isActive()) return fail("The addon window has closed");
    if (windowBlocked(state)) return ok(undefined);
    const lastPath = windowPath.value;
    const target = path ?? (lastPath !== undefined && routeExists(lastPath) ? lastPath : firstPath(state));
    if (target === undefined) return fail("The addon window has no pages");
    const previous = windowPath.value;
    const navigated = navigateWindow(target);
    if (!navigated.ok) return navigated;
    state.resumePath = undefined;
    if (state.panel !== undefined) {
        showWindow(state.panel);
        return ok(undefined);
    }
    if (state.config.mount === "staged") {
        if (state.opening !== undefined && target !== previous) cancelOpening(state);
        if (state.opening === undefined) stageWindow(state);
        return ok(undefined);
    }
    const mounted = mountWindow(state, state.owner);
    if (!mounted.ok) return mounted;
    state.panel = mounted.value;
    showWindow(mounted.value);
    return ok(undefined);
}

function closeWindow() {
    const state = windowState.value;
    if (state !== undefined) {
        state.resumePath = undefined;
        hideWindow(state);
    }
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
    const pages = computed((): RoutePage[] => {
        const state = windowState.value;
        const rows = ownedArray<RoutePage>();
        if (state === undefined) return rows;
        for (const page of modulePages().value as OwnedReadonlyArray<ModulePage>) {
            rows.push({ path: page.path, title: page.title, order: page.order ?? 0 });
        }
        return mergePages(state.filePages, rows);
    });

    function open(this: void, path?: RegisteredPath): Result<void> {
        return openWindow(path);
    }

    function close(this: void): void {
        closeWindow();
    }

    function toggle(this: void, path?: RegisteredPath): Result<void> {
        if ((windowOpen.value || windowOpening.value) && (path === undefined || path === windowPath.value)) {
            closeWindow();
            return ok(undefined);
        }
        return openWindow(path);
    }

    function navigate(this: void, path: RegisteredPath): Result<void> {
        return navigateSettings(path);
    }

    return { isOpen: readonly(windowOpen), isOpening: readonly(windowOpening), path: readonly(windowPath), pages, open, close, toggle, navigate };
});

/** Inside a HUD view: refresh it now, or read the size of one physical pixel. */
export function useViewHost(this: void): ViewHost {
    const host = viewContext.use();
    if (host === undefined) throw new Error("useViewHost works during the setup of a module view");
    return host;
}

function mountView(context: AppContext, { component, strata = "MEDIUM", combatUpdates, combatMount }: ModuleView, scope: RuntimeScope,
    label: string, resolve?: Inject): Result<void> {
    const setup = bindModuleSetup(scope, resolve, component);
    const mounted = mountProtectedView(context.runtime, scope, (_view, refresh, pixel) => {
        const rendered = viewContext.run({ refresh, pixel }, () => createElement(setup, {}), scope.protect);
        if (!rendered.ok) throw new Error(formatFailure(rendered));
        return rendered.value;
    }, { ...context.theme as OwnedRecord<NativeViewOptions>, rootLayer: { strata: strata as FrameStrata }, combatUpdates, combatMount, layoutLabel: label }, "Update " + label);
    return mounted.ok ? ok(undefined) : mounted;
}

function mountViews(context: AppContext, id: string, views: OwnedReadonlyArray<ViewComponent | ModuleView>, scope: RuntimeScope,
    resolve?: Inject): Result<void> {
    for (let index = 0; index < views.length; index++) {
        const view = views[index]!;
        const label = id + " view " + String(index + 1);
        const mount = () => mountView(context, typeof view === "function" ? { component: view } : view, scope, label, resolve);
        const mounted = hostFrames(scope).measure?.("Mount " + label, mount) ?? mount();
        if (!mounted.ok) return fail("Module " + id + ": " + mounted.reason);
    }
    return ok(undefined);
}

function mountUi(id: string, ui: ModuleUi, scope: RuntimeScope, resolve?: Inject): Result<void> {
    const context = app;
    if (context === undefined) return fail("Module " + id + " declares UI but the addon is not running");
    if (ui.window !== undefined) {
        if (windowState.value !== undefined) return fail("Module " + id + ": the addon already has a window");
        const router = ui.window.routes as Result<FileRouter>;
        if (router === undefined || typeof router !== "object" || !("ok" in router)) {
            return fail("Module " + id + ": window.routes must be the router from @kumi/routes");
        }
        if (!router.ok) return fail("Module " + id + ": " + router.reason);
        const files = ownedArray<RoutePage>();
        for (const page of router.value.pages) {
            files.push({ path: page.path, title: page.title ?? page.path, order: page.order ?? 0 });
        }
        const state: WindowState = { config: ui.window, router: router.value, owner: scope, resolve, filePages: orderPages(files) };
        const combat = installWindowCombat(state, context.events);
        if (!combat.ok) return combat;
        windowState.value = state;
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
            viewScope => mountViews(context, id, views, viewScope, resolve));
    }
    return mountViews(context, id, views, scope, resolve);
}

/** @internal Called by startAddon before the root module activates. */
export function installAppUi(this: void, runtime: Runtime, scope: RuntimeScope, events: EventApi, theme: AppTheme): void {
    app = { runtime, scope, events, theme };
    installModuleUi(mountUi, window => {
        const routes = window.routes as Result<FileRouter> | undefined;
        return typeof routes === "object" && routes?.ok === true ? routes.value.pages : undefined;
    });
    scope.onDispose(() => {
        if (app?.scope === scope) app = undefined;
        installModuleUi(undefined);
    });
}
