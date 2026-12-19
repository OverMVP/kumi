import { createRuntime } from "../../src/runtime";
import { forEachRecordEntry, protect, rawField, savedVariablesStorage } from "@kumi/wow";
import { ref } from "@kumi/core";
import { defineStore } from "@kumi/state";
import { saveCharacter } from "../../examples/archive";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, script: string): (this: void) => void;
declare function setLoggedIn(this: void, state: boolean): void;
declare function savedTable(this: void): Record<string, unknown> | undefined;
declare function setSavedTable(this: void, value: unknown): void;

loadstring(`
    local loggedIn = false
    function IsLoggedIn() return loggedIn end
    function setLoggedIn(state) loggedIn = state end
    function savedTable() return TestDB end
    function setSavedTable(value) TestDB = value end
`)();

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

interface Session { title: string; runs: { boss: string; seconds: number }[]; tags: string[]; best: number; shared: boolean }
const defaults: Session = { title: "", runs: [], tags: [], best: 0, shared: false };
const storage = savedVariablesStorage({ global: "TestDB", key: "session", defaults });

const early = storage.read();
check(!early.ok && early.reason.includes("not loaded yet"), "Reading before login explains when SavedVariables are ready");
setLoggedIn(true);
check(saveCharacter("demo", { slots: { 1: true, 30: true } }).ok, "The archive example writes a character");
loadstring("assert(MyAddonDB.bags.records.demo.slots[30] == true)")();
check(saveCharacter("other", { slots: { 4: true } }).ok && saveCharacter("demo", undefined).ok,
    "The archive example removes a single character");
loadstring("local r = MyAddonDB.bags.records; assert(r.demo == nil and r.other.slots[4] == true)")();
const empty = storage.read();
check(empty.ok && empty.value === undefined, "A missing global reads as no saved data");

const runs = [{ boss: "Onyxia", seconds: 61 }, { boss: "Ragnaros", seconds: 120 }];
const written = storage.write({ title: "Molten Core", runs, tags: ["raid", "weekly"], best: 0, shared: false });
check(written.ok, "A record with lists and nested records saves");
const table = savedTable() as { session: Session };
check(table.session.runs[1].boss === "Ragnaros" && table.session.best === 0 && table.session.shared === false,
    "The saved table keeps nested values, zero and false");
runs[0].seconds = 5;
check(table.session.runs[0].seconds === 61, "Saving copies lists, so later edits do not leak into SavedVariables");

setSavedTable({ session: { title: 42, runs: [{ boss: "Lucifron", seconds: 30 }], tags: "raid", best: 7 } });
const restored = storage.read();
check(restored.ok && restored.value !== undefined, "A saved record reads back");
const value = restored.ok ? restored.value : undefined;
check(value?.title === undefined && value?.tags === undefined, "Fields with another type are skipped so defaults apply");
check(value?.runs?.[0]?.boss === "Lucifron" && value?.best === 7 && value?.shared === undefined,
    "Valid fields restore and missing fields stay absent");

const invalid = storage.write({ ...defaults, best: 0 / 0 });
check(!invalid.ok && invalid.reason.includes("best"), "A non-finite number is rejected before it reaches the file");

const first = storage.claim?.("sessions");
check(first?.ok === true, "The first store claims the record");
const twin = savedVariablesStorage({ global: "TestDB", key: "session", defaults }).claim?.("copy");
check(twin?.ok === false && twin.reason.includes("already used by store sessions"), "A second store cannot claim the same record");
if (first?.ok === true) first.value();
const again = savedVariablesStorage({ global: "TestDB", key: "session", defaults }).claim?.("copy");
check(again?.ok === true, "Releasing the claim lets another store use the record");


const rules = savedVariablesStorage({ global: "TestDB", key: "rules", defaults: { pins: {} as Record<string, boolean> } });
check(rules.write({ pins: { "99": true } }).ok, "An empty default map accepts a populated saved map");
const pinned = rules.read();
check(pinned.ok && pinned.value?.pins?.["99"] === true, "Populated records restore against an empty default");
check(rules.write({ pins: {} }).ok, "Removing the last value still produces a readable empty Lua table");

