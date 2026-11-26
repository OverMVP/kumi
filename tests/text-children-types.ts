import { createElement, type Element, type FC, type UINode } from "../src/elements";
import { jsx, jsxs, Fragment, type JSX as AutomaticJSX } from "../src/jsx-runtime";
import { computed } from "../src/reactive-scope";
import { ref } from "../src/reactivity";
import type { SecretValue } from "../wow/native";

declare const secretText: SecretValue<string>;
declare const secretNumber: SecretValue<number>;

const Label: FC = ({ children }) => jsx("span", { children });
const name = ref("Rook");
const count = ref(2);
const formatted = computed(() => count.value + " items");

const children: UINode = [name, formatted, true, [count, undefined]];
createElement(Label, undefined, children);
jsx(Label, { children: name });
jsx("text", { children: formatted });
jsxs("h2", { children: ["Count: ", count] });
jsx("div", { children: count });
jsx("button", { children: name });
jsx("button", { unstyled: true, children: jsx(Fragment, { children }) });
jsx("select", { label: "Select", value: "2", children: jsx("option", { value: "2", children: 2 }) });

// @ts-expect-error A boolean is a valid empty JSX child, but a boolean ref cannot be rendered as text.
jsx("span", { children: ref(true) });
// @ts-expect-error Computed children must resolve to a display string or number.
jsx(Label, { children: computed(() => ({ name: "Rook" })) });
// @ts-expect-error A ref carrying a secret number must stay on the native path.
jsx("span", { children: ref(secretNumber) });
// @ts-expect-error A computed with secret text must stay on the native path.
jsx("text", { children: computed(() => secretText) });
// @ts-expect-error Option children must be static.
jsx("option", { value: "2", children: count });
// @ts-expect-error The native value binding for text still accepts strings.
jsx("span", { value: count });

declare module "../src/elements" {
    interface CustomElements {
        "settings-group": { label: string; expanded?: boolean };
        input: { legacyField: string };
        select: { legacyField: string };
    }
}

const classicProps: JSX.IntrinsicElements["settings-group"] = { label: "Display", key: 1, children: name };
const automaticProps: AutomaticJSX.IntrinsicElements["settings-group"] = { label: "Display", children: ["Ready", count] };
const classicGroup: Element<"settings-group"> = createElement("settings-group", classicProps, "Display settings");
const automaticGroup: Element<"settings-group"> = jsxs("settings-group", automaticProps, "display");
createElement("input", { value: "Name", label: "Name" });
jsx("select", { label: "Size", value: "medium" });

// @ts-expect-error The custom intrinsic requires its declared label.
createElement("settings-group", undefined);
// @ts-expect-error Invalid custom props stay rejected in the automatic factory.
jsx("settings-group", { label: "Display", expanded: "yes" });
// @ts-expect-error Classic JSX uses the declared custom props.
const invalidClassic: JSX.IntrinsicElements["settings-group"] = { label: 1 };
// @ts-expect-error Automatic JSX validates custom children through UINode.
const invalidAutomatic: AutomaticJSX.IntrinsicElements["settings-group"] = { label: "Display", children: ref(true) };
// @ts-expect-error Custom JSX keys use the standard string or number type.
jsxs("settings-group", { label: "Display" }, true);
// @ts-expect-error An undeclared tag is not an intrinsic.
createElement("unknown-group", {});
// @ts-expect-error An undeclared tag is not an intrinsic in the automatic factory either.
jsx("unknown-group", {});
// @ts-expect-error Native input keeps its own props after a same-name custom declaration.
createElement("input", { legacyField: "name" });
// @ts-expect-error Native select keeps its own props after a same-name custom declaration.
jsx("select", { legacyField: "size" });
