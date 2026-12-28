import type { RegisteredPath } from "./index";
import { createElement, type UIElement } from "./elements";
import { jsxMap } from "./keyed-list";
import { ownedArray, ownedMap, type OwnedReadonlyArray } from "./owned-collections";
import { mergePages, orderPages } from "./page-order";
import { ref, type ReadonlyRef, type SignalRef } from "./reactivity";
import { fail, ok, type Result } from "./result";
import type { RuntimeScope } from "./runtime";
import { bindModuleSetup } from "./service-context";
import type { Inject } from "./store-host";

/** A component that takes no props, such as a HUD view or a page. It can use stores and model hooks. */
export type ViewComponent = (this: void, props: Record<string, never>) => UIElement;
/** A component another module renders through `<Extensions name>`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ExtensionComponent = (this: void, props: any) => UIElement;

/** A view a module shows on screen while it is active. */
export interface ModuleView {
    readonly component: ViewComponent;
    /** The frame strata of the view's root, `"MEDIUM"` by default. */
    readonly strata?: string;
    /** Allow an already mounted, unprotected visual tree to update during combat. */
    readonly combatUpdates?: true;
    /** Allow an owned, unprotected visual tree to mount and update in combat. */
    readonly combatMount?: true;
}

/** A synchronous WoW adapter for the native UI displaced by a module's views. */
export interface ModuleReplacement {
    /** Capture the native state, hide the frame and unregister its events. */
    readonly disable: (this: void) => Result<void> | void;
    /** Restore the captured state, including after an incomplete disable. */
    readonly restore: (this: void) => Result<void> | void;
}

/** A page a module adds to the addon window while it is active. */
export interface ModulePage {
    /** The page's path in the window, such as `"/history"`. */
    readonly path: RegisteredPath;
    readonly title: string;
    readonly component: ViewComponent;
    /** Position among the window's pages. Lower values come first. */
    readonly order?: number;
}

/** The addon's main window, declared once by the app module. */
export interface ModuleWindow {
    /** The generated router: `import { router } from "@kumi/routes"`. */
    readonly routes: unknown;
    /** The window's frame. Render `<RouterView />` where the active page goes. */
    readonly layout: ViewComponent;
    readonly width: number;
    readonly height: number;
    /** The page to open first. Defaults to the first file route. */
    readonly start?: RegisteredPath;
    /** Build the first unprotected window across frames, then reveal it once layout is ready. */
    readonly mount?: "staged";
    /** Hide the window in combat and restore its previous page when combat ends. */
    readonly suspendInCombat?: true;
    /** `"DIALOG"` by default. */
    readonly strata?: string;
}

/** UI a module contributes. Kumi mounts and removes it with the module. */
export interface ModuleUi {
    readonly views?: readonly (ViewComponent | ModuleView)[];
    readonly replaces?: readonly ModuleReplacement[];
    readonly extensions?: Readonly<Record<string, ExtensionComponent | readonly ExtensionComponent[]>>;
    readonly pages?: readonly ModulePage[];
    readonly window?: ModuleWindow;
}

type PlatformUi = (this: void, id: string, ui: ModuleUi, scope: RuntimeScope, resolve?: Inject) => Result<void>;

interface Extension {
    readonly id: number;
    readonly component: ExtensionComponent;
}

let platform: PlatformUi | undefined;
type FilePages = (this: void, window: ModuleWindow) => readonly { readonly path: string }[] | undefined;
let filePages: FilePages | undefined;
const owners = ownedMap<string, string>();
let lastExtension = 0;
const points = ownedMap<string, SignalRef<readonly Extension[]>>();
const pages = ref<readonly ModulePage[]>([]);

// Copy into SDK-owned arrays: the native compiler needs proven sequences for loops and spreads.
function joined<Item extends object>(first: readonly Item[], second: readonly Item[]): readonly Item[] {
    const list = ownedArray<Item>();
    for (const item of first as OwnedReadonlyArray<Item>) list.push(item);
    for (const item of second as OwnedReadonlyArray<Item>) list.push(item);
    return list;
}

function without<Item extends object>(list: readonly Item[], removed: readonly Item[]): readonly Item[] {
    const kept = ownedArray<Item>();
    for (const item of list as OwnedReadonlyArray<Item>) if (!(removed as OwnedReadonlyArray<Item>).includes(item)) kept.push(item);
    return kept;
}

function point(name: string) {
    let entries = points.get(name);
    if (entries === undefined) {
        entries = ref<readonly Extension[]>([]);
        points.set(name, entries);
    }
    return entries;
}

