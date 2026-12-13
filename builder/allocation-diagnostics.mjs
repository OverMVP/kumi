function outerExpression(ts, node) {
    let enclosing = node;
    while (ts.isAsExpression(enclosing.parent) || ts.isParenthesizedExpression(enclosing.parent)
        || ts.isSatisfiesExpression(enclosing.parent) || ts.isNonNullExpression(enclosing.parent)) enclosing = enclosing.parent;
    return enclosing;
}

export function directRestUse(ts, program, spread, parameter) {
    const checker = program.getTypeChecker();
    const owner = parameter.parent;
    if (owner.parameters.some(param => param.initializer)) return false;
    let argument = spread;
    for (let call = argument.parent; ts.isCallExpression(call); call = argument.parent) {
        let callee = call.expression;
        while (ts.isNonNullExpression(callee)) callee = callee.expression;
        if (call.flags & ts.NodeFlags.OptionalChain || ts.isElementAccessExpression(callee)) return false;
        const declaration = checker.getResolvedSignature(call)?.getDeclaration();
        if (!declaration || program.isSourceFileDefaultLibrary(declaration.getSourceFile())) return false;
        if (!call.arguments.includes(argument)) return false;
        if (ts.isSpreadElement(argument) && call.arguments.at(-1) !== argument) return false;
        if (call.arguments.some(other => other !== spread && ts.isSpreadElement(other))) return false;
        argument = outerExpression(ts, call);
    }
    if (ts.isArrowFunction(owner) && argument === owner.body) return true;
    // Lua varargs belong to the enclosing function. Only cross statements emitted
    // inline, never a callback, try/catch (pcall) or an expression lowered to an IIFE.
    let statement = argument.parent;
    if (ts.isVariableDeclaration(statement) && statement.initializer === argument
        && ts.isVariableDeclarationList(statement.parent) && ts.isVariableStatement(statement.parent.parent)) {
        statement = statement.parent.parent;
    } else if (!ts.isReturnStatement(statement) && !ts.isExpressionStatement(statement)) return false;
    for (let block = statement.parent; block; block = block.parent) {
        if (block === owner.body) return true;
        if (!ts.isBlock(block) && !ts.isIfStatement(block) && !ts.isIterationStatement(block, false)) return false;
    }
    return false;
}

// ESLint has no lowering records. Follow the same forwarding conditions using the parameter symbol.
function packsRest(ts, program, param) {
    const checker = program.getTypeChecker();
    const symbol = checker.getSymbolAtLocation(param.name);
    if (!symbol) return true;
    let forwarded = false;
    function packed(node) {
        if (ts.isTypeNode(node)) return false;
        if (ts.isIdentifier(node) && checker.getSymbolAtLocation(node) === symbol) {
            const spread = outerExpression(ts, node).parent;
            if (!ts.isSpreadElement(spread) || !directRestUse(ts, program, spread, param)) return true;
            forwarded = true;
        }
        return ts.forEachChild(node, packed);
    }
    return packed(param.parent.body) || !forwarded;
}

const arrays = new Set(["map", "filter", "slice", "concat", "flat", "flatMap", "splice"]);
const objects = new Set(["keys", "entries", "values", "fromEntries"]);

function collectionCall(ts, program, node) {
    const signature = program.getTypeChecker().getResolvedSignature(node)?.getDeclaration();
    if (!signature || !program.isSourceFileDefaultLibrary(signature.getSourceFile())) return;
    const owner = signature.parent.name?.text;
    const method = signature.name?.text;
    if ((owner === "Array" || owner === "ReadonlyArray") && arrays.has(method)) return "Array." + method;
    if (owner === "ObjectConstructor" && objects.has(method)) return "Object." + method;
    if (owner === "ArrayConstructor" && (method === "from" || method === "of")) return "Array." + method;
}

/** Intraprocedural diagnostics. Do not infer heap behaviour from a user function's spelling. */
export function allocationDiagnostics(ts, program, source, packed = param => packsRest(ts, program, param)) {
    const issues = [];
    if (!source.text.includes("@noalloc") && !source.text.includes("@hot")) return issues;
    function inspect(owner, strict) {
        function report(node, code, reason) {
            issues.push({ node, strict, message: `KUMI-LUA${code} ${strict ? "@noalloc" : "@hot"}: ${reason}` });
        }
        function visit(node) {
            if (ts.isTypeNode(node)) return;
            if (ts.isFunctionLike(node)) {
                if (node.body) report(node, "003", "A nested function creates a Lua closure. Move stable callbacks outside the hot path.");
                return;
            }
            if (ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node)) {
                const entries = ts.isArrayLiteralExpression(node) ? node.elements : node.properties;
                const spread = entries.find(entry => ts.isSpreadElement(entry) || ts.isSpreadAssignment(entry));
                if (spread) report(spread, "002", "A spread copies a collection into a new Lua table.");
                else report(node, "001", "A literal creates a Lua table. Consider reusing owned storage.");
            } else if (ts.isNewExpression(node)) {
                report(node, "001", "Construction creates a new Lua object.");
            } else if (ts.isBindingElement(node) && node.dotDotDotToken) {
                report(node, "002", "Rest destructuring copies the remaining values.");
            } else if (ts.isCallExpression(node)) {
                const method = collectionCall(ts, program, node);
                if (method) report(node, "004", method + " materializes a collection.");
            }
            ts.forEachChild(node, visit);
        }
        for (const param of owner.parameters) {
            if (param.dotDotDotToken && packed(param)) report(param, "005", "Rest arguments require a temporary Lua table.");
            visit(param);
        }
        visit(owner.body);
    }
    function find(node) {
        if (ts.isFunctionLike(node) && node.body) {
            const tags = ts.getJSDocTags(node);
            const strict = tags.some(tag => tag.tagName.text === "noalloc");
            if (strict || tags.some(tag => tag.tagName.text === "hot")) inspect(node, strict);
        }
        ts.forEachChild(node, find);
    }
    find(source);
    return issues;
}
