import { createElement } from "../../src/elements";
import { modulePages, mountModuleUi, type ModulePage } from "../../src/module-ui";
import { ownedArray, type OwnedReadonlyArray } from "../../src/owned-collections";
import { createRuntime } from "../../src/runtime";
import { v } from "../../validate/index";

const failures = ownedArray<string>();
function check(pass: boolean, name: string) {
    if (!pass) failures.push(name);
}

for (const word of ["Скоп", "Я", "Р", "上海", "Stop", "🥝"]) {
    check((word + "  ").trimEnd() === word, "suffix " + word);
    check(("  " + word + "  ").trim() === word, "both " + word);
}
const nbsp = "\u00a0";
const bom = "\ufeff";
const edges = bom + " " + nbsp + "\t" + "\u202f";
check((edges + "Имя" + edges).trim() === "Имя", "trim mixed spaces");
check((edges + "Имя" + edges).trimEnd() === edges + "Имя", "trimEnd mixed spaces");
check(edges.trimEnd() === "" && "".trim() === "", "empty");
const name = v.string().trim().min(3);
for (const short of ["Ян", "Jo", "aЯ", "🐱a", "王明", nbsp + "Ян" + bom]) {
    check(!name.safeParse(short).success, "short " + short);
}
for (const valid of ["Лев", "Joe", "A京Я", "a🐱b"]) {
    check(name.safeParse(valid).success, "valid " + valid);
}

function page(title: string, order?: number): ModulePage {
    return { title, order, path: "/" + title, component: () => createElement("div", {}) };
}
function titles() {
    return (modulePages().value as OwnedReadonlyArray<ModulePage>).map(row => row.title).join("");
}
const owner = createRuntime(() => () => {}).scope();
const group = owner.fork();
check(mountModuleUi("tabs", { pages: [page("A"), page("B"), page("C"), page("D"), page("E")] }, owner).ok,
    "register tabs");
check(titles() === "ABCDE", "tab order " + titles());
check(mountModuleUi("plugin", { pages: [page("Z", 5), page("F", 0), page("X", -1), page("G")] }, group).ok,
    "register plugin");
check(titles() === "XABCDEFGZ", "merged tab order " + titles());
group.dispose();
check(titles() === "ABCDE", "remaining tabs " + titles());
owner.dispose();
if (failures.length > 0) throw new Error(failures.join(", "));
