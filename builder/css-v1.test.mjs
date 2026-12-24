import assert from "node:assert/strict";
import { test } from "node:test";
import { compileCssDeclarations, cssFontWeights, cssRadii } from "./css-v1.mjs";

const compile = (pairs, options) => compileCssDeclarations(pairs.map(([prop, value]) => ({ prop, value })), options);
const single = (property, value, options) => compile([[property, value]], options);
const tokens = values => new Map(Object.entries(values));
test("compiles all nine Kumi anchors with CSS axes and live offsets", () => {
    for (const point of ["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"]) {
        const native = point.replace("-", "").toUpperCase();
        assert.deepEqual(single("-kumi-anchor", point), { anchor: { point: native } });
        assert.deepEqual(single("-kumi-anchor", point + " -3px 4.5px"), { anchor: { point: native, x: -3, y: -4.5 } });
    }
    const dynamic = single("-kumi-anchor", "var(--pin, top-right) 0 5px");
    assert.equal(dynamic.anchor.point, "TOPRIGHT");
    assert.equal(dynamic.styleTokens[0].kind, "anchorPoint");
    const result = single("-kumi-anchor", "center var(--dx, 0px) var(--dy, -2px)");
    assert.deepEqual(result.anchor, { point: "CENTER", x: 0, y: 2 });
    assert.deepEqual(result.styleTokens.map(t => [t.path, t.kind, t.fallback]), [
        [["anchor", "x"], "signedLength", 0], [["anchor", "y"], "anchorY", 2],
    ]);
    for (const arg of ["center 4px", "side", "top 5% 0", "left 0 0 0", "var(--point, invalid)"])
        assert.throws(() => single("-kumi-anchor", arg), /anchor|Anchor/);
    for (const property of ["left", "inset", "margin"]) {
        const pair = [["-kumi-anchor", "top"], [property, "0"]];
        assert.throws(() => compile(pair), /Cannot combine/);
        assert.throws(() => compile(pair.reverse()), /Cannot combine/);
    }
});

const edges = ["top", "right", "bottom", "left"];

test("compiles ordered margin shorthands and individual sides into dense native insets", () => {
    for (const [source, margin] of [
        ["0", [0, 0, 0, 0]],
        ["-1px", [-1, -1, -1, -1]],
        ["2px -3px", [2, -3, 2, -3]],
        ["-2px 3px 4px", [-2, 3, 4, 3]],
        ["-2px 3px 4px 5px", [-2, 3, 4, 5]],
    ]) assert.deepEqual(single("margin", source), { margin });
    assert.deepEqual(compile([
        ["margin-top", "8px"], ["margin", "-1px 2px"], ["margin-left", "-3px"],
        ["margin-right", "6px"], ["margin-right", "4px"],
    ]), { margin: [-1, 4, -1, -3] });
    for (const [index, side] of edges.entries()) {
        const margin = [0, 0, 0, 0];
        margin[index] = -1.5;
        assert.deepEqual(single("margin-" + side, "-1.5px"), { margin });
        assert.throws(() => single("margin-" + side, "1px 2px"), /Invalid value for margin-/);
        assert.throws(() => single("margin-" + side, "2%"), /Invalid value for margin-/);
    }
    for (const value of ["", "auto auto auto auto auto", "1 2px", "2rem", "1px, 2px", "1px 2px 3px 4px 5px"]) {
        assert.throws(() => single("margin", value), /Invalid value for margin/, value);
    }
});

