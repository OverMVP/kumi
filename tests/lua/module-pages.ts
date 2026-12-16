import { createModuleContainer } from "../../src/module";
import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, currentScope, defineModule, ok, ref } from "@kumi/core";
import { createRouter, onActivated, RouterView, Suspense } from "@kumi/router";
import { withRouterHost } from "../../router/router-view";
import { createEvents, protect } from "@kumi/wow";
import { installModuleUi, modulePages, mountModuleUi } from "../../src/module-ui";
import { installAppUi, useWindow } from "../../wow/app-ui";

function check(condition: boolean, message: string) {
    if (!condition) throw new Error(message);
}

const runtime = createRuntime(() => () => {}, undefined, protect);
const root = runtime.scope();
const host = createModuleContainer(protect, { forkScope: root.fork });
const service = defineModule({ id: "shared", providers: [], exports: {} });
const copy = defineModule({ id: "shared", providers: [], exports: {} });
const one = defineModule({ id: "one", imports: [service, service], providers: [], exports: {} });
const two = defineModule({ id: "two", imports: [service], providers: [], exports: {} });
const diamond = defineModule({ id: "diamond", imports: [one, two], providers: [], exports: {} });
check(host.resolve(diamond).ok, "The same reference can occur twice or through two parents");
const collision = host.resolve(defineModule({ id: "app", imports: [service, copy], providers: [], exports: {} }));
check(!collision.ok && collision.reason.includes("app -> shared"), "Conflicting sibling modules report the import path");

function Home() { return createElement("div", {}); }
let starts = 0, stops = 0, closed = 0, builds = 0;
function Plugin() {
    builds++;
    currentScope()!.onDispose(() => { closed++; });
    onActivated(active => {
        starts++;
        active.onDispose(() => { stops++; });
    });
    return Home();
}
const page = { path: "/plugin", title: "Plugin", component: Plugin };
const pages = modulePages();
const before = root.fork();
check(mountModuleUi("plugin", { pages: [page] }, before).ok, "Register first module");
const duplicate = mountModuleUi("other", { pages: [page] }, root.fork());
check(!duplicate.ok && duplicate.reason.includes("plugin") && duplicate.reason.includes("other"), "Report both page owners");
installAppUi(runtime, root, createEvents(() => () => {}), {});
const routes = createRouter({ pages: {
    "./plugin/page.tsx": { default: Home, title: "Plugin", order: 0 },
    "./start/page.tsx": { default: Home, title: "Start", order: -1 },
    "./other/page.tsx": { default: Home, title: "Other", order: 0 },
}, layouts: {}, paths: ["/plugin", "/start", "/other"] });
if (!routes.ok) throw new Error(routes.reason);
const window = { routes, width: 400, height: 300, layout: Home };
check(!mountModuleUi("window", { window }, root.fork()).ok, "File routes cannot shadow active module pages");
before.dispose();
check(!mountModuleUi("mixed", { window, pages: [page] }, root.fork()).ok && pages.value.length === 0,
    "The same module cannot register a file and module page at the same path");
const windowOwner = root.fork();
check(mountModuleUi("window", { window }, windowOwner).ok, "The discarded module released its path");
check(!mountModuleUi("plugin", { pages: [page] }, root.fork()).ok && pages.value.length === 0,
    "Modules cannot shadow file routes");
const tabs = useWindow(root);
const extras = root.fork();
check(mountModuleUi("extra", { pages: [{ ...page, path: "/extra", title: "Extra" }] }, extras).ok, "Insert new tab");
check(tabs.pages.map(row => row.title).join("/") === "Start/Plugin/Other/Extra", "File pages win ties in generated order");
extras.dispose();
check(tabs.pages.map(row => row.title).join("/") === "Start/Plugin/Other", "Removing a tab preserves file order");
windowOwner.dispose();
check(!mountModuleUi("duplicate", { pages: [page, page] }, root.fork()).ok && pages.value.length === 0,
    "No partial registration when the same path occurs twice in one module");

installModuleUi(() => ok(undefined));
const hud = defineModule({
    id: "hud", feature: true, providers: [], exports: {}, pages: [page], views: [Home],
    replaces: [{ disable: () => {}, restore: () => {} }],
});
function enable(active: boolean) {
    const result = host.setFeatureEnabled(hud, active);
    if (!result.ok) throw new Error(result.reason);
}
enable(true);
const path = ref("/plugin");
const visible = ref(true);
const router = withReactiveScope(root, () => withRouterHost({
    navigation: { path, navigate: next => { path.value = next; } },
    modulePages: pages, visible, render: target => target === "/home" ? Home() : undefined,
    fallback: () => "/home",
}, () => RouterView({}), protect));
check(router.ok && router.value.ok && starts === 1, "The feature page activates");
function flush() {
    for (let i = 0; i < 4; i++) runtime.frameJobs.step(true);
    check(runtime.errors.value === undefined, "No unhandled errors on unload");
}
enable(false);
flush();
check(path.value === "/home" && stops === 1 && closed === 1, "Unloading the active page releases both scopes and navigates home");
enable(true);
path.value = "/plugin";
flush();
enable(false);
enable(true);
flush();
check(builds === 3 && starts === 3 && stops === 2 && closed === 2, "Same-tick reactivation gets a new registration");
visible.value = false;
flush();
enable(false);
flush();
check(stops === 3 && closed === 3, "Hidden visits are discarded without running cleanup twice");
visible.value = true;
flush();
let fresh = 0;
const replacement = root.fork();
check(mountModuleUi("fresh", { pages: [{ ...page, component: () => { fresh++; return Home(); } }] }, replacement).ok,
    "Another owner can reuse the path");
path.value = "/plugin";
flush();
check(fresh === 1 && starts === 3, "Reusing the path never shows the old page");
replacement.dispose();
flush();

const pendingPath = ref("/home");
const staged = withReactiveScope(root, () => withRouterHost({
    navigation: { path: pendingPath, navigate: next => { pendingPath.value = next; } },
    modulePages: pages, render: target => target === "/home" ? Home() : undefined,
    fallback: () => "/home",
}, () => Suspense({ fallback: Home(), children: () => RouterView({}) }), protect));
check(staged.ok && staged.value.ok, "Create a staged router");
enable(true);
pendingPath.value = "/plugin";
flush();
check(builds === 4 && starts === 3, "The new page waits for native row readiness");
enable(false);
flush();
check(closed === 4 && pendingPath.value === "/home" && starts === 3, "Cancelled Suspense visits never activate");
root.dispose();
installModuleUi(undefined);