type Archive = { slots: Record<number, boolean>; name: string };
const archives = savedVariablesStorage({
    global: "TestDB", key: "bags", defaults: { selected: "", rank: 0, records: {} as Record<string, Archive> },
});
const data: Archive = { name: "main", slots: { 1: true, 30: true } };
check(archives.write({ selected: "a", rank: 2, records: { a: data } }).ok, "Save sparse slots");
const db = savedTable() as { bags: { selected: string; records: Record<string, Archive> } };
const original = db.bags.records.a;
const restoredArchive = archives.read();
check(restoredArchive.ok && restoredArchive.value?.records?.a.slots[30] === true, "Sparse keys survive a round trip");
check(archives.writeEntry("records", "b", data).ok && archives.writeFields({ selected: "b" }).ok,
    "Update a single partition and a sibling field");
data.slots[30] = false;
check(db.bags.records.a === original && db.bags.records.b.slots[30] && db.bags.selected === "b",
    "Unchanged partitions keep identity, changed ones are copied");
check(!archives.writeFields({ selected: "a", rank: 0 / 0 }).ok && db.bags.selected === "b", "Validate a whole patch before publication");
const detached = archives.readEntry("records", "b");
check(detached.ok && detached.value?.slots[30] === true && detached.value !== db.bags.records.b, "Read one detached partition");
if (detached.ok && detached.value !== undefined) detached.value.slots[30] = false;
check(db.bags.records.b.slots[30] === true, "Partition edits must not mutate the saved table");
const absent = archives.readEntry("records", "missing");
check(absent.ok && absent.value === undefined, "Missing partition is an empty read");
check(archives.writeEntry("records", "b", undefined).ok && db.bags.records.b === undefined, "Remove one partition");
loadstring('TestDB.bags.records.a.slots = { [1]=true, [30]=false, mode="vendor" }')();
const legacy = archives.read();
const slots = legacy.ok ? legacy.value?.records?.a.slots : undefined;
check(slots?.[1] === true && slots[30] === false && rawField(slots, "mode") === "vendor", "Read mixed legacy keys without renumbering");
let visits = 0;
forEachRecordEntry(original.slots, () => { visits++; });
check(visits === 3, "Record traversal visits every native key");

const runtime = createRuntime(() => () => {}, undefined, protect);
const scope = runtime.scope();
const useBags = defineStore("bags", () => ({
    selected: ref("default"), rank: ref(0), records: ref<Record<string, Archive>>({}),
}), { persist: { pick: ["selected", "rank", "records"], storage: archives } });
const bags = useBags(scope);
check(bags.selected === "b" && bags.rank === 2, "The setup store restores the saved selection");
const next = runtime.scope();
const duplicate = protect(() => useBags(next));
check(!duplicate.ok && duplicate.reason.includes("already used by store bags"), "Two owners cannot edit the same saved record");
bags.selected = "z";
check(db.bags.selected === "z" && db.bags.records.a === original, "Setup signals patch one field");
const grouped = bags.$patch({ selected: "y", rank: 6 });
check(grouped.ok && db.bags.selected === "y" && db.bags.records.a === original, "A batch copies only the touched fields");
const rejected = bags.$patch({ selected: "lost", rank: 0 / 0 });
check(!rejected.ok && db.bags.selected === "y" && bags.selected === "y" && bags.rank === 6,
    "Rejected patches leave saved and live values intact");
scope.dispose();
const reopened = useBags(next);
check(reopened.selected === "y" && reopened.rank === 6, "A new owner can reopen the latest committed record after disposal");
next.dispose();

setSavedTable(5);
const broken = storage.read();
check(!broken.ok && broken.reason.includes("Invalid SavedVariables table"), "A non-table global is reported");
print("saved variables: " + checks + " checks passed");
