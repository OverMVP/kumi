import { clsx, createElement, type NativeStyle, type StyleClass } from "../../src";
import { resolveCssTokens } from "../../src/css-tokens";
import { ok } from "../../src/result";
import { prepareStyleStates } from "../../src/style-states";
import type { StyleEnvironment } from "../../src/style-variables";

declare function error(this: void, reason: string): never;
declare function print(this: void, message: string): void;
let checks = 0;

function check(assertion: boolean, message: string) {
    if (!assertion) error(message);
    checks++;
}

const style: NativeStyle = {
    width: 14,
    minWidth: 5,
    maxWidth: 40,
    padding: [1, 1, 1, 1],
    border: { top: { width: 1, color: "#101010" } },
    borderRadius: 2,
    fontWeight: 400,
    textShadow: { x: 1, y: 1, color: "#101010" },
    backgroundImage: { path: "Interface/Core" },
    display: "flex",
    gridTemplateRows: "6px",
    gridColumn: "span 1",
    styleTokens: [
        { path: ["width"], token: "--width", kind: "size", fallback: 14, add: 4 },
        { path: ["minWidth"], token: "--min", kind: "length", fallback: 5 },
        { path: ["padding", 0], token: "--padding", kind: "padding", part: 0, fallback: 1 },
        { path: ["padding", 1], token: "--padding", kind: "padding", part: 1, fallback: 1 },
        { path: ["padding", 2], token: "--padding", kind: "padding", part: 2, fallback: 1 },
        { path: ["padding", 3], token: "--padding", kind: "padding", part: 3, fallback: 1 },
        { path: ["border", "top", "width"], token: "--edge", kind: "border", part: "width", fallback: 1 },
        { path: ["border", "top", "color"], token: "--edge", kind: "border", part: "color", fallback: "#101010" },
        { path: ["borderRadius"], token: "--radius", kind: "radius", values: [2, 4, 6], fallback: 2 },
        { path: ["fontWeight"], token: "--weight", kind: "fontWeight", values: [400, 500, 700], fallback: 400 },
        { path: ["textShadow", "x"], token: "--shadow", kind: "textShadow", part: "x", fallback: 1 },
        { path: ["textShadow", "y"], token: "--shadow", kind: "textShadow", part: "y", fallback: 1 },
        { path: ["textShadow", "color"], token: "--shadow", kind: "textShadow", part: "color", fallback: "#101010" },
        { path: ["backgroundImage"], token: "--art", kind: "backgroundImage", fallback: { path: "Interface/Core" } },
        { path: ["display"], token: "--display", kind: "enum", values: ["none", "flex", "grid"], fallback: "flex" },
        { path: ["gridTemplateRows"], token: "--row", kind: "gridTracks", fallback: "6px" },
        { path: ["gridColumn"], token: "--span", kind: "gridColumn", fallback: "span 1" },
    ],
};

const overrides: Record<string, string | undefined> = {
    "--width": "12px", "--padding": "5px 6px 7px", "--edge": "3px solid #123456", "--radius": "4px",
    "--weight": "500", "--shadow": "-1px 2px #abcdef", "--art": "atlas(PanelEdge)", "--display": "none",
    "--row": "minmax(2px, 1fr)", "--span": "span 2",
};
const reads: Record<string, number> = {};
const environment: StyleEnvironment = token => {
    reads[token] = (reads[token] ?? 0) + 1;
    return ok(overrides[token]);
};

const computed = resolveCssTokens(style, environment);
const summary: NativeStyle = {
    backgroundColor: "#0000ff40",
    styleTokens: [{ token: "--accent", path: ["backgroundColor"], kind: "color", fallback: "#0000ff40",
        mix: { from: "var(--accent, #0000ff)", to: "#00000000", left: 0.25, right: 0.75, key: "summary" } }],
};
overrides["--accent"] = "#00ff00";
const green = resolveCssTokens(summary, environment);
check(green.ok && green.value.backgroundColor === "#00ff0040", "Mix keeps hue against transparent");
overrides["--accent"] = "#ff000080";
const red = resolveCssTokens(summary, environment);
check(red.ok && red.value.backgroundColor === "#ff000020" && summary.backgroundColor === "#0000ff40",
    "Theme replacement invalidates the shared mix without changing defaults");
