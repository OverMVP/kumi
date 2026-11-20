import { createElement } from "../../src/elements";
import { jsx, jsxs } from "../../src/jsx-runtime";

declare module "../../src/elements" {
    interface CustomElements {
        "settings-group": { label: string; expanded?: boolean };
        input: { legacyField: string };
        select: { legacyField: string };
    }
}

function check(condition: unknown, message: string) {
    if (!condition) throw new Error(message);
}

const child = jsx("span", { children: "Controls" });
const classic = createElement("settings-group", { label: "Display", key: 2, children: "Fallback" }, child);
const automatic = jsxs("settings-group", { label: "Sound", expanded: true, key: 3, children: [child, "Volume"] }, "sound");

check(classic.kind === "settings-group" && classic.key === 2 && classic.props.label === "Display",
    "The classic factory preserves the custom kind, key and props");
check(classic.children.length === 1 && classic.children[0] === child, "Classic positional children take precedence");
check(automatic.kind === "settings-group" && automatic.key === "sound" && automatic.props.expanded === true,
    "The automatic factory preserves the custom kind and props and applies the runtime key");
check(automatic.children.length === 2 && automatic.children[0] === child && automatic.children[1].kind === "text",
    "The automatic factory normalizes and preserves the custom node's children");

const input = createElement("input", { label: "Name", value: "Rook" });
const checkbox = jsx("input", { type: "checkbox", label: "Enabled", checked: true });
const select = jsx("select", { label: "Size", value: "m", children: jsx("option", { value: "m", children: "Medium" }) });
check(input.kind === "editbox" && input.children.length === 0, "A same-name declaration leaves classic input normalization intact");
check(checkbox.kind === "checkbox", "Automatic input still dispatches by type");
check(select.kind === "listbox" && select.props.items?.[0].label === "Medium" && select.children.length === 0,
    "A same-name declaration leaves automatic select normalization intact");
