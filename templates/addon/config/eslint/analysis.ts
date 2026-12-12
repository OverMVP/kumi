import { ESLintUtils, type TSESLint, type TSESTree } from "@typescript-eslint/utils";
import ts from "typescript";

export const createRule = ESLintUtils.RuleCreator(
    (name) => "https://github.com/OverMVP/kumi/blob/main/docs/rules.md#" + name,
);
type Context = TSESLint.RuleContext<string, readonly unknown[]>;
const moduleExports = new WeakMap<ts.Program, Map<string, ts.Symbol[]>>();
const absentField = Symbol("absent field");
const stableObjects = new WeakMap<ts.VariableDeclaration, boolean>();

export function normalizePath(path: string): string {
    const normalized = path.replaceAll("\\", "/");
    return ts.sys.useCaseSensitiveFileNames ? normalized : normalized.toLowerCase();
}

export function projectPath(context: Context, path = context.filename): string {
    const root = normalizePath(projectRoot(context)) + "/";
    const name = normalizePath(path);
    return name.startsWith(root) ? name.slice(root.length) : name;
}

export function projectRoot(context: Context): string {
    return typeof context.settings.kumiRoot === "string" ? context.settings.kumiRoot : context.cwd;
}

export function memberName(node: TSESTree.Node): string | undefined {
    if (node.type !== "MemberExpression") return;
    if (!node.computed && node.property.type === "Identifier") return node.property.name;
    if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string")
        return node.property.value;
}