if (!computed.ok) error("Typed runtime overrides: " + computed.reason);
checks++;
const changed = computed.value;
check(changed.width === 16 && changed.borderRadius === 4 && changed.fontWeight === 500, "Length calc, registered radius, and host weight");
check(Array.isArray(changed.padding) && changed.padding.join(",") === "5,6,7,6", "A typed padding token resolves dense Lua side projections");
const uniform = resolveCssTokens<NativeStyle>({
    padding: 1,
    styleTokens: [{ path: ["padding"], token: "--padding", kind: "padding", fallback: 1 }],
}, token => ok(overrides[token]));
check(uniform.ok && Array.isArray(uniform.value.padding) && uniform.value.padding.join(",") === "5,6,7",
    "A scalar fallback keeps its numeric shape at compile time and accepts a live padding shorthand");
check(changed.border?.top?.width === 3 && changed.border.top.color === "#123456", "A border token updates adjacent nested leaves");
check(changed.textShadow?.x === -1 && changed.textShadow.y === 2 && changed.textShadow.color === "#abcdef", "Text shadow signed offsets and color");
check(changed.backgroundImage !== undefined && "atlas" in changed.backgroundImage && changed.backgroundImage.atlas === "PanelEdge",
    "Atlas selection resolves from a checked token");
check(changed.display === "none" && changed.gridTemplateRows === "minmax(2px, 1fr)" && changed.gridColumn === "span 2",
    "Enums and shared grid grammars reach the renderer");
check(changed.gridTemplateRowsPlan?.source === "minmax(2px, 1fr)" && style.gridTemplateRowsPlan === undefined,
    "Token validation keeps the grid plan on the resolved style without mutating its shared fallback");
check(reads["--padding"] === 1 && reads["--edge"] === 1 && reads["--shadow"] === 1, "Each live variable is read only once per style");
check(style.width === 14 && style.border?.top?.width === 1 && Array.isArray(style.padding) && style.padding.join(",") === "1,1,1,1",
    "The compiled style remains unchanged");

overrides["--width"] = "1.px";
check(!resolveCssTokens(style, environment).ok, "The runtime rejects an invalid CSS number");
overrides["--width"] = undefined;
overrides["--min"] = "50px";
check(!resolveCssTokens(style, environment).ok, "Live tokens cannot invert min and max bounds");
overrides["--min"] = undefined;
overrides["--art"] = "url(\"../private\")";
check(!resolveCssTokens(style, environment).ok, "A CSS asset override stays local");
overrides["--art"] = undefined;
const fallback = resolveCssTokens(style, environment);
check(fallback.ok && fallback.value.width === 14 && fallback.value.backgroundImage === style.backgroundImage,
    "Missing overrides retain compiled fallback leaves");

const card: StyleClass = { ...style, className: "card", stateStyles: [{ when: ["hover"], paint: { opacity: 0.8 } }] };
const active: StyleClass = { className: "active", width: 22, minHeight: 10, stateStyles: [{ when: ["checked"], paint: { opacity: 0.9 } }] };
const node = createElement("div", { className: [card, "anchor", active], style: { height: 11 } });
check(node.props.className === "card anchor active" && node.props.style?.width === 22 && node.props.style.minHeight === 10
    && node.props.style.height === 11 && node.props.style.stateStyles?.length === 2, "CSS classes compose with inline values and metadata");
check(node.props.style?.styleTokens?.every(recipe => recipe.token !== "--width") === true,
    "A later style discards overridden token recipes only");

