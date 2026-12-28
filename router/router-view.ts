import type { RegisteredPath } from "@kumi/core";
import { createContext } from "../src/context";
import { createElement, type Element, type UIElement } from "../src/elements";
import { jsxMap } from "../src/keyed-list";
import type { ModulePage } from "../src/module-ui";
import { ownedArray, type OwnedArray, type OwnedReadonlyArray, type OwnedRecord } from "../src/owned-collections";
import { computed, currentScope, withReactiveScope } from "../src/reactive-scope";
import { ref, type ReadonlyRef } from "../src/reactivity";
import { fail, formatFailure, ok, type Failure, type Protect, type Result } from "../src/result";
import type { RuntimeScope } from "../src/runtime";
import type { ClassNames } from "../src/style-classes";
import { withNavigation, type Navigation } from "./navigation";
import { useSuspenseBoundary, type Suspension } from "./suspense";

/** A page the window can show: a file route or a page a module added. */
export interface RoutePage {
    readonly path: RegisteredPath;
    readonly title: string;
    readonly order: number;
}

/** What `<RouterView>` needs from its window. */
export interface RouterHost {
    readonly navigation: Navigation<string>;
    readonly visible?: ReadonlyRef<boolean>;
    /** Render a file route, or return undefined when the path is not a file route. */
    render(this: void, path: string): UIElement | undefined;
    readonly modulePages: ReadonlyRef<readonly ModulePage[]>;
    /** Choose another page if the current module stops while the window is open. */
    fallback?(this: void): string | undefined;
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
 * Run code each time the page becomes active. The scope closes when the user leaves the page or hides its window,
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
    readonly key: number;
    readonly registration?: ModulePage;
    readonly path: string;
    readonly scope: RuntimeScope;
    readonly activations: OwnedArray<Activation>;
    readonly content?: UIElement;
}

interface RouteAttempt {
    readonly registration?: ModulePage;
    readonly path: string;
    readonly scope: RuntimeScope;
    readonly hold: Suspension;
    visit?: Visit;
    ready: boolean;
}

/**
 * Show the window's active page. Visited pages stay mounted and hidden, so their state and controls
 * survive switching pages. Pass `className` to style the box around each page.
 */
