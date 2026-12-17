import type { TSESTree } from "@typescript-eslint/utils";
import { analyze, createRule, projectPath } from "../analysis.ts";

const layers = new Set(["api", "services", "model", "ui", "widgets"]);
const forbidden: Readonly<Record<string, readonly string[]>> = {
    api: ["services", "model", "ui", "widgets"],
    services: ["model", "ui", "widgets"],
    model: ["api", "ui", "widgets"],
    ui: ["api", "services", "widgets"],
    widgets: ["api", "services"],
};

function location(path: string) {
    const parts = path.split("/");
    const index = parts.findIndex((part) => layers.has(part));
    return {
        feature: parts[0] === "src" && parts[1] === "modules" ? parts[2] : undefined,
        layer: index < 0 ? undefined : parts[index],
        shared: parts[1] === "shared",
        app: parts[1] === "app",
        manifest: /\.module\.tsx?$/.test(path),
    };
}

export default createRule({
    name: "module-boundaries",
    meta: {
        type: "problem",
        docs: { description: "Keep module public APIs and the dependency direction after resolving import aliases." },
        schema: [],
        messages: {
            shared: "Shared code cannot depend on the app or a feature. Give this dependency an owning module.",
            feature: "Import another feature through its public *.module.ts entry.",
            layer: "{{source}} cannot depend on {{target}}. Use the owning layer's public operation.",
            injection: "Capture services in a model hook or store. Call the hook during component setup.",
            deep: "Import Kumi through its @kumi/* public paths.",
        },
    },
    defaultOptions: [],
    create(context) {
        const analysis = analyze(context);
        const source = location(projectPath(context));

        function inspect(
            node: TSESTree.ImportDeclaration | TSESTree.ExportNamedDeclaration | TSESTree.ExportAllDeclaration,
        ) {
            if (node.source === null || node.source === undefined || typeof node.source.value !== "string") return;
            const typeOnly =
                node.type === "ImportDeclaration"
                    ? node.importKind === "type" ||
                      (node.specifiers.length > 0 &&
                          node.specifiers.every(
                              (specifier) => specifier.type === "ImportSpecifier" && specifier.importKind === "type",
                          ))
                    : node.exportKind === "type" ||
                      (node.type === "ExportNamedDeclaration" &&
                          node.specifiers.length > 0 &&
                          node.specifiers.every(
                              (specifier) => specifier.type === "ExportSpecifier" && specifier.exportKind === "type",
                          ));
            if (typeOnly) return;
            const specifier = node.source.value;
            if (specifier.includes("node_modules/") || /^@overmvp\/kumi\//.test(specifier)) {
                context.report({ node: node.source, messageId: "deep" });
                return;
            }
            const targetPath = analysis.sourcePath(node.source);
            if (targetPath === undefined || !targetPath.startsWith("src/")) return;
            const target = location(targetPath);
            if (source.shared && (target.feature !== undefined || target.app)) {
                context.report({ node: node.source, messageId: "shared" });
            } else if (target.feature !== undefined && source.feature !== target.feature && !target.manifest) {
                context.report({ node: node.source, messageId: "feature" });
            } else if (
                source.feature !== undefined &&
                source.feature === target.feature &&
                !source.manifest &&
                source.layer !== undefined &&
                target.layer !== undefined &&
                forbidden[source.layer]?.includes(target.layer)
            ) {
                context.report({
                    node: node.source,
                    messageId: "layer",
                    data: { source: source.layer, target: target.layer },
                });
            }
        }

        function checkInjection(node: TSESTree.CallExpression) {
            if (analysis.isSdk(node.callee, "@kumi/state", "inject")) {
                context.report({ node: node.callee, messageId: "injection" });
            }
        }

        const imports = { ImportDeclaration: inspect, ExportNamedDeclaration: inspect, ExportAllDeclaration: inspect };
        return source.layer === "ui" || source.layer === "widgets"
            ? { ...imports, CallExpression: checkInjection }
            : imports;
    },
});
