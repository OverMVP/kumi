import { isCanonicalValue, isStoreSignal, storeSource } from "./jsx-bindings.mjs";

// TypeScript allows Object.assign to write readonly properties. Check the
// actual target rather than all objects with a property named "value".
export function storeWriteIssue(ts, program, call) {
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "assign"
        || !ts.isIdentifier(callee.expression) || callee.expression.text !== "Object"
        || call.arguments.length < 2) return;
    const checker = program.getTypeChecker();
    const declaration = checker.getResolvedSignature(call)?.getDeclaration();
    if (!declaration || !ts.isInterfaceDeclaration(declaration.parent)
        || declaration.parent.name.text !== "ObjectConstructor"
        || !program.isSourceFileDefaultLibrary(declaration.getSourceFile())) return;
    const [target, ...sources] = call.arguments;
    const type = checker.getTypeAtLocation(target);
    const store = storeSource(ts, checker, type, target);
    const isReadonlyRef = !store && isCanonicalValue(ts, checker, type)
        && type.getProperty("value")?.declarations?.some(d => d.parent.name.text === "ReadonlyRef");
    if (!store && !isReadonlyRef) return;
    for (const source of sources) {
        const input = checker.getTypeAtLocation(source);
        for (const part of input.isUnion() ? input.types : [input]) {
            if (part.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) || part.getStringIndexType()) {
                return "Object.assign cannot verify these keys. Use a typed store patch or action.";
            }
            for (const key of part.getProperties()) {
                if (isReadonlyRef && key.name === "value") return "Cannot assign to a read-only Kumi ref.";
                const field = store?.getProperty(key.name);
                if (!field) continue;
                const cell = checker.getTypeOfSymbolAtLocation(field, target);
                if (!isStoreSignal(ts, cell)) {
                    return "Cannot assign to read-only store field " + key.name + ". Use a store action.";
                }
            }
        }
    }
}
