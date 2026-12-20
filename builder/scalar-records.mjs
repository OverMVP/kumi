import { recordSpreads } from "./record-spreads.mjs";

const cache = new WeakMap();

// Replace block-local records, never their observable identities. Keep at most
// one snapshot in the record's own Lua local. No new locals or captured values.
export function scalarRecords(ts, checker, file) {
    const cached = cache.get(file);
    if (cached && cached.checker === checker) return cached;
    const plan = { checker, reads: new WeakMap(), snapshots: new WeakMap(), objects: new WeakSet(), omitted: new WeakSet() };
    cache.set(file, plan);
    if (!checker || !file.text.includes("const")) return plan;
    const spreads = recordSpreads(ts, checker, file);
    const candidates = new Map(), names = new Set(), written = new Set();

    function collect(node) {
        if (ts.isTypeNode(node)) return;
        if (ts.isVariableStatement(node) && ts.isBlock(node.parent) && !node.modifiers?.length
            && node.declarationList.flags & ts.NodeFlags.Const && node.declarationList.declarations.length === 1
            && !spreads.elided.has(node)) {
            const decl = node.declarationList.declarations[0];
            let literal = decl.initializer;
            while (literal && (ts.isParenthesizedExpression(literal) || ts.isAsExpression(literal)
                || ts.isSatisfiesExpression(literal))) literal = literal.expression;
            if (literal && ts.isObjectLiteralExpression(literal) && ts.isIdentifier(decl.name)) {
                names.add(decl.name.text);
                candidates.set(decl, { literal, statement: node, reads: [] });
            }
        }
        ts.forEachChild(node, collect);
    }
    collect(file);
    if (!candidates.size) return plan;

    function symbolOf(node) {
        return ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
            ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    }

    function readOnly(node, statement) {
        const access = node.parent;
        if (!ts.isPropertyAccessExpression(access) || access.expression !== node || access.questionDotToken
            || !ts.isIdentifier(access.name) || ts.isWriteAccess(access) || ts.isDeleteExpression(access.parent)) return false;
        // A method call can observe its receiver. Also reject wrappers around
        // the callee and destructuring writes, even through a type assertion.
        let ref = access;
        while (ts.isParenthesizedExpression(ref.parent) || ts.isAsExpression(ref.parent)
            || ts.isNonNullExpression(ref.parent) || ts.isSatisfiesExpression(ref.parent)) ref = ref.parent;
        const parent = ref.parent;
        if (ts.isWriteAccess(ref) || ts.isDeleteExpression(parent)
            || (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === ref
            || ts.isTaggedTemplateExpression(parent)) return false;
        for (let part = ref; part !== statement.parent; part = part.parent) {
            if (!part || ts.isFunctionLike(part) || ts.isClassLike(part)) return false;
        }
        return node.pos >= statement.end;
    }

    function index(node) {
        if (ts.isTypeNode(node)) return;
        if (ts.isIdentifier(node)) {
            const write = ts.isWriteAccess(node);
            if (write || names.has(node.text)) {
                const decl = symbolOf(node)?.valueDeclaration;
                if (write && decl) written.add(decl);
                const candidate = candidates.get(decl);
                if (candidate && node !== decl.name) {
                    if (readOnly(node, candidate.statement)) candidate.reads.push(node.parent);
                    else candidates.delete(decl);
                }
            }
        }
        ts.forEachChild(node, index);
    }
    index(file);

    function stable(value) {
        if (ts.isNumericLiteral(value) || ts.isStringLiteral(value)
            || value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword) return true;
        if (!ts.isIdentifier(value)) return false;
        const decl = symbolOf(value)?.valueDeclaration;
        if (!decl?.name || decl.getSourceFile() !== file || !ts.isIdentifier(decl.name) || written.has(decl)) return false;
        if (ts.isParameter(decl)) return !decl.dotDotDotToken;
        return ts.isVariableDeclaration(decl) && decl.initializer && decl.end <= value.pos
            && ts.isVariableDeclarationList(decl.parent) && (decl.parent.flags & ts.NodeFlags.Const);
    }

    function consider(decl, { statement, literal, reads }) {
        if (!reads.length) return;
        const fields = new Map();
        let snapshot;
        for (const field of spreads.expanded.get(literal) ?? literal.properties) {
            if (field.spreadSource) {
                fields.set(field.key, field);
                continue;
            }
            if ((!ts.isPropertyAssignment(field) && !ts.isShorthandPropertyAssignment(field))
                || (!ts.isIdentifier(field.name) && !ts.isStringLiteral(field.name))
                || field.name.text === "__proto__" || fields.has(field.name.text)) return;
            const value = ts.isShorthandPropertyAssignment(field) ? field.name : field.initializer;
            if (stable(value)) fields.set(field.name.text, { value });
            else {
                if (snapshot) return;
                snapshot = value;
                fields.set(field.name.text, { slot: decl.name });
            }
        }
        if (reads.some(access => !fields.has(access.name.text))) return;
        for (const access of reads) plan.reads.set(access, fields.get(access.name.text));
        plan.objects.add(literal);
        if (snapshot) plan.snapshots.set(decl, snapshot);
        else plan.omitted.add(statement);
    }
    for (const [decl, candidate] of candidates) consider(decl, candidate);
    return plan;
}
