import { bindingComputed } from "../../src/reactivity";
import { bindValue } from "../../src/bindings";
import { createElement, type Element, type PropsWithChildren, type UINode } from "../../src/elements";
import { Fragment, jsx, jsxs } from "../../src/jsx-runtime";
import { jsxMap } from "../../src/keyed-list";
import { ref, type ReadonlyRef } from "../../src/reactivity";
import { fail, ok, type Failure } from "../../src/result";
import { createRuntime, scopeWith, type RuntimeScope } from "../../src/runtime";
import type { Job } from "../../src/scheduler";

function check(condition: unknown, message: string) {
    if (!condition) throw new Error(message);
}

const queued = new Set<Job>();
const failures: Failure[] = [];
const runtime = createRuntime((_, job) => {
    queued.add(job);
    return () => queued.delete(job);
}, failure => failures.push(failure));
const scope = runtime.scope();

function flush() {
    while (queued.size > 0) {
        const job = [...queued][0];
        queued.delete(job);
        job();
    }
}

function Label({ children }: PropsWithChildren) {
    return jsx("span", { children });
}

function omitted() {
    return undefined;
}

const name = ref("Rook");
const count = ref(3);
const online = ref(true);
const unreadable = fail("Label unavailable");
let ownReads = 0;
class OwnRef implements ReadonlyRef<string> {
    get value() {
        ownReads++;
        return name.value;
    }
}
const own: ReadonlyRef<string> = new OwnRef();

let inheritedReads = 0;
class CountRef implements ReadonlyRef<number> {
    get value() {
        inheritedReads++;
        return count.value;
    }
}
class InheritedCountRef extends CountRef {}
const inherited = new InheritedCountRef();

let computedReads = 0;
const status = bindingComputed(scope, () => {
    computedReads++;
    return online.value ? ok(" online") : unreadable;
});
const doubled = scope.computed(() => count.value * 2);

const sparse: UINode[] = [];
sparse[2] = inherited;
sparse[5] = status;
const details = jsx(Fragment, { children: sparse }, "details");
const description = createElement(Fragment, undefined, omitted(), own, " ×", [], details);
const body = createElement(Label, undefined, jsx(Fragment, { children: description }, "body"));
const heading = jsxs("h2", { children: [jsx(Fragment, { children: body }, "heading"), " total"] });
const frameWithFragment = jsx("div", { children: details });
const override = jsx("span", { children: own, value: "fixed" });
const direct = createElement("div", undefined, omitted(), doubled);
const style = jsx("button", { children: ["Open ", name] });
const plain = jsx("button", { unstyled: true, children: [inherited, jsx(Label, { children: " icon" })] });
const blank = createElement("text", undefined, false, [], omitted());
const sized = { length: 0, value: "sized" };
const sizedRef = jsx("span", { children: sized });
const dynamic = jsx("text", { children: jsx("span", { value: status }) });
const renderChild = (label: string) => jsx("span", { children: label });
function RenderLabel({ children }: { children?: UINode | typeof renderChild }) {
    return typeof children === "function" ? children("rendered") : jsx("span", { children });
}
const positional = createElement(RenderLabel, undefined, renderChild);
const supplied = createElement(RenderLabel, { children: renderChild });
const sparseOverride = createElement(RenderLabel, { children: renderChild }, omitted(), omitted(), "explicit", omitted());
const mixedPositional = createElement(RenderLabel, undefined, renderChild, omitted(), "explicit", omitted());
const select = jsx("select", {
    label: "Count",
    value: "3",
    children: [
        jsx("option", { value: "3", children: 3 }),
        jsx("option", { value: "all", children: "All" }),
    ],
});

check(ownReads === 0 && inheritedReads === 0 && computedReads === 0, "JSX construction never reads child refs");
check(typeof override.props.value === "string" && override.props.value === "fixed", "Explicit value takes priority");
check(heading.props.heading === 2 && heading.children.length === 0, "Heading keeps its level and one text binding");
check(frameWithFragment.children[0] === details, "A frame retains the identity of a keyed fragment");
check(direct.children.length === 1 && direct.children[0].kind === "text", "A direct ref child becomes a native text node");
check(style.children.length === 0 && plain.children.length === 2 && plain.props.value === "", "Each button style keeps its child layout");
check(blank.props.value === "", "Empty arrays and conditional markers produce empty text");
check(dynamic.props.value === status, "A single normalized text child keeps its original binding");
check(positional.props.value === "rendered" && supplied.props.value === "rendered",
    "Positional and supplied render props still reach the component");
check(sparseOverride.props.value === "explicit" && mixedPositional.props.value === "explicit",
    "Sparse positional text takes precedence over render props");
