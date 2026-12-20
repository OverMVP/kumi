import { relative } from "node:path";

// Count lines occupied by code tokens, including nested callbacks. A legacy
// allowance belongs to a single named function, never to the entire file.
export const functionSize = {
    meta: {
        type: "suggestion",
        schema: [],
        messages: { long: "{{name}} has {{lines}} lines of code (limit {{limit}}). Extract a focused helper." },
    },
    create(context) {
        const path = relative(context.settings.kumiRoot ?? context.cwd, context.filename).replaceAll("\\", "/");
        const source = context.sourceCode;
        const limits = context.settings.kumiFunctionLimits?.[path];
        function check(node) {
            if (node.loc.end.line - node.loc.start.line + 1 < 250) return;
            let lines = 0, last = 0;
            for (const token of source.getTokens(node)) {
                if (token.type === "JSXText" && !token.value.trim()) continue;
                const line = token.loc.start.line;
                if (line > last) lines++;
                last = line;
            }
            if (lines < 250) return;
            const parent = node.parent;
            const binding = parent.type === "CallExpression" ? parent.parent : parent;
            const name = node.id?.name ?? (parent.type === "MethodDefinition" ? parent.key.name
                : binding.type === "VariableDeclarator" ? binding.id.name : undefined);
            const limit = name && Object.hasOwn(limits ?? {}, name) ? limits[name] : 249;
            if (lines > limit) context.report({
                node, loc: node.loc.start, messageId: "long", data: { name: name ?? "Function", lines, limit },
            });
        }
        return { ArrowFunctionExpression: check, FunctionExpression: check, FunctionDeclaration: check };
    },
};
