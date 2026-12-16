import { createRuntime } from "../../src/runtime";
import { withReactiveScope } from "../../src/reactive-scope";
import { createElement, ref, type UIElement, type ReadonlyRef } from "@kumi/core";
import { Slider, Switch, Checkbox, RadioGroup, useRadioGroup } from "kumi/ui";
declare function error(this: void, msg: string): never;
const runtime = createRuntime(
    () => () => {},
    (failure) => error(failure.reason),
);
const scope = runtime.scope();
const value = ref(4);
const checked = ref(false);
const selected = ref("one");
let committed = 0;
let picks = 0;
function change(this: void, next: boolean) {
    checked.value = next;
}
const made = withReactiveScope(scope, () => {
    const options = useRadioGroup(selected, (next) => {
        selected.value = next;
        picks++;
    });
    const slider: UIElement = (
        <Slider.Root
            value={value}
            min={0}
            max={10}
            label="Width"
            onChange={(v) => {
                value.value = v;
            }}
            onCommit={() => {
                committed++;
            }}
            art={{
                thumbSize: 12,
                render: () => ({
                    track: <Slider.Track />,
                    fill: <Slider.Fill />,
                    thumb: <Slider.Thumb src={{ path: "dot" }} />,
                }),
            }}
        />
    );
    const live: UIElement = (
        <Slider.Root
            live
            value={value}
            min={0}
            max={10}
            label="Preview"
            onChange={(v) => {
                value.value = v;
            }}
        />
    );
    const toggle: UIElement = (
        <Switch.Root checked={checked} onChange={change}>
            <Switch.Thumb src={{ path: "dot" }} />
        </Switch.Root>
    );
    const check: UIElement = (
        <Checkbox.Root checked={checked} onChange={change}>
            <Checkbox.Indicator checked={checked} src={{ path: "mark" }} />
        </Checkbox.Root>
    );
    const radio: UIElement = <RadioGroup.Item item={options.item("two")} />;
    return { slider, live, toggle, check, radio };
});
if (!made.ok) error(made.reason);
const { slider, live, toggle, check, radio } = made.value;
if (
    slider.kind !== "range" ||
    live.kind !== "range" ||
    toggle.kind !== "button" ||
    check.kind !== "button" ||
    radio.kind !== "button"
)
    error("Unexpected native roots");
const read = () => (slider.props.value as ReadonlyRef<number>).value;
const art = slider.props.art?.render();
if (art?.track.kind !== "frame" || art.fill.kind !== "frame" || art.thumb.kind !== "image")
    error("Missing slider parts");
slider.props.onChange?.(7);
if (read() !== 7 || value.value !== 4) error("Draft leaked");
slider.props.onCancel?.();
slider.props.onCommit?.();
if (read() !== 4 || committed !== 0) error("Cancelled edit published");
slider.props.onChange?.(6);
live.props.onChange?.(3);
runtime.frameJobs.step(true);
if (read() !== 3) error("External update left stale draft");
slider.props.onChange?.(8);
slider.props.onCommit?.();
if (Number(value.value) !== 8 || Number(committed) !== 1) error("Commit failed");
if (toggle.children.length !== 1 || check.children.length !== 1) error("Extra wrapper or lost child");
toggle.props.onClick?.({} as never);
if (!checked.value) error("Switch");
check.props.onClick?.({} as never);
if (checked.value) error("Check");
radio.props.onClick?.({} as never);
radio.props.onClick?.({} as never);
if (selected.value !== "two" || picks !== 1) error("Radio must not deselect on second click");
scope.dispose();
