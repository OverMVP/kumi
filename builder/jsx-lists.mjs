import { transformJsxForm } from "./jsx-form.mjs";

export function transformJsx(ts, path, source) {
    const form = transformJsxForm(ts, path, source);
    return transformJsxLists(ts, path, form ?? source) ?? form;
}

/**
 * Preserve ordinary Array.map syntax. Delay a direct JSX child mapping over a ref
 * or a selector so the mounted list can subscribe to the read in both targets.
 */
export function transformJsxLists(ts, path, source) {
    if (!path.endsWith(".tsx") || !source.includes(".map")) return;
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const inserts = [];
    let binding = "__kumiJsxList";
    while (source.includes(binding)) binding += "_";

    function visit(node) {
        if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
            const expression = node.expression;
            if (expression && ts.isCallExpression(expression) && !expression.questionDotToken) {
                const member = expression.expression;
                if (ts.isPropertyAccessExpression(member) && !member.questionDotToken && member.name.text === "map") {
                    const array = member.expression;
                    const ref = ts.isPropertyAccessExpression(array) && !array.questionDotToken && array.name.text === "value";
                    if (ref || ts.isCallExpression(array) && !array.questionDotToken) {
                        inserts.push([expression.getStart(file), binding + "(() => "], [expression.end, ")"]);
                    }
                }
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(file);
    if (inserts.length === 0) return;
    let text = source;
    for (const [offset, extra] of inserts.sort(([left], [right]) => right - left)) {
        text = text.slice(0, offset) + extra + text.slice(offset);
    }
    return text + `\nimport { jsxList as ${binding} } from "@kumi/core";\n`;
}

export function viteJsxLists(ts) {
    return {
        name: "kumi-jsx-lists",
        enforce: "pre",
        transform(source, id) {
            return transformJsx(ts, id.split("?", 1)[0], source);
        },
    };
}
