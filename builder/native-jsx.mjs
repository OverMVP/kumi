// Only compiler-owned JSX inputs may skip the copy. Normal component
// entry points still accept borrowed props and arbitrary children.
const unitPart = { file: "ui/unit-parts.ts", helper: "jsxUnitPart", input: "unit" };
const intrinsic = { file: "src/elements.ts", helper: "jsxNativeLeaf" };
const frame = { file: intrinsic.file, helper: "jsxNativeFrame" };
const component = { file: intrinsic.file, helper: "jsxComponent" };
const childrenHelper = { file: intrinsic.file, helper: "jsxChildren" };
const wideChildren = { file: intrinsic.file, helper: "jsxWideChildren" };
const button = { file: intrinsic.file, helper: "jsxNativeButton" };
const tags = new Map(["text", "texture", "image", "cooldown", "statusbar", "frame"].map(kind => [kind, kind]));
tags.set("span", "text");
tags.set("div", "frame");
tags.set("box", "frame");

function denseChildren(ts, opening) {
    let count = 0;
    for (const child of opening.parent.children) {
        if (ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces && /[\r\n]/u.test(child.text)) continue;
        if (ts.isJsxExpression(child) && !child.expression) continue;
        if (!ts.isJsxElement(child) && !ts.isJsxSelfClosingElement(child)) return false;
        count++;
    }
    return count > 0;
}
// Keep this in sync with getterProps in src/elements.ts (checked by native-jsx.test).
export const getterProps = new Set(["anchor", "width", "height", "opacity", "shown", "nativeScale",
    "nativeImageLayers", "nativeDesaturated", "maskPath", "verticalGradient", "src", "value", "color", "fontSize",
    "disabled", "checked", "secureAction", "secureActionSlot", "countdown", "min", "max"]);

function mayBeGetter(ts, checker, value) {
    if (!value || !ts.isJsxExpression(value) || !value.expression) return false;
    const type = checker.getTypeAtLocation(value.expression);
    const unknown = ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter
        | ts.TypeFlags.Conditional | ts.TypeFlags.IndexedAccess;
    const callable = part => !!(part.flags & unknown) || part.getCallSignatures().length > 0;
    return type.isUnion() ? type.types.some(callable) : callable(type);
}

const leaves = new Map([
    ["ActionButton", { file: "ui/action-button.ts", helper: "jsxActionPart", input: "action",
        inputs: { Key: "command" }, parts: ["Icon", "Cooldown", "Recharge", "Count", "Label", "Key"] }],
    ["Aura", { file: "ui/aura.ts", helper: "jsxAuraPart", input: "aura", inputs: { List: "source" }, parts: ["Icon", "Cooldown", "Stacks", "Duration", "List", "DispelBorder"] }],
    ["CastBar", { file: "ui/cast-bar.ts", helper: "jsxCastPart", input: "cast", parts: ["Progress", "Result", "Latency", "Name", "Time", "Icon"] }],
    ["UnitPowerText", unitPart],
    ["UnitHealthText", { file: "ui/unit-health.ts", helper: "jsxUnitHealthText", input: "unit" }],
    ["UnitName", unitPart], ["UnitPortrait", unitPart], ["UnitRaidMarker", unitPart], ["UnitPower", unitPart],
    ["UnitHealth", { file: "ui/unit-health.ts", helper: "jsxUnitHealth", input: "unit" }],
]);

/** Match the actual named import. A member of a structurally typed local can
 * resolve to the SDK's property declaration even when the value is different. */