test("validates minimum and maximum width and height, including reversed ranges", () => {
    for (const [property, field] of [
        ["min-width", "minWidth"], ["max-width", "maxWidth"], ["min-height", "minHeight"], ["max-height", "maxHeight"],
    ]) {
        assert.deepEqual(single(property, "0"), { [field]: 0 });
        assert.deepEqual(single(property, "18.5px"), { [field]: 18.5 });
        for (const value of ["-1px", "1", "auto", "1em", "1px 2px"]) {
            assert.throws(() => single(property, value), /Invalid value for (min|max)-/, value);
        }
    }
    assert.deepEqual(compile([["max-width", "4px"], ["min-width", "4px"], ["max-height", "0"], ["min-height", "0"]]), {
        maxWidth: 4, minWidth: 4, maxHeight: 0, minHeight: 0,
    });
    assert.throws(() => compile([["max-width", "2px"], ["min-width", "4px"]]), /min-width \(4px\) exceeds max-width \(2px\)/);
    assert.throws(() => compileCssDeclarations([
        { prop: "min-height", value: "4px" },
        { prop: "max-height", value: "2px", error: message => new SyntaxError("panel.css:7 " + message) },
    ]), /^SyntaxError: panel\.css:7 min-height .* exceeds max-height/);
});

test("accepts intrinsic widths alongside limits and CSS variable fallbacks", () => {
    for (const width of ["fit-content", "min-content", "max-content"]) {
        assert.deepEqual(compile([["width", width], ["min-width", "64px"], ["max-width", "200px"]]), {
            width, minWidth: 64, maxWidth: 200,
        });
    }
    assert.equal(single("width", "var(--control-width, fit-content)").width, "fit-content");
    assert.deepEqual(single("width", "104px"), { width: 104 });
});

test("compiles absolute position, inset shorthand and the individual bounds in declaration order", () => {
    assert.deepEqual(compile([
        ["position", "absolute"], ["left", "9px"], ["inset", "1px -2px 3px"], ["top", "0"], ["left", "4px"],
    ]), { position: "absolute", top: 0, right: -2, bottom: 3, left: 4 });
    assert.deepEqual(single("inset", "0 1px 2px 3px"), { top: 0, right: 1, bottom: 2, left: 3 });
    for (const side of edges) {
        assert.deepEqual(single(side, "-0.25px"), { [side]: -0.25 });
        assert.throws(() => single(side, "auto"), /Invalid value for/);
        assert.throws(() => single(side, "1"), /Invalid value for/);
    }
    for (const position of ["static", "relative", "absolute"]) assert.deepEqual(single("position", position), { position });
    assert.throws(() => single("position", "fixed"), /Invalid value for position/);
    assert.throws(() => single("inset", "0 auto"), /Invalid value for inset/);
    assert.throws(() => single("inset", "0 0 0 0 0"), /Invalid value for inset/);
});

test("compiles width and color for each border without losing declaration order", () => {
    const flat = { width: 1, color: "#ffffff" };
    assert.deepEqual(compile([
        ["border-top", "6px #000000"], ["border", "solid #ffffff 1px"], ["border-bottom", "0 #aBC012"],
        ["border-left", "#123456 3px solid"],
    ]), { border: { top: flat, right: flat, bottom: { width: 0, color: "#aBC012" }, left: { width: 3, color: "#123456" } } });
    for (const side of edges) {
        assert.deepEqual(single("border-" + side, "1.5px #223344"), { border: { [side]: { width: 1.5, color: "#223344" } } });
        assert.throws(() => single("border-" + side, "1px dotted #223344"), /Invalid value for border-/);
        assert.throws(() => single("border-" + side, "#223344"), /Invalid value for border-/);
    }
    for (const value of [
        "1px", "red 1px", "-1px #ffffff", "1px #123", "1px #123456 dashed", "1px solid #123456 solid",
        "1px #aaaaaa #bbbbbb", "1px, #123456", "1px 2px #123456",
    ]) assert.throws(() => single("border", value), /Invalid value for border/, value);
});

