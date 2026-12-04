import { savedVariablesStorage } from "@kumi/wow";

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

setSavedTable(5);
const broken = storage.read();
check(!broken.ok && broken.reason.includes("Invalid SavedVariables table"), "A non-table global is reported");
print("saved variables: " + checks + " checks passed");
