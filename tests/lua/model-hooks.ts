import { createElement, defineModule, ok, ref, serviceToken, type Element } from "@kumi/core";
import { defineStore, inject } from "@kumi/state";
import { protect } from "@kumi/wow";
import { jsxMap } from "../../src/keyed-list";
import { createModuleContainer } from "../../src/module";
import { Extensions, modulePages } from "../../src/module-ui";
import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";

function check(condition: boolean, message: string) {
    if (!condition) throw new Error(message);
}

const runtime = createRuntime(() => () => {}, undefined, protect);
const root = runtime.scope();
const host = createModuleContainer(protect, { forkScope: root.fork });
const sound = serviceToken<{ name: string }>("sound");
const missing = serviceToken<{ id: number }>("private");
const a = { name: "A" };
const b = { name: "B" };
const useUnlisted = defineStore("unlisted", () => ({ sound: inject(sound) }));
const rows = ref<readonly number[]>([]);
let click: (() => string) | undefined;
let nested = "";
let last = "";
let rendered = 0;
function usePreview() {
    const service = inject(sound);
    return () => service.name;
}
function extension() {
    nested = usePreview()();
    return createElement("div", {});
}
function badPage() {
    inject(missing);
    return createElement("div", {});
}
function page() {
    click = usePreview();
    const unlisted = protect(() => useUnlisted());
    check(!unlisted.ok && unlisted.reason.includes("store listed"), "A lazy store cannot borrow the view's resolver");
    const wrong = protect(() => modulePages().value[1]!.component({}));
    check(!wrong.ok && wrong.reason.includes("Module B: missing provider private"), "The nested owner cannot use A's private token");
    check(inject(sound) === a, "A failed nested setup must restore the previous resolver");
    return jsxMap(() => rows.value, id => id, () => {
        last = usePreview()();
        rendered++;
        return createElement("div", {});
    });
}

const first = defineModule({
    id: "A", providers: [{ provide: sound, useValue: a }, { provide: missing, useValue: { id: 1 } }], exports: {},
    pages: [{ path: "/first", title: "First", component: page, order: 1 }],
});
const second = defineModule({
    id: "B", providers: [{ provide: sound, useValue: b }], exports: {},
    pages: [{ path: "/second", title: "Second", component: badPage, order: 2 }],
    extensions: { audio: extension },
});
check(host.resolve(first).ok && host.resolve(second).ok, "Two owners can provide the same token");
const registration = modulePages().value[0]!;
const list = withReactiveScope(root, () => registration.component({}));
if (!list.ok) throw new Error(list.reason);
const mounts = { mount: () => ok({}), order: () => {} };
check((list.value as Element<"keyedList">).props.mount(root, mounts) === undefined, "Mount initially empty results");
check(!protect(() => inject(sound)).ok, "No ambient injection after setup");
a.name = "updated";
check(click?.() === "updated", "A later click uses the same service instance");
const contributions = Extensions({ name: "audio" }) as Element<"keyedList">;
check(contributions.props.mount(root, mounts) === undefined && nested === "B", "Extension uses its declaring module");
rows.value = [1, 2];
for (let i = 0; i < 4; i++) runtime.frameJobs.step(true);
check(rendered === 2 && last === "updated", "Rows created after setup capture the list owner's resolver");
check(!protect(() => inject(sound)).ok, "Deferred rows restore the external context");
check(root.dispose().ok && modulePages().value.length === 0, "Dispose every contribution");
const stale = protect(() => registration.component({}));
check(!stale.ok && stale.reason.includes("module was disposed"), "A retained page cannot revive disposed services");