test("compiles border-width, border-color and their per-side forms", () => {
    const line = { width: 1, color: "#405168" };
    assert.deepEqual(compile([["border", "1px solid #405168"], ["border-width", "0 0 2px"]]), {
        border: { top: { width: 0, color: "#405168" }, right: { width: 0, color: "#405168" },
            bottom: { width: 2, color: "#405168" }, left: { width: 0, color: "#405168" } },
    });
    assert.deepEqual(compile([["border-width", "1px"], ["border-color", "#405168"]]).border, { top: line, right: line, bottom: line, left: line });
    assert.deepEqual(compile([["border", "1px solid #405168"], ["border-top-width", "3px"], ["border-left-color", "#efbf68"]]).border, {
        top: { width: 3, color: "#405168" }, right: line, bottom: line, left: { width: 1, color: "#efbf68" },
    });
    assert.deepEqual(compile([["border-width", "1px 2px"], ["border-color", "#111111 #222222 #333333 #444444"]]).border, {
        top: { width: 1, color: "#111111" }, right: { width: 2, color: "#222222" },
        bottom: { width: 1, color: "#333333" }, left: { width: 2, color: "#444444" },
    });
    const none = { top: { width: 0 }, right: { width: 0 }, bottom: { width: 0 }, left: { width: 0 } };
    for (const [property, value] of [["border", "none"], ["border", "0"], ["border-width", "0"], ["border-style", "none"]]) {
        assert.deepEqual(single(property, value).border, none, property + ": " + value);
    }
    assert.deepEqual(compile([["border", "1px solid #405168"], ["border", "none"]]).border, none);
    assert.equal(single("border-style", "solid").border, undefined);
    assert.throws(() => single("border-width", "2px"), /border-top-width needs a color/);
    assert.throws(() => single("border-color", "#405168"), /border-top-color needs a width/);
    assert.throws(() => single("border-width", "1px 2px 3px 4px 5px"), /Invalid value for border-width/);
    assert.throws(() => single("border-style", "dashed"), /Invalid value for border-style/);
});

test("prepares uniform literal border paint from the final ordered declarations", () => {
    const border = ["border", "1px solid rgba(64, 128, 255, 0.5)"];
    const dynamic = ["border-left", "var(--edge)"];
    const options = { tokens: new Map([["--edge", "1px #4080ff80"]]) };
    const plan = { width: 1, literal: "#4080ff80", rgba: [64 / 255, 128 / 255, 1, 128 / 255] };

    assert.deepEqual(compile([border, ["border-radius", "6px"]]).borderPaint, plan);
    assert.deepEqual(compile([dynamic, border], options).borderPaint, plan);
    assert.equal(compile([border, dynamic], options).borderPaint, undefined);
    assert.equal(compile([border, ["border-top", "2px #4080ff80"]]).borderPaint, undefined);
    assert.equal(compile([border, ["border-top", "1px #ffffff"]]).borderPaint, undefined);
    assert.equal(single("border", "0 #ffffff").borderPaint, undefined);
});

test("validates exact registered radii and permits an explicit host registry", () => {
    assert.equal(cssRadii.length, 71);
    const token = single("border-radius", "var(--round, 1px)").styleTokens[0];
    for (let radius = 0; radius <= 70; radius++) assert.equal(token.values[radius], radius);
    for (const radius of cssRadii) assert.deepEqual(single("border-radius", radius + "px"), { borderRadius: radius });
    assert.deepEqual(single("border-radius", "0"), { borderRadius: 0 });
    for (const value of ["71px", "50%", "2.5px", "-2px", "2px 4px 2px 4px 2px", "4px / 2px", "inherit"]) {
        assert.throws(() => single("border-radius", value), /allowed radii: 0px, 1px,.*69px, 70px/, value);
    }
    assert.deepEqual(single("border-radius", "18px", { radii: new Set([0, 18]) }), { borderRadius: 18 });
    assert.throws(() => single("border-radius", "2px", { radii: [0, 18] }), /allowed radii: 0px, 18px/);
});

