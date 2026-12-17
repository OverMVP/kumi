import { test } from "node:test";
import assert from "node:assert/strict";
import { cssDiagnostics, cssLint } from "./css-lint.mjs";

test("checks anchor points and offset grammar without resolving project tokens", () => {
    assert.deepEqual(cssDiagnostics(".hud { -kumi-anchor: center var(--x, 0px) var(--y); }"), []);
    for (const value of ["top-left 2px", "wrong", "center 0 2%"])
        assert.equal(cssDiagnostics(".hud { -kumi-anchor: " + value + "; }").length, 1);
});

test("the editor marks every unsupported name in the original document", () => {
    const css = ".card { width: 40px; cursor: help; }\r\n.card:hover { width: 2px; }\n" +
        ".card::before { content: ''; filter: none; } @keyframes pulse { from { height: 4px; } }" +
        "@container (min-width: 20px) { .card { position: absolute; } } .bar { transition: height 1s; }";
    const issues = cssDiagnostics(css);
    assert.deepEqual(issues.map(({ start, end }) => css.slice(start, end)),
        ["cursor", "width", "filter", "height", "position", "transition"]);
});

test("CSS-only parser respects modules, token references, keyframes, parts and native transitions", () => {
    const css = `@font-face { font-family: Kumi; src: url("Assets/font.ttf"); }
    @keyframes pulse { from { opacity: 1; } to { opacity: 0.6; } }
    .card { composes: panel from "./Shared.module.css"; display: grid; grid-template-columns: 1fr 2fr;
        background-color: var(--color-window); border: 1px solid var(--color-accent);
        animation: pulse 1s infinite; transition: opacity 100ms, visibility 120ms; }
    .card::part(icon):hover { opacity: 0.4; }
    .card::before { content: ""; background-color: var(--color-fill); }
    @media (min-width: 400px) { .card { width: 380px; } }`;
    const parser = cssLint.languageOptions.parser;
    assert.deepEqual(parser.parseForESLint(css).services.diagnostics, []);
    assert.throws(() => parser.parseForESLint(".a {\n height:"), error => error.lineNumber === 1);
});

test("SCSS diagnostics map nested declarations back to the editor", () => {
    const text = "$size: 5px;\r\n.card {\r\n width: $size; // keep\r\n cursor: help; &:hover { width: $size; opacity: 0.4; }\r\n}";
    const options = { filePath: "src/Panel.module.scss" };
    const parser = cssLint.languageOptions.parser;
    const issues = parser.parseForESLint(text, options).services.diagnostics;
    assert.deepEqual(issues.map(issue => issue.start), [text.indexOf("cursor"), text.lastIndexOf("width")]);
    assert.deepEqual(issues.map(issue => text.slice(issue.start, issue.end)), ["cursor", "width"]);
    assert.throws(() => parser.parseForESLint(".a {\n width: $missing; }", options), error => error.lineNumber === 2);
});
