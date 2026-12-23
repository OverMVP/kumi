import { createElement, ref, type UIElement } from "@kumi/core";
import { useTabs, Tabs, useAccordion, Accordion, useDialog, Dialog } from "kumi/ui";
declare function error(this: void, msg: string): never;

const selected = ref("spells");
let writes = 0;
const tabs = useTabs(selected, (next) => {
    writes++;
    selected.value = next;
});
const spells = tabs.item("spells"),
    targets = tabs.item("targets");
const target: UIElement = <Tabs.Trigger item={targets} />;
const pane: UIElement = <Tabs.Panel item={targets} />;
if (target.kind !== "button" || pane.kind !== "frame" || pane.props.shown !== targets.checked) error("Native tabs");
target.props.onClick?.({} as never);
target.props.onClick?.({} as never);
if (writes !== 1 || !targets.checked.value || spells.checked.value) error("Repeated selection");
selected.value = "spells";
if (targets.checked.value || !spells.checked.value) error("External selection");

const expanded = ref<string | undefined>(undefined);
const sections = useAccordion<string>(expanded, (next) => {
    expanded.value = next;
});
const a = sections.item("a"),
    b = sections.item("b");
const trigger: UIElement = <Accordion.Trigger state={a} />;
const panel: UIElement = <Accordion.Content state={b} />;
if (trigger.kind !== "button" || panel.kind !== "frame" || panel.props.shown !== b.open) error("Accordion structure");
trigger.props.onClick?.({} as never);
if (!a.open.value || b.open.value) error("Open section");
b.toggle();
if (a.open.value || !b.open.value) error("Sibling stayed open");
b.toggle();
if (expanded.value !== undefined) error("Collapse");

let closed = 0;
const active = ref(true),
    visible = ref(true);
const dialog = useDialog(active, () => {
    closed++;
    active.value = false;
});
const overlay: UIElement = (
    <Dialog.Root state={dialog} shown={visible}>
        <Dialog.Close state={dialog} />
    </Dialog.Root>
);
const locked: UIElement = <Dialog.Root state={useDialog(active)} />;
if (
    overlay.kind !== "frame" ||
    locked.kind !== "frame" ||
    locked.props.onDismiss !== undefined ||
    overlay.props.shown !== visible ||
    overlay.props.dismissOn?.outside !== false ||
    overlay.props.propagateClicks !== false ||
    overlay.props.propagateMotion !== false
)
    error("Modal policy");
const close = overlay.children[0];
if (close?.kind !== "button") error("Close button");
overlay.props.onDismiss?.("escape");
close.props.onClick?.({} as never);
if (closed !== 1 || !visible.value) error("Second dismissal during exit animation");
active.value = true;
close.props.onClick?.({} as never);
if (Number(closed) !== 2) error("Reopened dialog");