test("accepts a single quoted local URL or atlas using the same grammar in base classes and states", () => {
    for (const state of [false, true]) {
        for (const [source, backgroundImage] of [
            ['url("Interface/AddOns/Kumi/Textures/Tab Active.tga")', { path: "Interface/AddOns/Kumi/Textures/Tab Active.tga" }],
            ["url( './textures/tab.blp' )", { path: "./textures/tab.blp" }],
            ["atlas(UI-Panel_Active)", { atlas: "UI-Panel_Active" }],
            ['atlas("UI-Panel_Active")', { atlas: "UI-Panel_Active" }],
        ]) assert.deepEqual(single("background-image", source, { state }), { backgroundImage });
        for (const value of [
            'url("https://example.com/tab.tga")', 'url("//example.com/tab.tga")', 'url("data:image/png;base64,ABC")',
            'url("file:///tab.tga")', 'url("C:/tab.tga")', 'url("/tab.tga")', 'url("../tab.tga")',
            'url("textures/../tab.tga")', 'url("textures/%2e%2e/tab.tga")', 'url("textures\\..\\tab.tga")',
            'url("textures//tab.tga")', 'url("tab.tga?query")', 'url("tab.tga#fragment")', 'url("tab.tga"), atlas()',
            'url("tab.tga") center', 'url("")', "url(tab.tga)", "atlas()", 'atlas("x/y")', 'atlas("x y")',
            "linear-gradient(45px, #123456, #ffffff)", "none",
        ]) assert.throws(() => single("background-image", value, { state }), /Invalid value for background-image/, value);
    }
});

test("compiles cardinal background gradients with live color stop variables", () => {
    assert.throws(() => single("background-image", 'url("tab.tga"), atlas(other)', { state: true }),
        /Invalid value for background-image/);
    const tokens = new Map([["--ink", "#a10020"]]);
    for (const state of [false, true]) {
        assert.deepEqual(single("background-image", "linear-gradient(to right, var(--ink), rgba(0, 0, 0, 0))", { state, tokens }), {
            backgroundImage: { gradient: { axis: "HORIZONTAL", min: "var(--ink, #a10020)", max: "#00000000" } },
        });
    }
    assert.deepEqual(single("background-image", "linear-gradient(black, white)"), {
        backgroundImage: { gradient: { axis: "VERTICAL", min: "#ffffff", max: "#000000" } },
    });
    for (const source of ["linear-gradient(black)", "linear-gradient(black 101%, white)",
        "linear-gradient(black -25%, white)", "linear-gradient(var(--missing), white)"]) {
        assert.throws(() => single("background-image", source), /Invalid value for|Unknown token/);
    }
});

test("compiles static alpha masks with CSS percentage stop placement", () => {
    assert.deepEqual(single("mask-image", 'url("Assets/Art/Moon.tga")'), { maskImage: { path: "Assets/Art/Moon.tga" } });
    const mask = single("mask-image", "linear-gradient(to bottom, transparent, black 22%, white, black 86%, transparent)");
    assert.equal(mask.maskImage.raster.angle, 180);
    assert.deepEqual(mask.maskImage.raster.stops.map(stop => [stop.position, stop.alpha]),
        [[0, 0], [0.22, 255], [0.54, 255], [0.86, 255], [1, 0]]);
    for (const source of ['url("../outside.tga")', "linear-gradient(black 120%, white)", "linear-gradient(black)", "atlas(Moon)"]) {
        assert.throws(() => single("mask-image", source), /Invalid value for mask-image/);
    }
    assert.throws(() => single("mask-image", 'url("Moon.tga")', { state: true }), /Unsupported property mask-image/);
});

