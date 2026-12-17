import type { FrameStep } from "../../src/frame-scheduler";
import { ref } from "../../src/reactivity";
import { ok, type Result } from "../../src/result";
import { createRuntime } from "../../src/runtime";
import type { NativeStyle } from "../../src/elements";
import { bindTextColor, bindTextTypography, createTextContent, inheritTextStyle, type NativeTextHost } from "../../wow/css-text";
import type { FontString } from "../../wow/frames";
import { luaString } from "../../wow/lua-string";
import type { LuaMultiReturn, SecretValue } from "../../wow/native";
import { protect } from "../../wow/protect";
import { createNativePaintState } from "../../wow/state-paint";
import { prepareCssStyle } from "../../wow/css-style";

declare function error(this: void, message: string): never;
declare function print(this: void, message: string): void;
declare function rawequal(this: void, lhs: unknown, rhs: unknown): boolean;
declare function setmetatable<T extends object>(this: void, value: T, metatable: Record<string, unknown>): T;
declare const _G: { issecretvalue?: (this: void, value: unknown) => boolean };

let checks = 0;
function check(condition: unknown, message: string) {
    checks++;
    if (!condition) error(message);
}

const opaque = setmetatable({}, {
    __eq: () => error("Compared secret content"),
    __len: () => error("Inspected secret length"),
    __tostring: () => error("Converted secret content"),
    __concat: () => error("Concatenated secret content"),
    __le: () => error("Compared secret geometry"),
    __add: () => error("Computed with secret geometry"),
});
const secretText = opaque as SecretValue<string>;
const secretWidth = opaque as SecretValue<number>;
_G.issecretvalue = value => rawequal(value, opaque);

type Channels = [number, number, number, number];
class TextRegion {
    file = "regular.ttf";
    flags = "OUTLINE";
    height = 12;
    spacing = 0;
    SetSpacing(value: number) { this.spacing = value; }
    align = "LEFT";
    maxLines = 0;
    wrap = true;
    wrapLong = true;
    offset = [0, 0];
    shadow: Channels = [0, 0, 0, 0];
    color: Channels = [0.25, 0.5, 0.75, 1];
    entered: string | SecretValue<string> = "";
    paintWrites = 0;
    fontWrites = 0;
    textWrites = 0;
    measurements = 0;
    opaqueMeasurement = false;

    GetFont(): LuaMultiReturn<[string, number, string]> { return $multi(this.file, this.height, this.flags); }
    SetFont(file: string, size: number, flags: string) {
        this.fontWrites++;
        this.file = file;
        this.height = size;
        this.flags = flags;
        return true;
    }
    SetTextHeight(size: number) { this.fontWrites++; this.height = size; }
    SetJustifyH(align: string) { this.align = align; }
    SetShadowOffset(x: number, y: number) { this.offset = [x, y]; }
    SetShadowColor(r: number, g: number, b: number, a: number) { this.shadow = [r, g, b, a]; }
    GetTextColor(): LuaMultiReturn<Channels> { const [r, g, b, a] = this.color; return $multi(r, g, b, a); }
    SetTextColor(r: number, g: number, b: number, a: number) { this.paintWrites++; this.color = [r, g, b, a]; }
    SetWordWrap(wrap: boolean) { this.wrap = wrap; }
    SetNonSpaceWrap(wrap: boolean) { this.wrapLong = wrap; }
    SetMaxLines(lines: number) { this.maxLines = lines; }
    SetText(value: string | SecretValue<string>) { this.textWrites++; this.entered = value; }
    GetUnboundedStringWidthForText(value: string) {
        check(!rawequal(value, secretText), "Native width probe never receives secret text");
        this.measurements++;
        if (this.opaqueMeasurement) return secretWidth;
        let glyphs = 0;
        const continuation = luaString.char(128) + "-" + luaString.char(191);
        for (const _ of luaString.gmatch(value, "[^" + continuation + "]")) glyphs++;
        return glyphs * 5;
    }
    native() { return this as unknown as FontString; }
}

let pending: FrameStep | undefined;
const failures: string[] = [];
const runtime = createRuntime(() => () => {}, failure => failures.push(failure.reason), protect, {
    driver: {
        start(step) {
            pending = step;
            return () => { if (pending === step) pending = undefined; };
        },
    },
});
function flush() {
    for (let frame = 0; frame < 10 && pending !== undefined; frame++) {
        const step = pending;
        if (step() === undefined && pending === step) pending = undefined;
    }
    check(pending === undefined && failures.length === 0, "Typography subscriptions settle: " + failures.join(", "));
}

const scope = runtime.scope();
const caption = new TextRegion();
const captionSize = ref<Result<number>>(ok(14));
const family = inheritTextStyle(undefined, {
    fontFamily: { "400": "regular.ttf", "700": "bold.ttf" }, lineHeight: { factor: 1.5 }, textOutline: "thick",
});
check(bindTextTypography(caption.native(), scope, { fontSize: captionSize },
    inheritTextStyle(family, { fontWeight: 700 }), {}) === undefined
    && caption.file === "bold.ttf" && caption.flags === "THICKOUTLINE" && caption.spacing === 7,
"Child weight picks an inherited face and line height");
captionSize.value = ok(18);
flush();
check(caption.height === 18 && caption.spacing === 9 && caption.flags === "THICKOUTLINE" && caption.fontWrites === 2,
    "Live size changes preserve the outline and recompute leading once");
