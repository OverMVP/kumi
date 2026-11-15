import { createElement, Fragment } from "@kumi/core";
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

const native = api as unknown as { CreateFrame(this: void): FixtureFrame };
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

print("form-render-callbacks: ok");