test("validates typography properties and registered font weights", () => {
    assert.deepEqual(compile([
        ["font-size", "13.5px"], ["font-weight", "600"], ["text-align", "center"],
        ["text-shadow", "1px -2px #123456"], ["text-transform", "uppercase"],
        ["text-overflow", "ellipsis"], ["white-space", "nowrap"],
    ]), {
        fontSize: 13.5, fontWeight: 600, textAlign: "center", textShadow: { x: 1, y: -2, color: "#123456" },
        textTransform: "uppercase", textOverflow: "ellipsis", whiteSpace: "nowrap",
    });
    for (const weight of cssFontWeights) assert.deepEqual(single("font-weight", String(weight)), { fontWeight: weight });
    assert.deepEqual(single("font-weight", "normal"), { fontWeight: 400 });
    assert.deepEqual(single("font-weight", "bold"), { fontWeight: 700 });
    assert.deepEqual(single("font-weight", "500", { fontWeights: [400, 500] }), { fontWeight: 500 });
    assert.deepEqual(single("text-shadow", "#abcDEF 0 0"), { textShadow: { x: 0, y: 0, color: "#abcDEF" } });
    for (const textAlign of ["left", "center", "right"]) assert.deepEqual(single("text-align", textAlign), { textAlign });
    for (const textTransform of ["none", "uppercase", "lowercase", "capitalize"]) {
        assert.deepEqual(single("text-transform", textTransform), { textTransform });
    }
    for (const [prop, values] of Object.entries({
        "font-size": ["0", "0px", "-1px", "14", "1rem", "auto"],
        "font-weight": ["500", "boldest", "600px", "inherit", "0"],
        "text-align": ["justify", "start", "center right"],
        "text-shadow": ["1px #ffffff", "1px 2px 3px #ffffff", "1px 2px red", "1 0 #ffffff", "0 0 #ffffff, 0 0 #111111", "none"],
        "text-transform": ["full-width", "uppercase lowercase"],
        "text-overflow": ["clip", "default", "..."],
        "white-space": ["normal", "pre", "nowrap pre"],
    })) for (const value of values) assert.throws(() => single(prop, value), /Invalid value for/, prop + " " + value);
});

test("compiles block, inline and flex/grid display, none, wrapping and percent sizes; keeps overflow fixed at mount", () => {
    for (const display of ["block", "inline", "inline-block", "flex", "grid", "none"]) assert.deepEqual(single("display", display), { display });
    for (const overflow of ["hidden", "scroll"]) assert.deepEqual(single("overflow", overflow), { overflow });
    for (const wrap of ["nowrap", "wrap"]) assert.deepEqual(single("flex-wrap", wrap), { flexWrap: wrap });
    assert.deepEqual(single("width", "50%"), { width: "50%" });
    assert.deepEqual(single("height", "12.5%"), { height: "12.5%" });
    assert.deepEqual(compile([["min-width", "50%"], ["max-width", "120%"], ["min-height", "0%"], ["max-height", "75%"],
        ["flex-basis", "25%"]]), { minWidth: "50%", maxWidth: "120%", minHeight: "0%", maxHeight: "75%", flexBasis: "25%" });
    assert.throws(() => compile([["min-width", "120%"], ["max-width", "80%"]]), /min-width \(120%\) exceeds max-width \(80%\)/);
    assert.throws(() => single("min-width", "auto"), /Invalid value for min-width/);
    assert.throws(() => single("width", "-5%"), /Invalid value for width/);
    assert.throws(() => single("display", "table"), /Invalid value for display/);
    assert.throws(() => single("overflow", "auto"), /Invalid value for overflow/);
    assert.throws(() => single("overflow", "hidden scroll"), /Invalid value for overflow/);
    assert.throws(() => single("overflow", "hidden", { state: true }), /Unsupported property overflow in a style state/);
    assert.throws(() => single("overflow", "hidden", { reactive: true }), /Overflow is fixed at mount/);
    assert.deepEqual(single("overflow", "var(--over)", { tokens: tokens({ "--over": "scroll" }) }), { overflow: "scroll" });
    for (const [prop, value] of [
        ["position", "absolute"], ["margin", "0"], ["border", "1px #ffffff"], ["width", "5px"], ["font-size", "12px"],
    ]) assert.throws(() => single(prop, value, { state: true }), /Unsupported property .* in a style state/);
});