export function analyze(context: Context) {
    const services = ESLintUtils.getParserServices(context);
    const program = services.program;
    const checker = program.getTypeChecker();
    const modules = moduleExports.get(program) ?? new Map<string, ts.Symbol[]>();
    moduleExports.set(program, modules);
    const toTs = (node: TSESTree.Node) => services.esTreeNodeToTSNodeMap.get(node);

    function original(symbol: ts.Symbol | undefined): ts.Symbol | undefined {
        return symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol;
    }

    function exported(module: string, name: string): ts.Symbol | undefined {
        let symbols = modules.get(module);
        if (symbols === undefined) {
            const resolved = ts.resolveModuleName(
                module,
                context.filename,
                program.getCompilerOptions(),
                ts.sys,
            ).resolvedModule;
            const source = resolved === undefined ? undefined : program.getSourceFile(resolved.resolvedFileName);
            const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
            symbols = symbol === undefined ? [] : checker.getExportsOfModule(symbol);
            modules.set(module, symbols);
        }
        return original(symbols.find((symbol) => symbol.name === name));
    }

    function symbol(node: TSESTree.Node): ts.Symbol | undefined {
        return original(checker.getSymbolAtLocation(toTs(node)));
    }

    function isSdk(node: TSESTree.Node, module: string, name: string): boolean {
        const expected = exported(module, name);
        return expected !== undefined && symbol(node) === expected;
    }

    function sourcePath(node: TSESTree.Node): string | undefined {
        const declaration = checker.getSymbolAtLocation(toTs(node))?.declarations?.[0];
        return declaration === undefined ? undefined : projectPath(context, declaration.getSourceFile().fileName);
    }

    function nativeMember(node: TSESTree.MemberExpression): boolean {
        const declaration = symbol(node.property)?.declarations;
        const sdkFrames = exported("@kumi/wow", "Frame")?.declarations?.[0]?.getSourceFile();
        return (
            declaration !== undefined &&
            declaration.length > 0 &&
            declaration.every(
                (item) =>
                    item.getSourceFile() === sdkFrames ||
                    normalizePath(item.getSourceFile().fileName).endsWith("/wow-api.d.ts"),
            )
        );
    }

    function containsRef(type: ts.Type, seen = new Set<ts.Type>()): boolean {
        if (seen.has(type)) return false;
        seen.add(type);
        if (type.isUnionOrIntersection()) return type.types.some((part) => containsRef(part, seen));
        for (const name of ["ReadonlyRef", "Ref", "SignalRef", "ComputedRef"]) {
            const expected = exported("@kumi/state", name);
            if (expected !== undefined && (type.aliasSymbol === expected || type.getSymbol() === expected)) return true;
        }
        const symbol = type.aliasSymbol ?? type.getSymbol();
        return (
            symbol?.declarations?.some((declaration) => {
                const path = normalizePath(declaration.getSourceFile().fileName);
                return (
                    path.endsWith("/src/reactivity.ts") &&
                    ["ReadonlyRef", "Ref", "SignalRef", "ComputedRef"].includes(symbol.name)
                );
            }) === true
        );
    }

    function initializer(node: TSESTree.Node): TSESTree.Node | undefined {
        const declaration = symbol(node)?.valueDeclaration;
        if (declaration === undefined) return;
        if (
            ts.isVariableDeclaration(declaration) &&
            declaration.initializer !== undefined &&
            ts.isVariableDeclarationList(declaration.parent) &&
            (declaration.parent.flags & ts.NodeFlags.Const) !== 0
        ) {
            let expression = declaration.initializer;
            while (
                ts.isAsExpression(expression) ||
                ts.isSatisfiesExpression(expression) ||
                ts.isParenthesizedExpression(expression)
            )
                expression = expression.expression;
            if (ts.isObjectLiteralExpression(expression)) {
                const stable = stableObjects.get(declaration);
                if (stable === false) return;
                if (stable === undefined) {
                    const bindingName = declaration.name;
                    const binding = checker.getSymbolAtLocation(bindingName);
                    let mutable = false;
                    function inspect(reference: ts.Node) {
                        if (mutable) return;
                        if (
                            ts.isIdentifier(reference) &&
                            reference !== bindingName &&
                            checker.getSymbolAtLocation(reference) === binding
                        ) {
                            let use: ts.Node = reference;
                            while (
                                ts.isPropertyAccessExpression(use.parent) ||
                                ts.isElementAccessExpression(use.parent)
                            )
                                use = use.parent;
                            const parent = use.parent;
                            const scheduler = exported("@kumi/core", "FrameScheduler");
                            const queue =
                                scheduler === undefined
                                    ? undefined
                                    : checker.getDeclaredTypeOfSymbol(scheduler).getProperty("queue");
                            const readonlyQueue =
                                ts.isCallExpression(parent) &&
                                parent.arguments[2] === use &&
                                ts.isPropertyAccessExpression(parent.expression) &&
                                queue !== undefined &&
                                original(checker.getSymbolAtLocation(parent.expression.name)) === queue;
                            if (
                                (ts.isBinaryExpression(parent) &&
                                    parent.left === use &&
                                    parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
                                    parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
                                ts.isDeleteExpression(parent) ||
                                ts.isPostfixUnaryExpression(parent) ||
                                ts.isPrefixUnaryExpression(parent) ||
                                (ts.isCallExpression(parent) && !readonlyQueue) ||
                                ts.isReturnStatement(parent) ||
                                ts.isShorthandPropertyAssignment(parent) ||
                                (ts.isVariableDeclaration(parent) && parent.initializer === use)
                            )
                                mutable = true;
                        }
                        ts.forEachChild(reference, inspect);
                    }
                    inspect(declaration.getSourceFile());
                    stableObjects.set(declaration, !mutable);
                    if (mutable) return;
                }
            }
            return services.tsNodeToESTreeNodeMap.get(declaration.initializer);
        }
        if (ts.isFunctionDeclaration(declaration)) return services.tsNodeToESTreeNodeMap.get(declaration);
    }

    function constant(node: TSESTree.Node, depth = 0): unknown {
        if (depth > 8) return;
        if (node.type === "Literal") return node.value;
        if (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression")
            return constant(node.expression, depth + 1);
        if (node.type === "Identifier") {
            const value = initializer(node);
            return value === undefined ? undefined : constant(value, depth + 1);
        }
        if (node.type === "UnaryExpression" && node.operator === "-") {
            const value = constant(node.argument, depth + 1);
            return typeof value === "number" ? -value : undefined;
        }
        if (node.type !== "ObjectExpression") return;
        const result: Record<string, unknown> = {};
        for (const property of node.properties) {
            if (property.type === "SpreadElement") {
                const value = constant(property.argument, depth + 1);
                if (typeof value !== "object" || value === null) return;
                Object.assign(result, value);
                continue;
            }
            if (property.computed || property.kind !== "init" || property.method) return;
            const name =
                property.key.type === "Identifier"
                    ? property.key.name
                    : property.key.type === "Literal"
                      ? property.key.value
                      : undefined;
            const value = constant(property.value, depth + 1);
            if (typeof name !== "string" || value === undefined) return;
            result[name] = value;
        }
        return result;
    }

    function constantField(node: TSESTree.Node, name: string, depth = 0): unknown {
        if (depth > 8) return;
        if (node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression")
            return constantField(node.expression, name, depth + 1);
        if (node.type === "Identifier") {
            const value = initializer(node);
            return value === undefined ? undefined : constantField(value, name, depth + 1);
        }
        if (node.type !== "ObjectExpression") return;
        let value: unknown = absentField;
        for (const property of node.properties) {
            if (property.type === "SpreadElement") {
                const spread = constantField(property.argument, name, depth + 1);
                if (spread !== absentField) value = spread;
            } else if (!property.computed && property.kind === "init") {
                const key =
                    property.key.type === "Identifier"
                        ? property.key.name
                        : property.key.type === "Literal"
                          ? property.key.value
                          : undefined;
                if (key === name) value = constant(property.value, depth + 1);
            } else if (property.computed) value = undefined;
        }
        return value;
    }

    return {
        checker,
        program,
        services,
        toTs,
        symbol,
        original,
        exported,
        isSdk,
        sourcePath,
        nativeMember,
        containsRef,
        initializer,
        constant,
        constantField,
        type: (node: TSESTree.Node) => checker.getTypeAtLocation(toTs(node)),
    };
}

export type Analysis = ReturnType<typeof analyze>;
