import assert from "node:assert/strict";
import { test } from "node:test";
import postcss from "postcss";
import { compileLocalStyleModule, readStyleTokens } from "./style-modules.mjs";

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