test("compiles border-color as paint without changing border geometry", () => {
    const options = { state: true, tokens: tokens({ "--ink": "#224466", "--width": "2px" }) };
    assert.deepEqual(single("border-color", "#Aa2299", options), { borderColor: "#Aa2299" });
    assert.deepEqual(single("border-color", "var(--ink)", options), {
        borderColor: "#224466",
        styleTokens: [{ path: ["borderColor"], token: "--ink", source: "#224466", kind: "color", fallback: "#224466" }],
    });
    assert.throws(() => single("border-color", "var(--width)", options), /Invalid value for border-color/);
    assert.throws(() => single("border-color", "#112233 #445566", options), /Invalid value for border-color/);
    assert.throws(() => single("border-left", "1px #112233", options), /Unsupported property border-left in a style state/);
});

test("emits typed native token recipes for inputs inside shorthands", () => {
    const options = { tokens: tokens({ "--space": "5px", "--ink": "#224466", "--weight": "600", "--align": "left" }) };
    assert.deepEqual(compile([
        ["margin", "var(--space) 0 calc(var(--space) - 2px) 6px"],
        ["margin-top", "1px"],
        ["border-top", "calc(var(--space) - 4px) solid var(--ink)"],
        ["text-shadow", "0 var(--space) var(--ink)"],
        ["font-weight", "var(--weight)"],
        ["text-align", "var(--align)"],
        ["color", "var(--ink)"],
    ], options), {
        margin: [1, 0, 3, 6],
        border: { top: { width: 1, color: "#224466" } },
        textShadow: { x: 0, y: 5, color: "#224466" },
        fontWeight: 600,
        textAlign: "left",
        color: "var(--ink, #224466)",
        styleTokens: [
            { path: ["margin", 2], token: "--space", source: "5px", kind: "signedLength", fallback: 3, add: -2 },
            { path: ["border", "top", "width"], token: "--space", source: "5px", kind: "length", fallback: 1, add: -4 },
            { path: ["border", "top", "color"], token: "--ink", source: "#224466", kind: "color", fallback: "#224466" },
            { path: ["textShadow", "y"], token: "--space", source: "5px", kind: "signedLength", fallback: 5 },
            { path: ["textShadow", "color"], token: "--ink", source: "#224466", kind: "color", fallback: "#224466" },
            { path: ["fontWeight"], token: "--weight", source: "600", kind: "fontWeight", fallback: 600, values: [400, 600, 700] },
            { path: ["textAlign"], token: "--align", source: "left", kind: "enum", fallback: "left", values: ["left", "center", "right"] },
        ],
    });
});

