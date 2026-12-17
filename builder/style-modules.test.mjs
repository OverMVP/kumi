import assert from "node:assert/strict";
import { test } from "node:test";
import postcss from "postcss";
import { compileLocalStyleModule, readStyleTokens } from "./style-modules.mjs";

test("composes keeps shared states and queries while local declarations win", () => {
    const shared = postcss.parse(`
        .card { display: flex; padding: 8px; }
        .card:hover { opacity: 0.8; }
        @container (max-width: 420px) { .card { padding: 4px; } }
    `, { from: "shared.module.css" });
    const compile = s => compileLocalStyleModule(postcss.parse(s), new Map(), new Map(), () => shared);
    const { editor } = compile(`
        .editor { composes: panel; padding: 12px; }
        .panel { composes: card from "./shared.module.css"; gap: 8px; }
    `);
    assert.equal(editor.padding, 12);
    assert.equal(editor.gap, 8);
    assert.equal(editor.display, "flex");
    assert.equal(editor.stateStyles[0].paint.opacity, 0.8);
    assert.equal(editor.mediaStyles[0].style.padding, 4);
    assert.throws(() => compile(".a { composes: b; } .b { composes: a; }"), /Circular/);
    assert.throws(() => compile(".a { composes: missing; }"), /Unknown/);
});

test("normalizes perceptual colors and folds sRGB mixtures with transparency", () => {
    const tokens = readStyleTokens(postcss.parse(":root { --tint: hsl(240deg 100% 50%); }"));
    const compile = s => compileLocalStyleModule(postcss.parse(s), new Map(), tokens);
    const { card, label } = compile(`
        .card { color: oklch(62.7955% 0.25768 29.234); background-color: color-mix(in srgb, var(--tint) 25%, transparent); }
        .label { color: color-mix(in srgb, hsl(0 100% 50%) 20%, #0000ff 20%); border: 1px solid currentColor; }
    `);
    assert.equal(card.color, "#ff0000");
    assert.equal(card.backgroundColor, "#0000ff40");
    assert.equal(card.styleTokens[0].mix.from, "var(--tint, #0000ff)");
    assert.equal(label.color, "#80008066");
    assert.equal(label.styleTokens.length, 4);
    assert.throws(() => compile(".bad { color: color-mix(in srgb, #000000 0%, #ffffff 0%); }"));
});

test("lowers local animation steps and individual transitions without runtime parsing", () => {
    const compile = s => compileLocalStyleModule(postcss.parse(s), new Map());
    const { mark, sheet } = compile(`
        .mark { transition: visibility 180ms ease-out, opacity .2s linear; animation: pulse 2s ease-in-out infinite; }
        @keyframes pulse {
            from { opacity: 1; rotate: 0deg; }
            50% { opacity: .6; rotate: 180deg; }
            to { opacity: 1; rotate: 360deg; }
        }
        .sheet { animation: flipbook(8 8 32) 1.8s infinite; }
    `);
    assert.equal(mark.transitions.visibility.duration, 0.18);
    assert.equal(mark.animation.steps[3].rotate, -180);
    assert.equal(mark.animation.steps[3].at, 1);
    assert.equal(sheet.animation.steps[0].flipbook.frames, 32);
    assert.throws(() => compile(".sheet { animation: flipbook(2 2 5) 1s; }"));
    assert.throws(() => compile(".sheet { animation: missing 1s; }"));
});

test("scopes native decoration, part and custom state recipes", () => {
    const compile = s => compileLocalStyleModule(postcss.parse(s), new Map());
    const { card } = compile(`
        .card::before { content: ""; left: 0; width: 2px; background-color: #112233; }
        .card::part(badge) { color: #112233; }
        .card::part(badge):state(on) { color: #334455; }
    `);
    assert.equal(card.before.width, 2);
    assert.equal(card.parts.badge.stateStyles[0].paint.color, "#334455");
    assert.throws(() => compile('.card::after { content: "Caption"; }'));
    assert.throws(() => compile(".card:state(on) { width: 10px; }"));
});

test("resolves faces in the same module and validates line metrics", () => {
    const compile = s => compileLocalStyleModule(postcss.parse(s), new Map());
    const { caption } = compile(`
        @font-face { font-family: "UI Sans"; src: url("Assets/UI.ttf"); }
        .caption { font-family: "UI Sans"; line-height: 1.25; line-clamp: 2; text-outline: outline; }
    `);
    assert.deepEqual(caption.fontFamily, { "400": "Assets/UI.ttf" });
    assert.deepEqual(caption.lineHeight, { factor: 1.25 });
    assert.equal(caption.lineClamp, 2);
    for (const bad of ["line-clamp: 0", "font-family: Missing", "text-outline: glow", "line-height: -2"]) {
        assert.throws(() => compile(".caption { " + bad + "; }"));
    }
});

test("loads standard CSS defaults in base, state and media declarations", () => {
    const tokens = readStyleTokens(postcss.parse(`
        :root { --Accent: #224466; --accent: var(--Accent); --panel-width: 280px; }
        :root { --panel-width: 300px; }
    `));
    const styles = compileLocalStyleModule(postcss.parse(`
        .panel { width: var(--panel-width); background-color: var(--accent); }
        .panel:hover { border-color: var(--optional, var(--accent)); }
        @media (max-width: 480px) { .panel { width: var(--compact, 200px); } }
    `), new Map([[480, "compact"]]), tokens);
    const { panel } = styles;
    assert.equal(panel.width, 300);
    assert.equal(panel.backgroundColor, "var(--accent, #224466)");
    assert.equal(panel.stateStyles[0].paint.borderColor, "#224466");
    assert.equal(panel.stateStyles[0].paint.styleTokens[0].fallbackExpression, "var(--accent)");
    assert.equal(panel.mediaStyles[0].style.width, 200);
    assert.throws(() => compileLocalStyleModule(postcss.parse(".panel { width: var(--undeclared); }"),
        new Map(), tokens), /Unknown token --undeclared/u);
});
