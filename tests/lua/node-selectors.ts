import { compileNodeSelector, type SelectorNode } from "../../src/node-selectors";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;

let checks = 0;
function check(value: boolean, message: string) {
    checks++;
    if (!value) error(message);
}

function matches(selector: string, node: SelectorNode, expected: boolean) {
    const compiled = compileNodeSelector(selector);
    if (!compiled.ok) return error(selector + " should compile: " + compiled.reason.message);
    check(compiled.value(node) === expected, selector + " should " + (expected ? "match" : "miss"));
}

const root: SelectorNode = { kind: "frame", id: "settings", className: "window settings", data: { section: "General" } };
const toolbar: SelectorNode = { kind: "frame", id: "navigation", part: "toolbar", className: "primary left", parent: root };
const container: SelectorNode = { kind: "scrollview", parent: toolbar };
const action: SelectorNode = {
    kind: "button",
    id: "confirm-2",
    part: "confirm",
    className: "icon-row\tcommand\r\nprimary\ficon  active\vrelease",
    data: { route: "General", slot: "2", Role: "owner-kind", "data-raw": "legacy", "group-name": "_Internal" },
    parent: container,
};

matches("button", action, true);
matches("Button", action, false);
matches("scrollview", action, false);
matches("#confirm-2", action, true);
matches("#Confirm-2", action, false);
matches(".icon", action, true);
matches(".Icon", action, false);
matches(".release", action, true);
matches(".row", action, false);
matches(".icon", { className: "icon-row counter-icon icon20" }, false);
matches(".icon", { className: "iconic icon" }, true);
matches("[part=confirm]", action, true);
matches("[part=Confirm]", action, false);
matches("[data-route=General]", action, true);
matches("[data-route=general]", action, false);
matches("[data-slot=2]", action, true);
matches("[data-Role=owner-kind]", action, true);
matches("[data-role=owner-kind]", action, false);
matches("[data-group-name=_Internal]", action, true);
matches("[data-raw=legacy]", action, false);
matches("[data-allow=yes]", container, false);
matches(".primary", {}, false);

matches("  button\t ", action, true);
matches("frame button", action, true);
matches("#settings\t\n[part=confirm]", action, true);
matches("#settings\vbutton", action, true);
matches("[part=toolbar] .command", action, true);
matches(".settings [data-route=General]", action, true);
matches("frame frame", toolbar, true);
matches("frame frame", root, false);
matches("#confirm-2 #settings", action, false);
matches("#settings button", { kind: action.kind }, false);
matches("button .primary", action, false);
matches("#navigation .command", { ...action, parent: root }, false);
matches("#настройки", { id: "настройки" }, true);
matches(".écran", { className: "fiche écran" }, true);
matches("[data-rôle=écran]", { data: { "rôle": "écran" } }, true);

const invalid: readonly [selector: string, position: number][] = [
    ["", 0],
    [" \t", 2],
    ["# ", 1],
    [".", 1],
    ["*", 0],
    ["button:hover", 6],
    ["button#close", 6],
    [".column.icon", 7],
    ["button,frame", 6],
    ["frame>button", 5],
    ["frame > button", 6],
    ["frame + button", 6],
    ["frame ~ button", 6],
    [".one .two .three", 10],
    ["#main button.icon", 12],
    ["[title=foo]", 1],
    ["[data-]", 6],
    ["[data-x y]", 7],
    ["[part]", 5],
    ["[part=]", 6],
    ["[part=close", 11],
    ["[part=\"close\"]", 6],
    ["[data-x~=kit]", 7],
    ["[data-x=kit][part=close]", 12],
    ["[part=tool bar]", 10],
    ["#settings\\ panel", 9],
];
for (const [selector, position] of invalid) {
    const result = compileNodeSelector(selector);
    check(!result.ok && result.reason.kind === "invalid-selector" && result.reason.position === position && result.reason.message.length > 0,
        "expected a selector error at " + String(position) + " for " + selector);
}

print("node selectors: " + String(checks) + " checks passed");