export function RouterView(this: void, props: { readonly className?: ClassNames }): UIElement {
    const host = hostContext.use();
    const owner = currentScope();
    if (host === undefined || owner === undefined) throw new Error("<RouterView> works inside the addon window's layout");
    const suspense = useSuspenseBoundary();
    const visits = ref<readonly Visit[]>([]);
    const displayed = ref<Visit | undefined>(undefined);
    // Logical activation may precede the native keyed row. Keep the last painted
    // visit until its successor has mounted, including cold navigation under load.
    const painted = ref<Visit | undefined>(undefined);
    let activity: RuntimeScope | undefined;
    let last: Visit | undefined;
    let pending: RouteAttempt | undefined;
    let initial = true;
    let serial = 0;
    let registrations = host.modulePages.value;
    let removedPath: string | undefined;

    function registration(path: string, pages = host!.modulePages.value) {
        for (const page of pages as OwnedReadonlyArray<ModulePage>) {
            if (page.path === path) return page;
        }
    }

    function renderPage(path: string): Result<UIElement> {
        const page = host!.render(path);
        if (page !== undefined) return ok(page);
        for (const added of host!.modulePages.value as OwnedReadonlyArray<ModulePage>) {
            if (added.path === path) return ok(createElement(added.component, {}));
        }
        return fail("No page at " + path);
    }

    function visited(path: string): Visit | undefined {
        for (const existing of visits.value as OwnedReadonlyArray<Visit>) if (existing.path === path) return existing;
    }

    function createVisit(path: string): Result<Visit> {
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
            return content;
        }
        return ok({ path, key: ++serial, registration: registration(path), scope, activations, content: content.value });
    }

    function remember(entry: Visit) {
        const next = ownedArray<Visit>();
        for (const existing of visits.value as OwnedReadonlyArray<Visit>) next.push(existing);
        next.push(entry);
        visits.value = next;
    }

    function deactivate() {
        activity?.dispose();
        activity = undefined;
    }

    function display(next?: Visit, waitForRow = false) {
        if (!waitForRow || painted.value === undefined) painted.value = next;
        if (displayed.value !== next) {
            deactivate();
            displayed.value = next;
        }
        if (next === undefined || activity !== undefined) return;
        last = next;
        const scope = next.scope.fork();
        activity = scope;
        for (const run of next.activations) run(scope);
    }

    function cancel() {
        const attempt = pending;
        pending = undefined;
        if (attempt === undefined) return;
        attempt.hold.cancel();
        attempt.scope.dispose();
        const visit = attempt.visit;
        if (visit === undefined || attempt.ready) return;
        visits.value = (visits.value as OwnedReadonlyArray<Visit>).filter(entry => entry !== visit);
        visit.scope.dispose();
    }

    function failAttempt(attempt: RouteAttempt, failure: Failure) {
        if (!isCurrent(attempt)) return;
        cancel();
        if (last !== undefined) {
            display(last);
            host!.navigation.navigate(last.path);
        }
        return failure;
    }

    function isCurrent(attempt: RouteAttempt) {
        return pending === attempt && host!.visible?.value !== false && host!.navigation.path.value === attempt.path
            && attempt.registration === registration(attempt.path);
    }

    function prepare(path: string) {
        const scope = owner!.fork();
        const hold = suspense!(() => {
            const attempt = pending;
            if (attempt?.scope !== scope || !attempt.ready || !isCurrent(attempt)) return;
            pending = undefined;
            scope.dispose();
            display(attempt.visit);
        });
        const attempt: RouteAttempt = { path, registration: registration(path), scope, hold, ready: false };
        pending = attempt;
        display();
        scope.nextTick(() => {
            if (!isCurrent(attempt)) return;
            const created = createVisit(path);
            if (!created.ok) return failAttempt(attempt, created);
            attempt.visit = created.value;
            remember(created.value);
        });
    }

    function stageRow(tree: UIElement, scope: RuntimeScope) {
        const attempt = pending;
        if (suspense === undefined) {
            const next = displayed.value;
            if (next !== undefined && next.key === tree.key && painted.value !== next) {
                scope.nextTick(() => {
                    if (displayed.value === next) painted.value = next;
                });
            }
            return;
        }
        if (attempt?.visit === undefined || tree.key !== attempt.visit.key || attempt.ready) return;
        const release = attempt.scope.onDispose(scope.dispose);
        if (!release.ok) return;
        return (failure?: Failure) => {
            release.value();
            if (!isCurrent(attempt)) return;
            if (failure !== undefined) { failAttempt(attempt, failure); return; }
            attempt.ready = true;
            attempt.hold.ready();
        };
    }

    function prune() {
        if (pending !== undefined && pending.registration !== registration(pending.path)) cancel();
        const current = visits.value as OwnedReadonlyArray<Visit>;
        const kept = ownedArray<Visit>();
        for (const visit of current) {
            if (visit.registration === undefined || visit.registration === registration(visit.path)) {
                kept.push(visit);
                continue;
            }
            if (displayed.value === visit) display();
            if (painted.value === visit) painted.value = undefined;
            if (last === visit) last = undefined;
            visit.scope.dispose();
        }
        if (kept.length !== current.length) visits.value = kept;
    }

    const watched = owner.watch(() => ({
        path: host.navigation.path.value, visible: host.visible?.value !== false, pages: host.modulePages.value,
    }), ({ path, visible, pages }) => {
        if (pages !== registrations) {
            const previous = registrations;
            registrations = pages;
            prune();
            if (path !== undefined && registration(path, previous) !== undefined) removedPath = path;
        }
        if (path !== undefined && path === removedPath && registration(path) === undefined) {
            cancel();
            display();
            const fallback = host.fallback?.();
            if (fallback !== undefined && fallback !== path) host.navigation.navigate(fallback);
            return;
        }
        removedPath = undefined;
        const first = initial;
        initial = false;
        if (path === undefined) { cancel(); display(); return; }
        if (!first && !visible) { cancel(); deactivate(); return; }
        if (path === pending?.path) return;
        if (path === displayed.value?.path) { display(displayed.value); return; }
        cancel();
        const existing = visited(path);
        if (existing !== undefined) { display(existing); return; }
        if (!first && suspense !== undefined) { prepare(path); return; }
        const entry = createVisit(path);
        if (!entry.ok) return entry;
        remember(entry.value);
        display(entry.value, !first && suspense === undefined);
    }, true);
    if (!watched.ok) throw new Error(watched.reason);
    owner.onDispose(() => { cancel(); deactivate(); });

    const view = jsxMap(() => visits.value, entry => entry.key, entry => createElement("div", {
        key: entry.key,
        className: props.className,
        shown: computed(() => painted.value === entry),
    }, entry.content));
    // A cold window has one initial visit. Its native subtree can stage with the hidden window.
    return { ...view as OwnedRecord<Element<"keyedList">>, props: { mount: view.props.mount, stageFirstRow: true, stageRow } };
}