test("projects whole shorthand tokens and drops overwritten fields", () => {
    const options = { tokens: tokens({
        "--outside": "-1px 2px 3px", "--padding": "1px 2px", "--stroke": "0 solid #aabbcc", "--shadow": "#ffffff 0 -2px",
    }) };
    const { styleTokens, ...style } = compile([
        ["margin", "var(--outside)"], ["margin-right", "7px"], ["inset", "var(--outside)"], ["right", "9px"],
        ["padding", "var(--padding)"], ["border-left", "var(--stroke)"], ["text-shadow", "var(--shadow)"],
    ], options);
    assert.deepEqual(style, {
        margin: [-1, 7, 3, 2], top: -1, right: 9, bottom: 3, left: 2, padding: [1, 2, 1, 2],
        border: { left: { width: 0, color: "#aabbcc" } }, textShadow: { x: 0, y: -2, color: "#ffffff" },
    });
    assert.deepEqual(styleTokens, [
        { path: ["margin", 0], token: "--outside", source: "-1px 2px 3px", kind: "margin", fallback: -1, part: 0 },
        { path: ["margin", 2], token: "--outside", source: "-1px 2px 3px", kind: "margin", fallback: 3, part: 2 },
        { path: ["margin", 3], token: "--outside", source: "-1px 2px 3px", kind: "margin", fallback: 2, part: 3 },
        { path: ["top"], token: "--outside", source: "-1px 2px 3px", kind: "inset", fallback: -1, part: 0 },
        { path: ["bottom"], token: "--outside", source: "-1px 2px 3px", kind: "inset", fallback: 3, part: 2 },
        { path: ["left"], token: "--outside", source: "-1px 2px 3px", kind: "inset", fallback: 2, part: 3 },
        ...[1, 2, 1, 2].map((fallback, part) => ({ path: ["padding", part], token: "--padding", source: "1px 2px", kind: "padding", fallback, part })),
        { path: ["border", "left", "width"], token: "--stroke", source: "0 solid #aabbcc", kind: "border", fallback: 0, part: "width" },
        { path: ["border", "left", "color"], token: "--stroke", source: "0 solid #aabbcc", kind: "border", fallback: "#aabbcc", part: "color" },
        { path: ["textShadow", "x"], token: "--shadow", source: "#ffffff 0 -2px", kind: "textShadow", fallback: 0, part: "x" },
        { path: ["textShadow", "y"], token: "--shadow", source: "#ffffff 0 -2px", kind: "textShadow", fallback: -2, part: "y" },
        { path: ["textShadow", "color"], token: "--shadow", source: "#ffffff 0 -2px", kind: "textShadow", fallback: "#ffffff", part: "color" },
    ]);
    assert.deepEqual(compile([["border-left", "var(--stroke)"], ["border", "1px #ffffff"]], options).styleTokens, undefined);
    assert.deepEqual(single("padding", "var(--uniform)", { tokens: tokens({ "--uniform": "6px" }) }), {
        padding: 6,
        styleTokens: [{ path: ["padding"], token: "--uniform", source: "6px", kind: "padding", fallback: 6 }],
    });
});

test("checks typed token defaults and restricted calc operands and results", () => {
    const options = { tokens: tokens({
        "--space": "5px", "--near": "-4px", "--ink": "#123456", "--number": "0.5", "--round": "10px",
        "--art": "atlas(kumi-check)", "--invalid": "2em",
    }) };
    assert.deepEqual(compile([
        ["min-width", "calc(var(--near) + 5px)"], ["height", "calc( var(--space) + 2.5px )"],
        ["border-radius", "calc(var(--round) + 1px)"], ["opacity", "calc(var(--number) - .25)"],
        ["background-image", "var(--art)"],
    ], options), {
        minWidth: 1, height: 7.5, borderRadius: 11, opacity: 0.25, backgroundImage: { atlas: "kumi-check" },
        styleTokens: [
            { path: ["minWidth"], token: "--near", source: "-4px", kind: "size", fallback: 1, add: 5 },
            { path: ["height"], token: "--space", source: "5px", kind: "size", fallback: 7.5, add: 2.5 },
            { path: ["borderRadius"], token: "--round", source: "10px", kind: "radius", fallback: 11, add: 1, values: cssRadii },
            { path: ["opacity"], token: "--number", source: "0.5", kind: "opacity", fallback: 0.25, add: -0.25 },
            { path: ["backgroundImage"], token: "--art", source: "atlas(kumi-check)", kind: "backgroundImage", fallback: { atlas: "kumi-check" } },
        ],
    });
    assert.deepEqual(compile([
        ["background-color", "var(--ink)"], ["opacity", "var(--number)"], ["background-image", "var(--art)"],
    ], { ...options, state: true }), {
        backgroundColor: "var(--ink, #123456)", opacity: 0.5, backgroundImage: { atlas: "kumi-check" },
        styleTokens: [
            { path: ["opacity"], token: "--number", source: "0.5", kind: "opacity", fallback: 0.5 },
            { path: ["backgroundImage"], token: "--art", source: "atlas(kumi-check)", kind: "backgroundImage", fallback: { atlas: "kumi-check" } },
        ],
    });
    for (const [prop, value] of [
        ["min-width", "calc(var(--near) + 2px)"], ["min-width", "var(--near)"], ["width", "var(--ink)"],
        ["margin", "var(--ink) 4px"], ["border", "var(--ink) #112233"], ["text-shadow", "0 var(--ink) #112233"],
        ["opacity", "var(--space)"], ["width", "var(--invalid)"], ["background-image", "var(--ink)"],
        ["width", "calc(var(--space) + 2)"], ["width", "calc(var(--number) + 2px)"],
        ["width", "calc(var(--space) * 2px)"], ["width", "calc(var(--space)+2px)"],
        ["width", "calc(5px / 0)"], ["width", "clamp(1px, 30%)"],
        ["width", "var(--missing, #123456)"], ["width", "var(--space)px"], ["color", "calc(var(--ink) + 2)"],
        ["border-radius", "calc(var(--round) + 61px)"], ["opacity", "calc(var(--number) + .75)"],
    ]) assert.throws(() => single(prop, value, options), /Invalid value for/, prop + " " + value);
    for (const [prop, value] of [
        ["width", "var(--missing)"], ["margin", "0 var(--missing)"], ["inset", "calc(var(--missing) + 2px)"],
        ["border", "0 solid var(--missing)"], ["text-shadow", "var(--missing) 0 0"],
    ]) assert.throws(() => single(prop, value, options), /Unknown token --missing/, prop + " " + value);
    assert.throws(() => compile([["min-width", "var(--space)"], ["max-width", "2px"]], options), /min-width .* exceeds max-width/);
});

