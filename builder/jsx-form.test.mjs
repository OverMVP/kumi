import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { transformJsxForm } from "./jsx-form.mjs";

const ts = createRequire(import.meta.url)("typescript");

function transform(jsx) {
    return transformJsxForm(ts, "fixture.tsx", 'import { Form } from "@kumi/form";\n' + jsx);
}

test("keeps explicit render callbacks with a spread form controller", () => {
    assert.equal(transform('<Form {...control}>{() => <Field />}</Form>'), undefined);
    assert.equal(transform('<Form {...control}>{((function () { return <Field />; }))}</Form>'), undefined);
    assert.equal(transform('<Form {...control}>{(() => <Field />)}</Form>'), undefined);
});

test("keeps legacy callbacks with an explicit form prop", () => {
    assert.equal(transform('<Form form={control}>{render}</Form>'), undefined);
    assert.equal(transform('<Form form={control}>{form => <Field form={form} />}</Form>'), undefined);
});

test("still delays direct JSX children inside nested forms", () => {
    const result = transform('<Form {...outer}>{() => <Form {...inner}><Field /></Form>}</Form>');
    assert.equal(result, 'import { Form } from "@kumi/form";\n'
        + '<Form {...outer}>{() => <Form {...inner}>{() => <Field />}</Form>}</Form>');
    assert.equal(transform('<Form {...control}>{node}</Form>'),
        'import { Form } from "@kumi/form";\n<Form {...control}>{() => <>{node}</>}</Form>');
});

test("reports the original function position in a Form callback's returned fragment", () => {
    const child = "() => <Field />";
    for (const jsx of [
        '<Form {...control}>{() => <>{' + child + '}</>}</Form>',
        '<Form {...control}>{function () { return (<>{(' + child + ')}</>); }}</Form>',
        '<Form {...control}><Note />{' + child + '}</Form>',
    ]) {
        assert.throws(() => transform(jsx), {
            message: "fixture.tsx:2:" + (jsx.indexOf(child) + 1) + ": Pass a Form render callback as its only child",
        });
    }
});

test("leaves reactive children and callbacks of nested components alone", () => {
    assert.equal(transform(
        '<Form {...control}>{() => <><Widget onChange={() => apply()}>{() => <Field />}</Widget>{ref}</>}</Form>',
    ), undefined);
});
