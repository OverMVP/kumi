import { createContext } from "../src/context";
import { createElement, type Element, type UIElement } from "../src/elements";
import { jsxMap } from "../src/keyed-list";
import type { ModulePage } from "../src/module-ui";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { computed, currentScope, withReactiveScope } from "../src/reactive-scope";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { fail, formatFailure, ok, type Protect, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { ClassNames } from "../src/style-classes";
import { withNavigation, type Navigation } from "./navigation";

/** A page the window can show: a file route or a page a module added. */
export interface RoutePage {
    readonly path: string;
    readonly title: string;
    readonly order: number;
}

/** What `<RouterView>` needs from its window. */
export interface RouterHost {
    readonly navigation: Navigation<string>;
    /** Render a file route, or return undefined when the path is not a file route. */
    render(this: void, path: string): UIElement | undefined;
    readonly modulePages: ReadonlyRef<readonly ModulePage[]>;
}

type Activation = (this: void, scope: RuntimeScope) => void;

interface PageSetup {
    readonly activations: OwnedArray<Activation>;
}

const hostContext = createContext<RouterHost>();
const pageContext = createContext<PageSetup>();

/** @internal Render the window layout with its router. */
export function withRouterHost<View>(this: void, host: RouterHost, render: (this: void) => View, protect: Protect) {
    return withNavigation(host.navigation, () => {
        const result = hostContext.run(host, render, protect);
        if (!result.ok) throw new Error(formatFailure(result));
        return result.value;
    }, protect);
}

/**
 * Run code each time the page becomes the active page. The scope closes when the user leaves the page,
 * so subscriptions and timers made inside stop on their own. Call it during the page's setup.
 */
export function onActivated(this: void, run: Activation): void {
    const page = pageContext.use();
    if (page === undefined) throw new Error("onActivated works only during the setup of a page shown by <RouterView>");
    page.activations.push(run);
}

/** Run code when the user leaves the page. Call it during the page's setup. */
export function onDeactivated(this: void, run: (this: void) => void): void {
    onActivated(scope => { scope.onDispose(run); });
}

interface Visit {
    readonly path: string;
    readonly scope: RuntimeScope;
    readonly activations: OwnedArray<Activation>;
    readonly content?: UIElement;
}

/**
 * Show the window's active page. Visited pages stay mounted and hidden, so their state and controls
 * survive switching pages. Pass `className` to style the box around each page.
 */
export function RouterView(this: void, props: { readonly className?: ClassNames }): UIElement {
    const host = hostContext.use();
    const owner = currentScope();
    if (host === undefined || owner === undefined) throw new Error("<RouterView> works inside the addon window's layout");
    const visits = ref<readonly Visit[]>([]);
    let activity: RuntimeScope | undefined;
    let active: Visit | undefined;

    function renderPage(path: string): Result<UIElement> {
        const page = host!.render(path);
        if (page !== undefined) return ok(page);
        for (const added of host!.modulePages.value as OwnedReadonlyArray<ModulePage>) {
            if (added.path === path) return ok(createElement(added.component, {}));
        }
        return fail("No page at " + path);
    }

    function visit(path: string): Visit | undefined {
        for (const existing of visits.value as OwnedReadonlyArray<Visit>) if (existing.path === path) return existing;
        const scope = owner!.fork();
        const activations = ownedArray<Activation>();
        const rendered = withNavigation(host!.navigation, () => withReactiveScope(scope, () => {
            const result = pageContext.run({ activations }, () => renderPage(path), scope.protect);
            return result.ok ? result.value : result;
        }), scope.protect);
        const flat = rendered.ok ? rendered.value : rendered;
        const content = flat.ok ? flat.value : flat;
        if (!content.ok) {
            scope.dispose();
            throw new Error(content.reason);
        }
        const created: Visit = { path, scope, activations, content: content.value };
        const next = ownedArray<Visit>();
        for (const existing of visits.value as OwnedReadonlyArray<Visit>) next.push(existing);
        next.push(created);
        visits.value = next;
        return created;
    }

    function activate(path: string | undefined) {
        if (active?.path === path) return;
        const previous = activity;
        activity = undefined;
        active = undefined;
        previous?.dispose();
        if (path === undefined) return;
        const next = visit(path);
        if (next === undefined) return;
        active = next;
        const scope = next.scope.fork();
        activity = scope;
        for (const run of next.activations) run(scope);
    }

    const watched = owner.watch(() => host.navigation.path.value, path => { activate(path); }, true);
    if (!watched.ok) throw new Error(watched.reason);
    owner.onDispose(() => { activity?.dispose(); });

    const view = jsxMap(() => visits.value, entry => entry.path, entry => createElement("div", {
        className: props.className,
        shown: computed(() => host.navigation.path.value === entry.path),
    }, entry.content));
    // A cold window has one initial visit. Its native subtree can stage with the hidden window.
    return { ...view as OwnedRecord<Element<"keyedList">>, props: { mount: view.props.mount, stageFirstRow: true } };
}
