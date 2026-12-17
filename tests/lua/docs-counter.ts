import { useCounterForm } from "../../examples/counter.form";
import { useCounterStore } from "../../examples/counter.store";
import { createModuleContainer } from "../../src/module";
import { createRuntime } from "../../src/runtime";
import { storeToRefs } from "@kumi/state";
import { protect, savedVariablesStorage, type SavedValue } from "@kumi/wow";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function loadstring(this: void, script: string): (this: void) => void;

let checks = 0;
function check(condition: boolean, message: string) {
    checks++;
    if (!condition) error(message);
}

function open() {
    const root = createRuntime(() => () => {}, undefined, protect).scope();
    const modules = createModuleContainer(protect, { forkScope: root.fork });
    modules.stores.storage = (key, defaults) => savedVariablesStorage({
        global: "MyAddonDB", key, defaults: defaults as Record<string, SavedValue>,
    });
    return { root, counter: useCounterStore(), form: useCounterForm() };
}

loadstring(`
    function IsLoggedIn() return true end
    MyAddonDB = { attemptCounter = { count = 3, alias = "Pulls" } }
`)();
const { root, counter, form } = open();
const label = storeToRefs(counter).label;
check(label.value === "Pulls: 3", "An older record gets the new showTotal default");
check(counter.increment().ok && label.value === "Pulls: 4", "A mounted label follows the counter action");
const name = form.register("alias");
name.onChange(" ");
check(form.field("alias").error.value === "Enter a counter name." && counter.alias === "Pulls", "Invalid name stays local");
form.register("showTotal").onChange(false);
check(label.value === "Pulls" && name.value.value === " " && form.issues.value.length === 1,
    "The toggle saves without replacing the draft or its validation error");
loadstring('local saved = MyAddonDB.attemptCounter; assert(saved.count == 4 and saved.alias == "Pulls" and saved.showTotal == false)')();
check(form.revert().ok && name.value.value === "Pulls" && !counter.showTotal, "Revert keeps committed settings");

// Simulate another writer replacing the shared SavedVariables root with an invalid value.
loadstring("previousDB = MyAddonDB; MyAddonDB = false")();
const rejected = form.setValues({ alias: "Boss", showTotal: true });
check(!rejected.ok && form.issues.value[0]?.code === "store-write" && name.value.value === "Boss",
    "A failed patch retains the attempted name in the form");
check(!counter.showTotal && counter.alias === "Pulls" && !counter.increment().ok && counter.count === 4,
    "Both the multi-field patch and the increment roll back");
loadstring("MyAddonDB = previousDB; previousDB = nil")();
check(root.dispose().ok, "Close the first addon");

const next = open();
check(next.counter.label === "Pulls" && next.counter.count === 4 && next.form.issues.value.length === 0,
    "Only saved changes survive reopening");
check(next.form.setValues({ alias: "Boss", showTotal: true }).ok && next.counter.label === "Boss: 4", "Retry succeeds");
check(next.form.reset().ok && next.counter.label === "Attempts: 4", "Reset affects settings only");
check(next.root.dispose().ok, "Release the saved record");
print("docs counter: " + checks + " checks");
