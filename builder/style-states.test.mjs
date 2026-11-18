import assert from "node:assert/strict";
import { test } from "node:test";
import { compareStyleStates, parseLocalStyleSelector, parseMediaQuery, parseStateDeclaration } from "./style-states.mjs";

test("resolves media widths to known breakpoint names at build time", () => {
    const widths = new Map([[0, "base"], [530, "compact"], [760, "narrow"]]);
    assert.deepEqual(parseMediaQuery("(min-width: 530px)", widths), { minWidth: "compact" });
    assert.deepEqual(parseMediaQuery("(max-width: 760px)", widths), { maxWidth: "narrow" });
    assert.deepEqual(parseMediaQuery("(prefers-reduced-motion: reduce)", widths), { reducedMotion: true });
    assert.throws(() => parseMediaQuery("(max-width: 640px)", widths), /Undefined media breakpoint/);
    assert.throws(() => parseMediaQuery("(orientation: landscape)", widths), /Unsupported media query/);
});

test("reads the existing base syntax and single or combined state selectors", () => {
    assert.deepEqual(parseLocalStyleSelector(".tabItem1"), { name: "tabItem1", when: [] });
    for (const state of ["hover", "active", "focus", "disabled", "checked"]) {
        assert.deepEqual(parseLocalStyleSelector(`.tab:${state}`), { name: "tab", when: [state] });
    }
    assert.deepEqual(parseLocalStyleSelector(".tab:checked:hover"), { name: "tab", when: ["checked", "hover"] });
    assert.deepEqual(parseLocalStyleSelector(".tab:active:focus:disabled"), {
        name: "tab", when: ["active", "focus", "disabled"],
    });
});

test("rejects duplicate and unsupported states and selector shapes", () => {
    assert.throws(() => parseLocalStyleSelector(".tab:hover:checked:hover"), /Duplicate style state :hover/);
    assert.throws(() => parseLocalStyleSelector(".tab:selected"), /Unsupported style state :selected/);
    for (const selector of [
        ".Tab:hover", ".tab-item:hover", "#tab:hover", "tab:hover", ".tab:hover:",
        ".tab::before", ".tab:not(:checked)", ".tab:has(.child)", ".tab:nth-child(2)",
        ".tab:hover, .other:active", ".tab .child:hover", ".tab:hover .child", ".tab:hover + .other",
        ".tab:hover > .other", ".tab:hover[part=x]", ".tab:hover.other", ".tab :hover",
    ]) {
        assert.throws(() => parseLocalStyleSelector(selector), { name: "Error" }, selector);
    }
});

test("parses state paint in the native style format and resolves typed tokens", () => {
    const tokens = new Map([["--bright", "#aBC102"], ["--dim", "0.5"], ["--tab-art", "atlas(tab-active)"]]);
    assert.deepEqual(parseStateDeclaration("color", "#aBC102"), ["color", "#aBC102"]);
    assert.deepEqual(parseStateDeclaration("background-color", "#123456"), ["backgroundColor", "#123456"]);
    assert.deepEqual(parseStateDeclaration("border-color", "#aBC102"), ["borderColor", "#aBC102"]);
    assert.deepEqual(parseStateDeclaration("color", "var(--bright)", tokens), ["color", "var(--bright, #aBC102)"]);
    assert.deepEqual(parseStateDeclaration("background-color", "var(--bright)", tokens), [
        "backgroundColor", "var(--bright, #aBC102)",
    ]);
    assert.deepEqual(parseStateDeclaration("border-color", "var(--bright)", tokens), ["borderColor", "var(--bright, #aBC102)"]);
    assert.deepEqual(parseStateDeclaration("opacity", "0"), ["opacity", 0]);
    assert.deepEqual(parseStateDeclaration("opacity", "1.000"), ["opacity", 1]);
    assert.deepEqual(parseStateDeclaration("opacity", "var(--dim)", tokens), ["opacity", 0.5]);
    assert.deepEqual(parseStateDeclaration("background-image", "var(--tab-art)", tokens), [
        "backgroundImage", { atlas: "tab-active" },
    ]);

    for (const property of ["width", "padding", "gap", "position", "display", "font-size", "z-index", "__proto__"]) {
        assert.throws(() => parseStateDeclaration(property, "0"), /Unsupported property .* in a style state/);
    }
    assert.throws(() => parseStateDeclaration("color", "var(--missing)", tokens), /Unknown token --missing/);
    assert.throws(() => parseStateDeclaration("color", "var(--dim)", tokens), /Invalid value for color/);
    assert.throws(() => parseStateDeclaration("opacity", "var(--bright)", tokens), /Invalid value for opacity/);
    assert.throws(() => parseStateDeclaration("color", "red"), /Invalid value for color/);
    for (const value of ["1.001", "-0.1", "50%", "Infinity"]) {
        assert.throws(() => parseStateDeclaration("opacity", value), /Invalid value for opacity/);
    }
});

test("allows a single local texture path or atlas", () => {
    assert.deepEqual(parseStateDeclaration("background-image", 'url("Interface/AddOns/Kumi/Textures/Tab Active.tga")'), [
        "backgroundImage", { path: "Interface/AddOns/Kumi/Textures/Tab Active.tga" },
    ]);
    assert.deepEqual(parseStateDeclaration("background-image", "url( './textures/tab.blp' )"), [
        "backgroundImage", { path: "./textures/tab.blp" },
    ]);
    assert.deepEqual(parseStateDeclaration("background-image", "atlas(UI-Panel_Active)"), [
        "backgroundImage", { atlas: "UI-Panel_Active" },
    ]);
    assert.deepEqual(parseStateDeclaration("background-image", 'atlas("UI-Panel_Active")'), [
        "backgroundImage", { atlas: "UI-Panel_Active" },
    ]);

    for (const value of [
        'url("https://example.com/tab.tga")', 'url("//example.com/tab.tga")', 'url("data:image/png;base64,ABC")',
        'url("file:///tab.tga")', 'url("C:/tab.tga")', 'url("/tab.tga")', 'url("../tab.tga")',
        'url("textures/../tab.tga")', 'url("textures/%2e%2e/tab.tga")', 'url("textures\\..\\tab.tga")',
        'url("textures//tab.tga")', 'url("tab.tga?query")', 'url("tab.tga#fragment")',
        'url("tab.tga"), url("other.tga")', 'url("tab.tga") center', 'url("")', "url(tab.tga)",
        'atlas("x/y")', 'atlas("x y")', "atlas()", "linear-gradient(#123456, #ffffff)", "none",
    ]) {
        assert.throws(() => parseStateDeclaration("background-image", value), /Invalid value for background-image/, value);
    }
});

test("orders by specificity, disabled tiebreak, then source", () => {
    const selectors = [
        ".tab:focus:checked", ".tab:checked:disabled", ".tab:disabled", ".tab:hover",
        ".tab:active", ".tab:disabled:hover", ".tab:checked:hover", ".tab:hover:checked", ".tab",
    ];
    const variants = selectors.map(selector => ({ ...parseLocalStyleSelector(selector), selector, paint: {} }));
    assert.deepEqual(variants.sort(compareStyleStates).map(({ selector }) => selector), [
        ".tab", ".tab:hover", ".tab:active", ".tab:disabled", ".tab:focus:checked",
        ".tab:checked:hover", ".tab:hover:checked", ".tab:checked:disabled", ".tab:disabled:hover",
    ]);
});
