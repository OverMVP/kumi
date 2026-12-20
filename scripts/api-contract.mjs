import { createHash } from "node:crypto";
import ts from "typescript";

const hash = text => createHash("sha256").update(text).digest("hex").slice(0, 20);
const flags = ts.NodeBuilderFlags.NoTruncation | ts.NodeBuilderFlags.UseStructuralFallback;

// Property declaration order is irrelevant. Call signatures and overloads must retain their order.
function canonicalMembers(node) {
    if (!node.members.every(member => ts.isPropertySignature(member) || ts.isMethodSignature(member))) return node;
    const members = [...node.members].sort((a, b) => {
        const left = a.name.getText(), right = b.name.getText();
        return left < right ? -1 : left > right ? 1 : 0;
    });
    if (ts.isTypeLiteralNode(node)) return ts.factory.updateTypeLiteralNode(node, members);
    return ts.factory.updateInterfaceDeclaration(node, node.modifiers, node.name, node.typeParameters, node.heritageClauses, members);
}

export function contractDigests(program) {
    const checker = program.getTypeChecker();
    const root = program.getCurrentDirectory().replaceAll("\\", "/") + "/";
    const cache = new Map();
    const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
    const target = symbol => symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;

    function describe(symbol) {
        const cached = cache.get(symbol);
        if (cached) return cached;
        const edges = new Set();
        const parts = [];
        const node = symbol.valueDeclaration ?? symbol.declarations?.[0];
        if (!node) throw new Error("Unresolved declaration " + symbol.name);

        function visit(ref) {
            if (ts.isIdentifier(ref)) {
                const original = !ref.parent || ref.pos < 0 ? ref.symbol : checker.getSymbolAtLocation(ref);
                if (!original) return;
                const linked = target(original);
                const source = linked.declarations?.[0]?.getSourceFile();
                if (linked !== symbol && source && !program.isSourceFileDefaultLibrary(source)
                    && !program.isSourceFileFromExternalLibrary(source)
                    && linked.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Class
                        | ts.SymbolFlags.Enum | ts.SymbolFlags.Function | ts.SymbolFlags.Variable)
                    && !ts.isParameter(linked.declarations[0])) edges.add(linked);
                return;
            }
            ts.forEachChild(ref, visit);
        }

        function append(declaration) {
            if (!declaration) return;
            visit(declaration);
            const canonical = ts.isInterfaceDeclaration(declaration) || ts.isTypeLiteralNode(declaration)
                ? canonicalMembers(declaration) : declaration;
            parts.push(printer.printNode(ts.EmitHint.Unspecified, canonical, declaration.getSourceFile()));
        }

        // Include inferred value signatures, including references in a component namespace.
        function signature(name) {
            const type = name === undefined ? checker.getTypeOfSymbolAtLocation(symbol, node) : checker.getTypeAtLocation(name);
            const ref = checker.typeToTypeNode(type, node, flags);
            if (!ref) throw new Error("No public signature for " + symbol.name);
            visit(ref);
            parts.push(checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.WriteArrowStyleSignature));
        }

        if (symbol.flags & ts.SymbolFlags.Value) signature();
        for (const declaration of symbol.declarations ?? []) {
            if (ts.isTypeAliasDeclaration(declaration)) {
                for (const param of declaration.typeParameters ?? []) append(param);
                append(declaration.type);
            } else if (ts.isInterfaceDeclaration(declaration) || ts.isEnumDeclaration(declaration)) {
                append(declaration);
            } else if (ts.isClassDeclaration(declaration)) {
                for (const param of declaration.typeParameters ?? []) append(param);
                for (const clause of declaration.heritageClauses ?? []) append(clause);
                for (const member of declaration.members) {
                    const modifiers = ts.getCombinedModifierFlags(member);
                    if (modifiers & ts.ModifierFlags.Private || member.name && ts.isPrivateIdentifier(member.name)) continue;
                    if (ts.isClassStaticBlockDeclaration(member)) continue;
                    parts.push(String(modifiers), member.name?.getText() ?? "", member.questionToken ? "?" : "");
                    if (member.name) signature(member.name);
                    if (ts.isConstructorDeclaration(member)) {
                        for (const parameter of member.parameters) {
                            parts.push(String(ts.getCombinedModifierFlags(parameter)), parameter.initializer ? "optional" : "");
                            append(parameter.type);
                        }
                    }
                }
            }
        }
        // TypeScript names source-file namespaces with their absolute checkout path.
        const name = symbol.name.replaceAll(root, "./");
        const text = parts.join("\n").replaceAll("\\\\", "/").replaceAll(root, "./");
        const item = { edges, digest: name + "=" + hash(text) };
        cache.set(symbol, item);
        return item;
    }

    return symbol => {
        // Traverse each declaration once per public root, including recursive types.
        const reachable = new Set([target(symbol)]);
        const contracts = [];
        for (const current of reachable) {
            const { edges, digest } = describe(current);
            contracts.push(digest);
            for (const neighbor of edges) reachable.add(neighbor);
        }
        return hash(contracts.sort().join("\n"));
    };
}