/** @internal The platform mounts views and the window. */
export function installModuleUi(this: void, host: PlatformUi | undefined, routes?: FilePages): void {
    platform = host;
    filePages = routes;
}

/** The pages modules added to the window, in order. */
export function modulePages(this: void): ReadonlyRef<readonly ModulePage[]> {
    return pages;
}

// Reserve the complete set before publishing any contributions. A module can register
// file routes and dynamic pages in the same activation, in either load order.
function reservePages(id: string, ui: ModuleUi, scope: RuntimeScope): Result<void> {
    const paths = ownedArray<string>();
    const files = ui.window === undefined ? undefined : filePages?.(ui.window);
    if (files !== undefined) {
        for (const page of files as OwnedReadonlyArray<{ path: string }>) paths.push(page.path);
    }
    const added = ui.pages as OwnedReadonlyArray<ModulePage> | undefined;
    if (added !== undefined) {
        for (const page of added) {
            if (!page.path.startsWith("/")) return fail("Module " + id + ": page path " + page.path + " must start with /");
            paths.push(page.path);
        }
    }
    if (paths.length === 0) return ok(undefined);
    const seen = new Set<string>();
    for (const path of paths) {
        const previous = seen.has(path) ? id : owners.get(path);
        if (previous !== undefined) return fail("Module " + id + ": page " + path + " already declared by " + previous);
        seen.add(path);
    }
    const release = scope.onDispose(() => {
        for (const path of paths) owners.delete(path);
    });
    if (!release.ok) return release;
    for (const path of paths) owners.set(path, id);
    return ok(undefined);
}

/** @internal Register a module's extensions and pages, then let the platform mount its views and window. */
export function mountModuleUi(this: void, id: string, ui: ModuleUi, scope: RuntimeScope, resolve?: Inject): Result<void> {
    const views = ui.views as OwnedReadonlyArray<ViewComponent | ModuleView> | undefined;
    const replaces = ui.replaces as OwnedReadonlyArray<ModuleReplacement> | undefined;
    const hasViews = views !== undefined && views.length > 0;
    const hasReplacements = replaces !== undefined && replaces.length > 0;
    if (hasReplacements && !hasViews) return fail("Module " + id + ": replaces requires at least one view");

    if ((hasViews || ui.window !== undefined) && platform === undefined) {
        return fail("Module " + id + " declares views or a window. Start the addon with startAddon.");
    }
    if (ui.pages !== undefined || ui.window !== undefined) {
        const reserved = reservePages(id, ui, scope);
        if (!reserved.ok) return reserved;
    }

    const extensions = ui.extensions;
    if (extensions !== undefined) {
        for (const name of Object.keys(extensions)) {
            const value = extensions[name];
            const components = (typeof value === "function" ? [value] : value) as OwnedReadonlyArray<ExtensionComponent>;
            const entries = point(name);
            const added = ownedArray<Extension>();
            for (const component of components) {
                added.push({ id: ++lastExtension, component: bindModuleSetup(scope, resolve, component) });
            }
            entries.value = joined(entries.value, added);
            const removed = scope.onDispose(() => {
                entries.value = without(entries.value, added);
            });
            if (!removed.ok) return removed;
        }
    }
    const definitions = ui.pages as OwnedReadonlyArray<ModulePage> | undefined;
    if (definitions !== undefined && definitions.length > 0) {
        // The same module declaration may be re-enabled within one reactive flush.
        const added = ownedArray<ModulePage>();
        for (const page of definitions) {
            const component = bindModuleSetup(scope, resolve, page.component);
            added.push({ path: page.path, title: page.title, component, order: page.order });
        }
        pages.value = mergePages(pages.value as OwnedReadonlyArray<ModulePage>, orderPages(added));
        const removed = scope.onDispose(() => {
            pages.value = without(pages.value, added);
        });
        if (!removed.ok) return removed;
    }
    if (!hasViews && ui.window === undefined) return ok(undefined);
    return platform!(id, ui, scope, resolve);
}

/**
 * Render the components that active modules add to an extension point.
 * A plugin's extensions appear when it starts and disappear when it stops.
 *
 * ```tsx
 * <Extensions name="hud.sections" />
 * ```
 */
export function Extensions(this: void, props: { readonly name: string; readonly props?: object }): UIElement {
    const entries = point(props.name);
    const inputs = props.props ?? {};
    return jsxMap(() => entries.value, entry => entry.id, entry => createElement(entry.component, inputs));
}