export function nativeLeaves(ts, checker, file, factory, sdkPath, report, linked = () => true, stylePlan = () => undefined) {
    const calls = new Map();
    if (!file.fileName.endsWith(".tsx")) return calls;
    function imported(symbol) {
        return symbol?.flags & ts.SymbolFlags.Alias && symbol.declarations?.some(ts.isImportSpecifier)
            ? checker.getAliasedSymbol(symbol) : undefined;
    }
    function match(node) {
        if (!factory || factory.includes(".")) return "factory";
        const tag = node.tagName;
        const member = ts.isPropertyAccessExpression(tag);
        const owner = member ? tag.expression : tag;
        if (!ts.isIdentifier(owner)) return "local";
        const attrs = node.attributes.properties;
        let kind = !member ? tags.get(owner.text) : undefined;
        const container = ts.isJsxOpeningElement(node);
        if (!member && owner.text === "button" && attrs.some(attr => ts.isJsxAttribute(attr)
            && attr.name.text === "unstyled" && !attr.initializer)) kind = "button";
        if (!member && owner.text === "input" && !container && attrs.some(attr => ts.isJsxAttribute(attr)
            && attr.name.text === "type" && attr.initializer && ts.isStringLiteral(attr.initializer)
            && attr.initializer.text === "text")) kind = "editbox";
        const dynamic = container && !denseChildren(ts, node);
        let normalizer;
        if (container && kind && kind !== "frame" && kind !== "button") return "children";
        if (dynamic) {
            const children = node.parent.children;
            if (children.some(child => ts.isJsxExpression(child)
                && (child.dotDotDotToken || mayBeGetter(ts, checker, child)))) return "children";
            const count = children.filter(child => ts.isJsxExpression(child) ? !!child.expression
                : !ts.isJsxText(child) || !child.containsOnlyTriviaWhiteSpaces || !/[\r\n]/u.test(child.text)).length;
            if (!count || count > 12) return "children";
            normalizer = count > 6 ? wideChildren : childrenHelper;
        }
        const local = !kind && checker.getSymbolAtLocation(owner);
        const symbol = local && imported(local);
        const registered = leaves.get(symbol?.name);
        let spec = kind ? (container ? frame : intrinsic) : undefined;
        if (container && kind === "button") spec = button;
        if (!container && registered && symbol.valueDeclaration && sdkPath(symbol.valueDeclaration) === registered.file
            && (member ? registered.parts?.includes(tag.name.text) : !registered.parts)) {
            spec = registered;
        }
        if (!spec && !ts.isIntrinsicJsxName(owner.text)) {
            // Call the actual value at this site. Never substitute an SDK implementation
            // for a local component or an unrelated member with the same spelling.
            const declaration = (symbol || local)?.valueDeclaration;
            const known = declaration && (ts.isFunctionDeclaration(declaration) && declaration.body
                || ts.isVariableDeclaration(declaration) && declaration.initializer && (ts.isArrowFunction(declaration.initializer)
                    || ts.isFunctionExpression(declaration.initializer) || member && ts.isObjectLiteralExpression(declaration.initializer)));
            if (known && (member ? symbol : !leaves.has(owner.text))) {
                if (checker.getTypeAtLocation(tag).getCallSignatures().length) spec = component;
            }
        }
        if (!spec) return !symbol && !kind ? "local" : "unsupported-tag";
        const create = imported(checker.resolveName(factory, node, ts.SymbolFlags.Value, false));
        if (create?.name !== "createElement" || !create.valueDeclaration || sdkPath(create.valueDeclaration) !== "src/elements.ts") return "factory";
        const required = (member && spec.inputs?.[tag.name.text]) || spec.input;
        let input = !!kind || spec === component;
        let keyed = false, spread = false;
        const checks = [];
        if (kind && !container && !node.attributes.properties.length) return "empty";
        for (const attr of node.attributes.properties) {
            if (spec === component && ts.isJsxSpreadAttribute(attr)) {
                spread = true;
                continue;
            }
            if (!ts.isJsxAttribute(attr) || !ts.isIdentifier(attr.name)) return "spread";
            const name = attr.name.text;
            if (name === "children" || name === "key" && !kind && spec !== component) return name;
            if (name === "key") keyed = true;
            if (name === required) input = true;
            else if (spec !== component && getterProps.has(name) && mayBeGetter(ts, checker, attr.initializer)) checks.push(name);
        }
        if (!input) return "missing-source";
        if (kind && checks.length > 3) return "dynamic-props";
        if (!linked(spec)) return "unlinked";
        const css = kind && attrs.find(attr => attr.name.text === "className");
        const style = css && !attrs.some(attr => attr.name.text === "style") && stylePlan(css);
        const literal = !!kind && kind !== "button" && !keyed && !dynamic && !checks.length && (!css || style || css.initializer && ts.isStringLiteral(css.initializer))
            && (kind !== "text" || attrs.some(attr => attr.name.text === "value" && attr.initializer && ts.isStringLiteral(attr.initializer)))
            && (!container || node.parent.children.every(child => {
                const childTag = (ts.isJsxElement(child) ? child.openingElement : child).tagName;
                return !childTag || ts.isIdentifier(childTag) && tags.has(childTag.text);
            }));
        calls.set(node, { spec, plain: !checks.length, kind, checks, literal, style: style || undefined,
            keyed, spread, dynamic: normalizer });
    }
    function walk(node) {
        if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
            const reason = match(node);
            report?.record(node, calls.get(node), reason);
        }
        ts.forEachChild(node, walk);
    }
    walk(file);
    return calls;
}