const baseColor = ref("#FF0000");
const parent: NativeStyle = {
    color: "var(--ink)", fontSize: 17, fontWeight: 700, textAlign: "center", textShadow: { x: 2, y: 3, color: "#00336680" },
    textTransform: "uppercase",
    stateStyles: [{ when: ["hover"], paint: { color: "#0000FF" } }],
};
const parentState = createNativePaintState(parent);
const inherited = inheritTextStyle(undefined, parent, name => ok(name === "--ink" ? baseColor.value : undefined), parentState);
const placeholder = prepareCssStyle(scope, { style: {
    textShadow: { x: 1, y: 0, color: "#ffffff" },
    styleTokens: [{ path: ["textShadow", "color"], token: "--kumi-current-color", kind: "color", fallback: "#ffffff" }],
} }, undefined, false, undefined, undefined, inherited?.color);
if (!placeholder.ok) error(placeholder.reason);
const hint = new TextRegion();
const hintStyle = inheritTextStyle(inherited, placeholder.value.props.style, undefined, undefined, undefined, placeholder.value.read);
check(bindTextTypography(hint.native(), scope, {}, hintStyle, { fontFile: () => "hint.ttf" }) === undefined
    && hint.shadow.join(",") === "1,0,0,1", "currentColor follows inherited ink without local variables");
check(inherited !== undefined && inheritTextStyle(inherited, { height: 24 }) === inherited,
    "A logical branch without text declarations preserves the inherited recipe identity");
const child = inheritTextStyle(inherited, { fontSize: 20 }, () => ok("#0000FF"));
const foreground = new TextRegion();
let metrics = 0;
const host: NativeTextHost = {
    fontFile: weight => weight === 700 ? "heavy.ttf" : "available.ttf",
};
check(bindTextTypography(foreground.native(), scope, {}, child, host, () => { metrics++; }) === undefined,
    "Font operations bind successfully");
check(bindTextColor(foreground.native(), scope, child?.color) === undefined && foreground.color.join(",") === "1,0,0,1",
    "Inherited tokens resolve in the declaring ancestor's environment");
check(foreground.height === 20 && foreground.file === "heavy.ttf" && foreground.flags === "OUTLINE" && metrics === 1
    && foreground.align === "CENTER" && foreground.offset.join(",") === "2,-3" && foreground.shadow[3] === 128 / 255,
"Nearest typography uses CSS offsets, the host weight file, and a single metrics invalidation");
const explicit = inheritTextStyle(child, undefined, undefined, undefined, "#00FFFF");
const overridden = new TextRegion();
check(bindTextTypography(overridden.native(), scope, { font: "CustomTemplate", align: "RIGHT", fontSize: 13 }, explicit, host) === undefined
    && bindTextColor(overridden.native(), scope, explicit?.color) === undefined,
"Explicit child props bind separately from inherited typography");
check(overridden.file === "regular.ttf" && overridden.height === 13 && overridden.align === "RIGHT" && overridden.color.join(",") === "0,1,1,1",
    "Explicit font template, size, alignment, and color take precedence");

const explicitSize = ref<Result<number>>(ok(14));
const sized = new TextRegion();
let sizeMetrics = 0;
check(bindTextTypography(sized.native(), scope, { fontSize: explicitSize }, { textAlign: "right" },
    { fontSize: (text, size) => text.SetTextHeight(size + 1) }, () => { sizeMetrics++; }) === undefined,
    "An explicit bound font size with static alignment installs");
check(sized.align === "RIGHT" && sized.height === 15 && sizeMetrics === 1, "The font host and metrics run on the initial size");
explicitSize.value = ok(14);
flush();
check(sized.fontWrites === 1 && sizeMetrics === 1, "An equivalent size does not rewrite text geometry");
explicitSize.value = ok(secretWidth as unknown as number);
flush();
check(sized.fontWrites === 1 && sized.height === 15, "An opaque size leaves native text height alone");
explicitSize.value = ok(14);
flush();
check(sized.fontWrites === 2 && sizeMetrics === 2, "Readable sizing resumes after an opaque size");
const closedScope = runtime.scope();
closedScope.dispose();
const closedText = new TextRegion();
const closedBinding = bindTextTypography(closedText.native(), closedScope, { fontSize: explicitSize }, { textAlign: "right" }, {});
check(closedBinding?.ok === false && closedText.align === "LEFT" && closedText.fontWrites === 0,
    "A closed scope cannot write alignment or size");

