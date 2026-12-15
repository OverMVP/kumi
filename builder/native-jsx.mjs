// Only these SDK leaves accept a fresh JSX props table. The normal component
// entry points must still accept borrowed props and arbitrary children.
const unitPart = { file: "ui/unit-parts.ts", helper: "jsxUnitPart", input: "unit" };
const intrinsic = { file: "src/elements.ts", helper: "jsxNativeLeaf" };
const tags = new Map(["text", "texture", "image", "cooldown", "statusbar", "frame"].map(kind => [kind, kind]));
tags.set("span", "text");
tags.set("div", "frame");
// Keep this in sync with getterProps in src/elements.ts (checked by native-jsx.test).
export const getterProps = new Set(["anchor", "width", "height", "opacity", "shown", "nativeScale",
    "nativeImageLayers", "nativeDesaturated", "verticalGradient", "src", "value", "color", "fontSize",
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
    ["Aura", { file: "ui/aura.ts", helper: "jsxAuraPart", input: "aura", inputs: { List: "source" }, parts: ["Icon", "Cooldown", "Stacks", "Duration", "List", "DispelBorder"] }],
    ["CastBar", { file: "ui/cast-bar.ts", helper: "jsxCastPart", input: "cast", parts: ["Progress", "Result", "Latency", "Name", "Time", "Icon"] }],
    ["UnitPowerText", unitPart],
    ["UnitHealthText", { file: "ui/unit-health.ts", helper: "jsxUnitHealthText", input: "unit" }],
    ["UnitName", unitPart], ["UnitPortrait", unitPart], ["UnitRaidMarker", unitPart], ["UnitPower", unitPart],
    ["UnitHealth", { file: "ui/unit-health.ts", helper: "jsxUnitHealth", input: "unit" }],
]);

/** Match the actual named import. A member of a structurally typed local can
 * resolve to the SDK's property declaration even when the value is different. */
export function nativeLeaves(ts, checker, file, factory, sdkPath, report, linked = () => true) {
    const calls = new Map();
    if (!file.fileName.endsWith(".tsx")) return calls;
    function imported(symbol) {
        return symbol?.flags & ts.SymbolFlags.Alias && symbol.declarations?.some(ts.isImportSpecifier)
            ? checker.getAliasedSymbol(symbol) : undefined;
    }
    function match(node) {
        if (!factory || factory.includes(".")) return "factory";
        if (!ts.isJsxSelfClosingElement(node)) return "children";
        const tag = node.tagName;
        const member = ts.isPropertyAccessExpression(tag);
        const owner = member ? tag.expression : tag;
        if (!ts.isIdentifier(owner)) return "local";
        const kind = !member ? tags.get(owner.text) : undefined;
        const symbol = !kind && imported(checker.getSymbolAtLocation(owner));
        if (!kind && !symbol && (member || /^[A-Z]/.test(owner.text))) return "local";
        const spec = kind ? intrinsic : leaves.get(symbol?.name);
        if (!spec || (member ? !spec.parts?.includes(tag.name.text) : spec.parts !== undefined)) return "unsupported-tag";
        if (!kind && (!symbol?.valueDeclaration || sdkPath(symbol.valueDeclaration) !== spec.file)) return "local";
        const create = imported(checker.resolveName(factory, node, ts.SymbolFlags.Value, false));
        if (create?.name !== "createElement" || !create.valueDeclaration || sdkPath(create.valueDeclaration) !== "src/elements.ts") return "factory";
        const required = (member && spec.inputs?.[tag.name.text]) || spec.input;
        let input = !!kind;
        const checks = [];
        if (kind && !node.attributes.properties.length) return "empty";
        for (const attr of node.attributes.properties) {
            if (!ts.isJsxAttribute(attr) || !ts.isIdentifier(attr.name)) return "spread";
            const name = attr.name.text;
            if (name === "children" || name === "key") return name;
            if (name === required) input = true;
            else if (getterProps.has(name) && mayBeGetter(ts, checker, attr.initializer)) checks.push(name);
        }
        if (!input) return "missing-source";
        if (kind && checks.length > 3) return "dynamic-props";
        if (!linked(spec)) return "unlinked";
        calls.set(node, { spec, plain: !checks.length, kind, checks });
    }
    function walk(node) {
        if (ts.isJsxSelfClosingElement(node) || report && ts.isJsxOpeningElement(node)) {
            const reason = match(node);
            report?.record(node, calls.get(node), reason);
        }
        ts.forEachChild(node, walk);
    }
    walk(file);
    return calls;
}
