import { createSearchIndex as index, normalizeSearchText } from "../../search";
import { ownedArray } from "../../src/owned-collections";
import { useSearch } from "../../search";
import { withReactiveScope } from "../../src/reactive-scope";
import { createRuntime } from "../../src/runtime";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
function check(value: boolean, message: string) { if (!value) error(message); }

const catalog = index([
    { title: "Debuff size", path: "/party-frames/auras", aliases: "Размер дебафа" },
    { title: "Debuff size", path: "/raid-frames/auras", aliases: "Размер дебафа" },
    { title: "Health", path: "/player", aliases: "Здоровье" },
    { title: "Health color", path: "/target", aliases: "Цвет здоровья" },
], { fields: ["title", "path", "aliases"], fuzzy: true, limit: 2 });
const earlier = catalog.query("debuffSize");
check(earlier.length === 2 && earlier[0].path === "/party-frames/auras", "stable ties");
check(catalog.query("raid debuff size")[0].path === "/raid-frames/auras", "all terms across fields");
check(catalog.query("раЗмер дебафа").length === 2, "mixed case Cyrillic");
check(catalog.query("размер дебфа").length === 2, "Cyrillic typo");
check(catalog.query("healtH")[0]?.title === "Health", "case-insensitive query");
check(catalog.query("helth")[0].title === "Health", "fuzzy token");
check(catalog.query("HE")[0].title === "Health", "short query");
check(catalog.query("health", item => item.path === "/target").length === 1, "filter before ranking");
check(catalog.query("///").length === 0 && catalog.query("qzwx").length === 0, "no matches");
check(earlier[1].path === "/raid-frames/auras", "independent snapshots");
check(normalizeSearchText("/party-frames#debuffSize") === "party frames debuff size", "links");
const rows = ownedArray([{ name: "Дальность" }, { name: "Дальность видимости" }, { name: "Цель" }]);
const live = index(rows, { fields: ["name"], fuzzy: true, limit: 1 });
const output = ownedArray<{ name: string }>();
for (let i = 0; i < 30; i++) {
    live.queryInto("ДАЛЬНОСТ", output);
    check(output.length === 1 && output[0] === rows[0], "runtime index preserves identity");
    live.queryInto("далность", output);
    check(output.length === 1 && output[0] === rows[0], "runtime fuzzy");
    live.queryInto("", output);
    check(output.length === 0, "clear stale hits");
}
print("search: prepared and dynamic catalogs passed");

const runtime = createRuntime(() => () => {}, undefined, undefined, {
    driver: { nowMs: () => 0, start: () => () => {} },
});
const scope = runtime.scope();
let calls = 0;
const mounted = withReactiveScope(scope, () => useSearch((text: string) => {
    calls++;
    return catalog.query(text);
}));
if (!mounted.ok) error(mounted.reason);
const search = mounted.value;
search.change("d");
search.change("debu");
search.change("debuff");
check(calls === 0, "queued");
runtime.frameJobs.step(true);
check(calls === 1 && search.results.value.length === 2, "one query per frame");
search.move(-1);
check(search.flush()?.path === "/raid-frames/auras", "wrap and select");
search.change("health");
check(search.flush()?.title === "Health", "Enter before frame");
search.change("party");
search.clear();
runtime.frameJobs.step(true);
check(calls === 2 && !search.active.value && search.selected.value === undefined, "clear cancels pending input");
search.change("raid");
scope.dispose();
runtime.frameJobs.step(true);
check(calls === 2, "dispose cancels the last query");
const immediate = useSearch(catalog);
immediate.change("health");
check(immediate.selected.value?.title === "Health", "unmounted index");
print("search: scoped input and selection passed");
