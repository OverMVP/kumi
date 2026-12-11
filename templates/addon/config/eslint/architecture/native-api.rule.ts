import type { TSESTree } from "@typescript-eslint/utils";
import { analyze, createRule, memberName, projectPath } from "../analysis.ts";

const rawImports = new Set([
    "api",
    "readableApi",
    "rawField",
    "setRawField",
    "createFrame",
    "reveal",
    "isSecret",
    "savedVariablesStorage",
]);
const replacements: Readonly<Record<string, string>> = {
    CreateFrame: "JSX or a typed frame factory",
    CreateTexture: "JSX",
    SetTexture: "setTextureFile or setTextureFill",
    SetAttribute: "a typed secure SDK operation",
    SetVertexColor: "JSX color or a typed SDK paint adapter",
    SetPoint: "JSX anchor or anchorNativeRegion",
    SetScript: "JSX scripts or a scoped SDK hook",
    SetAllPoints: "fillNativeRegion",
    HookScript: "hookScript",
    IsProtected: "canWriteRegion or isProtectedRegion",
    InCombatLockdown: "isCombatLocked",
    hooksecurefunc: "hookSecureFunction or hookSecureMethod",
    issecretvalue: "isSecret",
};

export default createRule({
    name: "native-api",
    meta: {
        type: "problem",
        docs: { description: "Use the API layer and existing SDK adapters for native operations." },
        schema: [],
        messages: {
            layer: "Read native WoW data in api/. Other layers use their service or an SDK hook.",
            wrapper: "Use {{replacement}} from @kumi/wow for {{name}}.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        const apiLayer = projectPath(context).split("/").includes("api");

        function rawLookup(node: TSESTree.CallExpression) {
            const isRead = analysis.isSdk(node.callee, "@kumi/wow", "rawField");
            const isWrite = analysis.isSdk(node.callee, "@kumi/wow", "setRawField");
            if ((!isRead && !isWrite) || node.arguments.length < 2) return;
            const [receiver, key] = node.arguments;
            if (
                !analysis.isSdk(receiver, "@kumi/wow", "api") ||
                key.type !== "Literal" ||
                typeof key.value !== "string"
            )
                return;
            const replacement = Object.hasOwn(replacements, key.value) ? replacements[key.value] : undefined;
            if (replacement !== undefined)
                context.report({ node, messageId: "wrapper", data: { name: key.value, replacement } });
        }

        return {
            Property(node) {
                if (node.parent.type !== "ObjectPattern" || node.computed) return;
                const declaration = node.parent.parent;
                if (declaration.type !== "VariableDeclarator" || declaration.init === null) return;
                const name =
                    node.key.type === "Identifier"
                        ? node.key.name
                        : node.key.type === "Literal"
                          ? node.key.value
                          : undefined;
                if (typeof name !== "string" || !Object.hasOwn(replacements, name)) return;
                if (analysis.isSdk(declaration.init, "@kumi/wow", "api")) {
                    context.report({ node, messageId: "wrapper", data: { name, replacement: replacements[name] } });
                }
            },
            ImportDeclaration(node) {
                if (apiLayer || node.importKind === "type") return;
                for (const specifier of node.specifiers) {
                    if (specifier.type === "ImportSpecifier" && specifier.importKind !== "type") {
                        if ([...rawImports].some((name) => analysis.isSdk(specifier.local, "@kumi/wow", name))) {
                            context.report({ node: specifier, messageId: "layer" });
                        }
                    }
                }
            },
            MemberExpression(node) {
                const name = memberName(node);
                if (name === undefined) return;
                if (node.parent.type === "UnaryExpression" && node.parent.operator === "typeof") return;
                const replacement = Object.hasOwn(replacements, name) ? replacements[name] : undefined;
                if (replacement !== undefined && analysis.nativeMember(node)) {
                    context.report({ node, messageId: "wrapper", data: { name, replacement } });
                } else if (!apiLayer && rawImports.has(name) && analysis.isSdk(node, "@kumi/wow", name)) {
                    context.report({ node, messageId: "layer" });
                }
            },
            CallExpression: rawLookup,
        };
    },
});
