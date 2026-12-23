import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, ref, type KumiNode, type UIElement } from "@kumi/core";
import { usePopover, useSelect, useDropdownMenu, Tooltip, Popover, Select, DropdownMenu } from "kumi/ui";
declare function error(this: void, msg: string): never;
const runtime = createRuntime(
    () => () => {},
    (failure) => error(failure.reason),
);
const scope = runtime.scope();
const disabled = ref(false);
let selected = "a";
let writes = 0;
let ready = false;
const setup = withReactiveScope(scope, () => {
    const selection = useSelect<string>({
        value: () => selected,
        onChange: (v) => {
            selected = v;
            writes++;
        },
        disabled: () => disabled.value,
        prepare: () => ready,
    });
    const popup = selection.menu;
    const trigger: UIElement = <Select.Trigger state={popup} />;
    const list: UIElement = (
        <Select.Content state={popup}>
            <Select.Item selection={selection} value="b" />
        </Select.Content>
    );
    const tip = usePopover();
    const info: UIElement = <Tooltip.Trigger state={tip} />;
    const surface: UIElement = <Tooltip.Content state={tip} />;
    const { menu } = useDropdownMenu();
    const row: UIElement = (
        <DropdownMenu.Item
            state={menu}
            onSelect={() => {
                writes++;
            }}
        />
    );
    const confirm: UIElement = <Popover.Content state={menu} />;
    return { popup, trigger, list, tip, info, surface, menu, row, confirm };
});
if (!setup.ok) error(setup.reason);
const { popup, trigger, list, tip, info, surface, menu, row, confirm } = setup.value;
if (
    trigger.kind !== "button" ||
    list.kind !== "frame" ||
    info.kind !== "button" ||
    surface.kind !== "frame" ||
    row.kind !== "button" ||
    confirm.kind !== "frame"
)
    error("Roots");
if (list.props.propagateMotion !== false || confirm.props.propagateMotion !== false || surface.props.propagateMotion !== undefined)
    error("Menus block hover through their surface while passive tooltips stay transparent");
const node = {} as KumiNode<"button">;
trigger.props.nodeRef?.(node);
trigger.props.onClick?.({} as never);
if (popup.open.value) error("Preparation declined");
ready = true;
trigger.props.onClick?.({} as never);
if (!popup.open.value || list.props.inside?.[0] !== popup.trigger) error("Trigger is outside popup");
const option = list.children[0];
if (option?.kind !== "button") error("Missing item");
option.props.onClick?.({} as never);
option.props.onClick?.({} as never);
if (writes !== 1 || selected !== "b" || popup.open.value) error("Stale selection");
popup.show();
disabled.value = true;
runtime.frameJobs.step(true);
if (popup.open.value) error("Disabled menu");
disabled.value = false;
popup.show();
list.props.onDismiss?.("outside");
if (popup.open.value) error("Outside click");
menu.bind(node);
menu.show();
confirm.props.onDismiss?.("escape");
row.props.onClick?.({} as never);
if (writes !== 1) error("Closed menu");
menu.show();
row.props.onClick?.({} as never);
if (Number(writes) !== 2 || menu.open.value) error("Menu command");
info.props.nodeRef?.(node);
info.props.onPointerEnter?.();
if (!tip.open.value || surface.props.shown !== tip.open || surface.props.propagateClicks !== true)
    error("Tooltip hover");
info.props.onHide?.();
if (tip.open.value) error("Hidden trigger");
scope.dispose();