const state = prepareStyleStates({ opacity: 0.4 }, [
    { when: ["hover"], paint: { opacity: 0.4, styleTokens: [{ path: ["opacity"], token: "--hover", kind: "opacity", fallback: 0.4, source: "0.4" }] } },
]);
const hovered = state.set("hover", true);
check(hovered !== undefined && hovered.styleTokens?.[0].token === "--hover", "A token override is part of the cached paint snapshot");
const observed = hovered === undefined ? undefined : resolveCssTokens(hovered, () => ok("0"));
check(observed?.ok === true && observed.value.opacity === 0, "A live state opacity of zero survives Lua lowering");
check(state.set("hover", false)?.styleTokens === undefined && state.current().opacity === 0.4, "Leaving restores base paint and recipes");

const compiled: NativeStyle = {
    width: 16, height: 12, padding: 4,
    styleTokens: [
        { path: ["width"], token: "--size", kind: "size", fallback: 16, source: "12px", add: 4 },
        { path: ["padding"], token: "--padding", kind: "padding", fallback: 4, source: "4px" },
        { path: ["height"], token: "--size", kind: "size", fallback: 12, source: "12px" },
    ],
};
const live: Record<string, string | undefined> = { "--size": "12px", "--padding": "4px" };
let liveReads = 0;
const lookup: StyleEnvironment = token => { liveReads++; return ok(live[token]); };
const unchanged = resolveCssTokens(compiled, lookup);
check(unchanged.ok && unchanged.value === compiled && liveReads === 2,
    "Compiler-validated source values retain the compiled style and still read both live tokens");
live["--size"] = "20px";
live["--padding"] = "3px 6px";
const overridden = resolveCssTokens(compiled, lookup);
check(overridden.ok && overridden.value.width === 24 && overridden.value.height === 20
    && Array.isArray(overridden.value.padding) && overridden.value.padding.join(",") === "3,6",
    "Overrides of compiled sources still decode calc and padding shape changes");
live["--size"] = "12px";
live["--padding"] = "4px";
const restored = resolveCssTokens(compiled, lookup);
check(restored.ok && restored.value === compiled, "Returning to a compiled source restores its fallback values");
live["--size"] = "";
check(!resolveCssTokens(compiled, lookup).ok, "An empty override is validated rather than treated as missing");
live["--size"] = undefined;
liveReads = 0;
const absent = resolveCssTokens(compiled, lookup);
check(absent.ok && absent.value === compiled && liveReads === 2,
    "A missing token is read once even when its recipes are separated by another token");
const reused = { ok: true as const, value: "" };
const reusedResult = resolveCssTokens(compiled, token => {
    reused.value = token === "--size" ? "20px" : "8px";
    return reused;
});
check(reusedResult.ok && reusedResult.value.width === 24 && reusedResult.value.height === 20 && reusedResult.value.padding === 8,
    "Per-call token caching snapshots values when a host reuses its Result object");

const defaultClass: StyleClass = { className: "default", width: 110, height: 36, color: "#111111" };
const compactClass: StyleClass = { className: "compact", width: 80, color: "#222222" };
const finalClass: StyleClass = { className: "final", width: 96 };
const classes = clsx(undefined, defaultClass, false, [null, "", [undefined, "marker", compactClass]], undefined, finalClass);
check(classes.length === 4 && classes[0] === defaultClass && classes[1] === "marker"
    && classes[2] === compactClass && classes[3] === finalClass, "clsx preserves style objects and the order of sparse inputs");
const composed = createElement("div", { className: classes, style: { width: 128 } });
check(composed.props.style?.width === 128 && composed.props.style.height === 36 && composed.props.style.color === "#222222",
    "Inline style follows base class order while preserving properties it does not declare");
check(clsx("", null, true, undefined, []).length === 0, "clsx omits empty and conditional values");

print("CSS v1 token and class checks: " + checks);