test("supports legacy property adapters, duplicate checks, and the array/scalar padding format", () => {
    const options = {
        legacyProperties: {
            "grid-template-columns": ["gridTemplateColumns", value => value === "1fr 2fr" ? value : undefined],
            "grid-column": ["gridColumn", value => /^span \d+$/.test(value) ? value : undefined],
            "other-host-property": ["host", value => value === "valid" ? "HOST" : undefined],
        },
        tokens: tokens({ "--columns": "1fr 2fr", "--span": "span 2" }),
    };
    assert.deepEqual(compile([
        ["grid-template-columns", "var(--columns)"], ["grid-column", "var(--span)"], ["other-host-property", "valid"],
    ], options), {
        gridTemplateColumns: "1fr 2fr", gridColumn: "span 2", host: "HOST",
        styleTokens: [
            { path: ["gridTemplateColumns"], token: "--columns", source: "1fr 2fr", kind: "gridTracks", fallback: "1fr 2fr" },
            { path: ["gridColumn"], token: "--span", source: "span 2", kind: "gridColumn", fallback: "span 2" },
        ],
    });
    assert.deepEqual(single("padding", "4px"), { padding: 4 });
    assert.deepEqual(single("padding", "4px 5px"), { padding: [4, 5] });
    assert.throws(() => single("padding", "-4px"), /Invalid value for padding/);
    assert.throws(() => single("grid-column", "span anything", options), /Invalid value for grid-column/);
    assert.throws(() => single("unknown", "valid", options), /Unsupported property unknown/);
    assert.throws(() => single("__proto__", "valid", options), /Unsupported property __proto__/);
    assert.throws(() => compile([["color", "#123456"], ["color", "#ffffff"]]), /Duplicate property color/);
    assert.throws(() => compileCssDeclarations([{
        prop: "position", value: "sticky", error: message => new SyntaxError("panel.css:2 " + message),
    }]), /^SyntaxError: panel\.css:2 Invalid value for position: sticky/);
});

test("compiles auto margins to centering flags beside the numeric margins", () => {
    assert.deepEqual(single("margin", "auto"), { autoMargin: [true, true, true, true] });
    assert.deepEqual(single("margin", "4px auto"), { margin: [4, 0, 4, 0], autoMargin: [false, true, false, true] });
    assert.deepEqual(compile([["inset", "0"], ["margin", "auto 0"]]),
        { top: 0, right: 0, bottom: 0, left: 0, margin: [0, 0, 0, 0], autoMargin: [true, false, true, false] });
    assert.deepEqual(compile([["margin-left", "auto"], ["margin-right", "auto"]]), { autoMargin: [false, true, false, true] });
});
