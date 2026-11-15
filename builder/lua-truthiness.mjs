// Compare JavaScript truthiness with Lua's treatment of 0 and "" using the
// narrowed types from the caller's TypeScript program.
export function lintLuaTruthiness(ts, source, checker, report) {
    const { NumberLike, StringLike, TypeParameter } = ts.TypeFlags;

    function primitiveFlags(type) {
        if (type.isUnionOrIntersection()) {
            return type.types.reduce((flags, part) => flags | primitiveFlags(part), 0);
        }
        if (type.flags & TypeParameter) {
            const constraint = checker.getBaseConstraintOfType(type);
            return constraint && constraint !== type ? primitiveFlags(constraint) : 0;
        }
        return type.flags & (NumberLike | StringLike);
    }

    function logicalOperator(node) {
        if (!ts.isBinaryExpression(node)) return;
        if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return "&&";
        if (node.operatorToken.kind === ts.SyntaxKind.BarBarToken) return "||";
    }

    function check(node, context) {
        while (ts.isParenthesizedExpression(node)) node = node.expression;
        const operator = logicalOperator(node);
        if (operator) {
            // The visitor checks the left operand on its own. This result use
            // additionally tests the right operand when short-circuiting allows it.
            check(node.right, operator + " right operand");
            return;
        }

        const type = checker.getTypeAtLocation(node);
        const flags = primitiveFlags(type);
        if (!flags) return;
        const category = flags & NumberLike
            ? flags & StringLike ? "number|string" : "number"
            : "string";
        const narrowedType = checker.typeToString(type, node);
        const message = "Lua truthiness in " + context + " for type " + narrowedType
            + ". Use an explicit comparison suited to the value type.";
        report(node, message, { category, context, narrowedType });
    }

    function visit(node) {
        if (ts.isTypeNode(node)) return;
        if (ts.isIfStatement(node)) check(node.expression, "if condition");
        if (ts.isWhileStatement(node)) check(node.expression, "while condition");
        if (ts.isDoStatement(node)) check(node.expression, "do-while condition");
        if (ts.isForStatement(node) && node.condition) check(node.condition, "for condition");
        if (ts.isConditionalExpression(node)) check(node.condition, "ternary condition");
        if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
            check(node.operand, "! operand");
        }
        const operator = logicalOperator(node);
        if (operator) check(node.left, operator + " left operand");
        ts.forEachChild(node, visit);
    }

    visit(source);
}