check(select.props.items?.[0].label === "3" && select.props.items[1].label === "All", "Option labels are static strings");

let subscriptions = 0;
const labelScope = scope.fork();
const headingScope: RuntimeScope = scopeWith(labelScope, {
    watchEffect: effect => {
        subscriptions++;
        return labelScope.watchEffect(effect);
    },
    bindEffect: (effect: Parameters<RuntimeScope["bindEffect"]>[0]) => {
        subscriptions++;
        return labelScope.bindEffect(effect);
    },
});
const headingWrites: string[] = [];
check(!bindValue(headingScope, heading.props.value, value => headingWrites.push(value)), "Mount the heading value binding");
check(subscriptions === 1 && ownReads === 1 && inheritedReads === 1 && computedReads === 1 && headingWrites[0] === "Rook ×3 online total",
    "All text fragments share one mounted subscription and are read once");

const sibling = direct.children[0] as Element<"text">;
const siblingWrites: string[] = [];
const buttonWrites: string[] = [];
check(!bindValue(scope, override.props.value, value => { check(value === "fixed", "The explicit value is applied"); }), "Mount the override");
check(ownReads === 1, "Mounting the override skips the child getter");
check(!bindValue(scope, sizedRef.props.value, value => { check(value === "sized", "The ref value is applied"); }),
    "A structural ref can have other properties");
check(!bindValue(scope, sibling.props.value, value => siblingWrites.push(value)), "Mount the direct numeric computed");
check(!bindValue(scope, style.props.value, value => buttonWrites.push(value)), "Mount the styled button label");
check(siblingWrites[0] === "6" && buttonWrites[0] === "Open Rook", "Mount applies numeric computed text and button text");
name.value = "Bishop";
flush();
check(headingWrites[1] === "Bishop ×3 online total" && buttonWrites[1] === "Open Bishop" && siblingWrites.length === 1,
    "Only labels reading a changed fragment write to their mounted views");
count.value = 4;
flush();
check(headingWrites[2] === "Bishop ×4 online total" && siblingWrites[1] === "8" && buttonWrites.length === 2, "Numeric bindings update as strings");

online.value = false;
flush();
check(failures[0] === unreadable && headingWrites.length === 3, "A failed fragment reports the original Failure and preserves the last text");
online.value = true;
count.value = 5;
flush();
check(headingWrites[3] === "Bishop ×5 online total" && subscriptions === 1, "A failed mounted label can recover through the same subscription");

const replacement = ref(7);
const rows = ref([{ key: "first", label: "Count ", counter: inherited }, { key: "second", label: "Other ", counter: replacement }]);
let renders = 0;
const list = jsxMap(() => rows.value, row => row.key, row => {
    renders++;
    return createElement("span", undefined, row.label, row.counter);
});
let mounts = 0;
let order: readonly { text: string }[] = [];
const beforeMount = inheritedReads;
const listFailure = list.props.mount(scope, {
    mount(node, rowScope) {
        mounts++;
        if (node.kind !== "text") return fail("Expected a text row");
        const view = { text: "" };
        const failure = bindValue(rowScope, node.props.value, value => { view.text = value; });
        return failure ?? ok(view);
    },
    order(views) { order = views; },
});
const firstView = order[0];
const secondView = order[1];
check(!listFailure && inheritedReads === beforeMount + 1 && mounts === 2 && renders === 2 && firstView.text === "Count 5",
    "Mounting a keyed row reads each live child once");
count.value = 6;
flush();
check(order[0] === firstView && order[1] === secondView && firstView.text === "Count 6" && renders === 2,
    "Changing a child ref repaints its row in place");
rows.value = [{ key: "first", label: "Total ", counter: replacement }, rows.value[1]];
flush();
check(order[0] === firstView && order[1] === secondView && firstView.text === "Total 7" && mounts === 2 && renders === 3,
    "Replacing the item under the same key updates its mounted text binding");

const plainLabel = plain.children[0];
const plainWrites: string[] = [];
check(plainLabel.kind === "text" && !bindValue(scope, plainLabel.props.value, value => plainWrites.push(value)),
    "The unstyled button mounts the ref as a child text node");

const writes = headingWrites.length;
headingScope.dispose();
count.value = 7;
flush();
check(headingWrites.length === writes && siblingWrites[siblingWrites.length - 1] === "14" && plainWrites[1] === "7",
    "Disposing one label leaves other mounted text bindings live");

scope.dispose();
name.value = "Knight";
count.value = 9;
replacement.value = 0;
flush();
check(headingWrites.length === writes && firstView.text === "Total 7" && failures.length === 1, "Disposed text bindings stop updating");
