import { readFileSync } from "node:fs";

// Only load the SDK's own dependency-free tokenizer. Addon code is inspected as syntax, never run.
export async function searchCompiler(ts) {
    const source = readFileSync(new URL("../search/prepare.ts", import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
    });
    const { prepareSearch } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

    function literal(node) {
        while (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
        if (ts.isStringLiteralLike(node)) return node.text;
        if (ts.isNumericLiteral(node)) return Number(node.text);
        if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return node.kind === ts.SyntaxKind.TrueKeyword;
        if (ts.isArrayLiteralExpression(node)) {
            const values = node.elements.map(literal);
            return values.includes(undefined) ? undefined : values;
        }
        if (!ts.isObjectLiteralExpression(node)) return;
        const row = Object.create(null);
        for (const prop of node.properties) {
            if (!ts.isPropertyAssignment(prop) || !(ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))) return;
            const key = prop.name.text;
            if (key === "__proto__" || Object.hasOwn(row, key)) return;
            const value = literal(prop.initializer);
            if (value === undefined) return;
            row[key] = value;
        }
        return row;
    }

    return (args) => {
        if (args.length !== 2) return;
        const options = literal(args[1]);
        if (!Array.isArray(options?.fields) || !options.fields.every(field => typeof field === "string")) return;
        const rows = literal(args[0]);
        if (!Array.isArray(rows) || !rows.every(row => typeof row === "object" && !Array.isArray(row))) return;
        return prepareSearch(rows, options.fields, options.fuzzy === true);
    };
}

export function emitSearchPlan(plan, emit, text) {
    function write(value) {
        if (typeof value === "number") return emit("number", value);
        if (typeof value === "string") return emit("string", text(value));
        if (Array.isArray(value)) {
            emit("array", value.length);
            for (const item of value) write(item);
            return;
        }
        const entries = Object.entries(value);
        emit("object", entries.length);
        for (const [key, field] of entries) {
            emit("field", text(key));
            write(field);
        }
    }
    write(plan);
}