parentState?.set("hover", true);
flush();
check(hint.shadow.join(",") === "0,0,1,1", "The inherited shadow responds to the ancestor's hover color");
check(foreground.color.join(",") === "0,0,1,1" && overridden.color.join(",") === "0,1,1,1" && metrics === 1 && foreground.fontWrites === 1,
    "Hover inherited paint changes only the descendant color and queues no font layout");
baseColor.value = "#00FF00";
parentState?.set("hover", false);
flush();
check(foreground.color.join(",") === "0,1,0,1" && foreground.paintWrites === 3 && metrics === 1,
    "Leaving hover restores the current ancestor token without layout");

const hoverOnlyStyle: NativeStyle = { stateStyles: [{ when: ["hover"], paint: { color: "#FF00FF" } }] };
const hoverOnlyState = createNativePaintState(hoverOnlyStyle);
const hoverOnly = new TextRegion();
check(bindTextColor(hoverOnly.native(), scope, inheritTextStyle(undefined, hoverOnlyStyle, undefined, hoverOnlyState)?.color) === undefined
    && hoverOnly.paintWrites === 0, "An inactive color-only variant leaves the native template alone");
hoverOnlyState?.set("hover", true);
flush();
hoverOnlyState?.set("hover", false);
flush();
check(hoverOnly.color.join(",") === "0.25,0.5,0.75,1" && hoverOnly.paintWrites === 2,
    "A temporary inherited color restores the original native template color");

const liveRule: NativeStyle = { fontSize: 19, fontWeight: 600, textTransform: "lowercase" };
const live = ref(liveRule);
const recipe = inheritTextStyle(child, liveRule, undefined, undefined, undefined, () => live.value);
const label = new TextRegion();
const hostCalls: string[] = [];
const typedHost: NativeTextHost = {
    fontSize: (text, size) => text.SetTextHeight(size + 1),
    fontFile: weight => host.fontFile?.(weight),
    transform: (mode, text) => {
        check(!rawequal(text, secretText), "Host never receives opaque text in case transform");
        hostCalls.push(mode);
        const lower = mode === "lowercase";
        const [converted] = luaString.gsub(text, lower ? "[A-Z]" : "[a-z]", letter => lower ? letter.toLowerCase() : letter.toUpperCase());
        return converted;
    },
};
const content = createTextContent(label.native(), { textOverflow: "ellipsis", whiteSpace: "nowrap" }, recipe, typedHost);
if (content === undefined) error("Ellipsis creates a styled content binding");
let labelMetrics = 0;
const invalidate = () => { labelMetrics++; };
check(bindTextTypography(label.native(), scope, {}, recipe, typedHost, () => { content.refresh(); invalidate(); }) === undefined
    && content.watchTransform(scope, invalidate) === undefined, "Live typography effects install");
check(label.height === 20 && label.file === "available.ttf" && !label.wrap && !label.wrapLong && label.maxLines === 1,
    "Host font scale survives weight and native wrapping is disabled for single-line ellipsis");

content.set("ABéあDeF");
check(label.entered === "abéあdef" && content.measureText() === "abéあdef" && label.measurements === 0,
    "Content transforms before fitting and keeps full text for intrinsic measurement");
content.width(20);
check(label.entered === "abé…" && content.measureText() === "abéあdef", "Ellipsis respects UTF-8 character boundaries at allocated width");
const before = label.measurements;
const beforeWrites = label.textWrites;
content.width(20);
check(label.measurements === before && label.textWrites === beforeWrites, "An unchanged width never remeasures or rewrites");
content.width(80);
check(label.entered === "abéあdef", "Widening restores the entire readable label");
live.value = { ...liveRule, fontSize: 21, textTransform: "uppercase" };
flush();
check(label.height === 22 && label.entered === "ABéあDEF" && labelMetrics === 3,
    "Live size and case tokens update metrics and recolor no native geometry directly");

content.width(2);
check(label.entered === "", "No ellipsis is emitted when even its glyph cannot fit");
label.opaqueMeasurement = true;
content.width(5);
check(label.entered === "ABéあDEF", "Opaque native measurement leaves readable source for client rendering");

const transformations = hostCalls.length;
const measurements = label.measurements;
const secretWrites = label.textWrites;
content.set(secretText);
content.width(10);
content.refresh();
live.value = liveRule;
flush();
check(label.textWrites === secretWrites + 1 && rawequal(label.entered, secretText) && content.measureText() === undefined
    && label.measurements === measurements && hostCalls.length === transformations,
"Secret content goes directly once to SetText and stays opaque across resize, font, and case changes");
label.opaqueMeasurement = false;
content.set("Hi");
check(label.entered === "hi", "A readable update after secret content enters the normal transform and fitting path");

const old = new TextRegion();
check(createTextContent(old.native(), undefined, undefined, {}) === undefined && old.wrap && old.maxLines === 0 && old.paintWrites === 0,
    "Legacy text without CSS typography keeps the original native settings");
scope.dispose();
baseColor.value = "#003366";
parentState?.set("hover", true);
flush();
check(foreground.color.join(",") === "0,1,0,1", "Disposing the mount releases inherited color subscriptions");
print("CSS typography: " + checks + " checks");
