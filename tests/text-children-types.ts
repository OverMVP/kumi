import { createElement, type FC, type UINode } from "../src/elements";
import { jsx, jsxs, Fragment } from "../src/jsx-runtime";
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
