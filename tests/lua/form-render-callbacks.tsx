import { createElement, Fragment, type FocusTarget } from "@kumi/core";
import { Form as ScopedForm, useForm, useFormContext } from "@kumi/form";
import * as Forms from "@kumi/form";
import { createRuntime } from "../../src/runtime";
import type { FrameParent } from "../../wow/frames";
import { api } from "../../wow/native";
import { protect } from "../../wow/protect";
import { mountNative } from "../../wow/view";

declare function assert(this: void, condition: boolean, label: string): asserts condition;
declare function print(this: void, label: string): void;

class FixtureFrame {
    GetObjectType() { return "Frame"; }
    SetPoint() {}
    Hide() {}
}

const native = api as unknown as { CreateFrame(this: void, kind?: string): FixtureFrame; InCombatLockdown(this: void): boolean };
native.InCombatLockdown = () => false;
native.CreateFrame = () => new FixtureFrame();
const parent = new FixtureFrame() as FrameParent;
const runtime = createRuntime(() => () => {}, undefined, protect);

const constructed: string[] = [];
const mounted: string[] = [];
const cleared: string[] = [];

function Field({ expected }: { expected: string }) {
    const active = useFormContext<{ label: string }>();
    assert(active.ok, "field requires an active Form context");
    const label = active.value.formState.getValues("label");
    assert(label === expected, "field must read its own Form");
    constructed.push(label);
    return <div ref={frame => { (frame ? mounted : cleared).push(label); }} />;
}

const outer = useForm({ defaultValues: { label: "outer" }, protect });
const inner = useForm({ defaultValues: { label: "inner" }, protect });
const fn = useForm({ defaultValues: { label: "function" }, protect });
const legacy = useForm({ defaultValues: { label: "legacy" }, protect });

const result = mountNative(parent, runtime, () => <div>
    <ScopedForm {...outer}>{(() => <>
        <Field expected="outer" />
        <Forms.Form {...inner}><Field expected="inner" /></Forms.Form>
        <ScopedForm {...fn}>{(function() { return <Field expected="function" />; })}</ScopedForm>
        <ScopedForm form={legacy}>{controller => {
            assert(controller === legacy, "form= passes the explicit controller");
            return <Field expected="legacy" />;
        }}</ScopedForm>
        <Field expected="outer" />
    </>)}</ScopedForm>
</div>);

assert(result.ok, result.ok ? "" : result.reason);
const expected = "outer,inner,function,legacy,outer";
assert(constructed.join(",") === expected, "nested forms select and restore the right context");
assert(mounted.join(",") === expected, "native mount delivers the refs for all five fields");
assert(!useFormContext().ok, "form context is released after rendering");
assert(result.value.dispose().ok && cleared.length === 5, "native disposal clears all five refs");

class FixtureEditBox extends FixtureFrame {
    text = "";
    focused = false;
    clears = 0;

    SetAutoFocus() {}
    SetScript() {}
    GetText() { return this.text; }
    SetText(value: string) { this.text = value; }
    IsVisible() { return true; }
    SetFocus() { this.focused = true; }
    ClearFocus() {
        this.focused = false;
        this.clears++;
    }
}

const edit = new FixtureEditBox();
native.CreateFrame = kind => kind === "EditBox" ? edit : new FixtureFrame();
let input: FocusTarget | undefined;
const textInput = mountNative(parent, runtime, () => <div>
    <input value="Draft" ref={target => { input = target; }} />
</div>);
assert(textInput.ok, textInput.ok ? "" : textInput.reason);
const retained = input;
assert(retained?.blur !== undefined, "native text input ref offers blur");
assert(retained.focus() && edit.focused, "native input ref focuses the visible control");
retained.blur();
assert(!edit.focused && edit.clears === 1, "blur clears focus while the scope is active");
assert(textInput.value.dispose().ok && input === undefined, "disposing clears the input ref");
const clearsAfterDispose = edit.clears;
retained.blur();
assert(edit.clears === clearsAfterDispose && !retained.focus(), "retained ref is inert after disposal");

print("form-render-callbacks: ok");
