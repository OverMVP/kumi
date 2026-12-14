// Only these SDK leaves accept a fresh JSX props table. The normal component
// entry points must still accept borrowed props and arbitrary children.
const unitPart = { file: "ui/unit-parts.ts", helper: "jsxUnitPart", input: "unit" };
const leaves = new Map([
    ["Aura", { file: "ui/aura.ts", helper: "jsxAuraPart", input: "aura", inputs: { List: "source" }, parts: ["Icon", "Cooldown", "Stacks", "Duration", "List", "DispelBorder"] }],
    ["CastBar", { file: "ui/cast-bar.ts", helper: "jsxCastPart", input: "cast", parts: ["Progress", "Result", "Latency", "Name", "Time", "Icon"] }],
    ["UnitName", unitPart], ["UnitPortrait", unitPart], ["UnitRaidMarker", unitPart], ["UnitPower", unitPart],
    ["UnitHealth", { file: "ui/unit-health.ts", helper: "jsxUnitHealth", input: "unit" }],
]);

/** Match the actual named import. A member of a structurally typed local can
 * resolve to the SDK's property declaration even when the value is different. */
export function nativeLeaves(ts, checker, file, factory, sdkPath) {
    const calls = new Map();
    if (!file.fileName.endsWith(".tsx") || !factory || factory.includes(".")) return calls;
    function imported(symbol) {
        return symbol?.flags & ts.SymbolFlags.Alias && symbol.declarations?.some(ts.isImportSpecifier)
            ? checker.getAliasedSymbol(symbol) : undefined;
    }
    function match(node) {
        const tag = node.tagName;
        const member = ts.isPropertyAccessExpression(tag);
        const owner = member ? tag.expression : tag;
        if (!ts.isIdentifier(owner)) return;
        const symbol = imported(checker.getSymbolAtLocation(owner));
        const spec = leaves.get(symbol?.name);
        if (!spec || (member ? !spec.parts?.includes(tag.name.text) : spec.parts !== undefined)) return;
        if (!symbol.valueDeclaration || sdkPath(symbol.valueDeclaration) !== spec.file) return;
        const create = imported(checker.resolveName(factory, node, ts.SymbolFlags.Value, false));
        if (create?.name !== "createElement" || !create.valueDeclaration || sdkPath(create.valueDeclaration) !== "src/elements.ts") return;
        const required = (member && spec.inputs?.[tag.name.text]) || spec.input;
        let input = false, plain = true;
        for (const attr of node.attributes.properties) {
            if (!ts.isJsxAttribute(attr) || !ts.isIdentifier(attr.name)) return;
            if (attr.name.text === "children" || attr.name.text === "key") return;
            if (attr.name.text === required) input = true;
            else if (!["className", "style", "ref", "nodeRef", "cssVars", "swipeTexture"].includes(attr.name.text)
                && attr.initializer && !ts.isStringLiteral(attr.initializer)
                && !(ts.isJsxExpression(attr.initializer) && attr.initializer.expression
                    && ts.isNumericLiteral(attr.initializer.expression))) plain = false;
        }
        if (input) calls.set(node, { spec, plain });
    }
    function walk(node) {
        if (ts.isJsxSelfClosingElement(node)) match(node);
        ts.forEachChild(node, walk);
    }
    walk(file);
    return calls;
}
