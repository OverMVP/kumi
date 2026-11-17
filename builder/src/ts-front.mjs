import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(resolve("package.json"));
const ts = require("typescript");
const source = process.argv[1];
const program = ts.createProgram([source], {
    strict: true, noEmit: true, target: ts.ScriptTarget.ES2020, types: [],
});
const checker = program.getTypeChecker();
const file = program.getSourceFile(source);
const errors = ts.getPreEmitDiagnostics(program);
if (errors.length) {
    console.error(ts.formatDiagnosticsWithColorAndContext(errors, {
        getCurrentDirectory: ts.sys.getCurrentDirectory, getCanonicalFileName: name => name, getNewLine: () => "\n",
    }));
    process.exit(1);
}

const { SyntaxKind: K, TypeFlags: T } = ts;
const records = ["kumi-ts-1"];
const emit = (...parts) => records.push(parts.join("\t"));
const text = value => Buffer.from(value, "utf8").toString("hex");

function unsupported(node, message = `${K[node.kind]} is outside the supported subset`) {
    const position = file.getLineAndCharacterOfPosition(node.getStart(file));
    console.error(`${source}:${position.line + 1}:${position.character + 1}: ${message}`);
    process.exit(1);
}

function name(node) {
    if (!ts.isIdentifier(node) || !/^[A-Za-z_][A-Za-z_0-9]*$/.test(node.text)) unsupported(node, "Expected an ASCII identifier");
    return node.text;
}

function condition(node) {
    const type = checker.getTypeAtLocation(node);
    const alternatives = type.isUnion() ? type.types : [type];
    if (!alternatives.every(value => value.flags & (T.BooleanLike | T.Undefined | T.Null) || value.getCallSignatures().length > 0)) {
        unsupported(node, "Use an explicit comparison in a condition");
    }
    expression(node);
}

function body(node) {
    const statements = ts.isBlock(node) ? node.statements : [node];
    emit("block", statements.length);
    for (const entry of statements) statement(entry);
}

function parameters(nodes) {
    return nodes.filter(param => !(ts.isIdentifier(param.name) && param.name.text === "this")).map(param => {
        if (param.initializer || param.dotDotDotToken) unsupported(param, "Default and rest parameters require lowering");
        return name(param.name);
    });
}

function expression(node) {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return expression(node.expression);
    if (node.kind === K.TrueKeyword || node.kind === K.FalseKeyword) {
        return emit("literal", node.kind === K.TrueKeyword ? "true" : "false");
    }
    if (ts.isNumericLiteral(node)) return emit("number", Number(node.text));
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return emit("string", text(node.text));
    if (ts.isIdentifier(node)) {
        if (node.text === "undefined" && !checker.getSymbolAtLocation(node)?.declarations?.some(d => d.getSourceFile() === file)) {
            return emit("literal", "nil");
        }
        const declarations = checker.getSymbolAtLocation(node)?.declarations ?? [];
        if (!declarations.some(declaration => declaration.getSourceFile() === file)) unsupported(node, "Global values require an explicit import");
        return emit("ref", name(node));
    }
    if (ts.isPropertyAccessExpression(node) && !node.questionDotToken) {
        emit("property", text(name(node.name)));
        return expression(node.expression);
    }
    if (ts.isCallExpression(node) && !node.questionDotToken) {
        if (!ts.isIdentifier(node.expression)) unsupported(node, "Only direct calls are supported");
        emit("call", node.arguments.length);
        expression(node.expression);
        for (const argument of node.arguments) expression(argument);
        return;
    }
    if (ts.isObjectLiteralExpression(node)) {
        emit("object", node.properties.length);
        for (const property of node.properties) {
            if (ts.isShorthandPropertyAssignment(property) && !property.objectAssignmentInitializer) {
                emit("field", text(name(property.name)));
                emit("ref", name(property.name));
            } else if (ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
                emit("field", text(property.name.text));
                expression(property.initializer);
            } else unsupported(property);
        }
        return;
    }
    if (ts.isArrowFunction(node)) {
        emit("arrow", ...parameters(node.parameters));
        if (ts.isBlock(node.body)) body(node.body);
        else {
            emit("block", 1);
            emit("return");
            expression(node.body);
        }
        return;
    }
    if (ts.isConditionalExpression(node)) {
        emit("select");
        condition(node.condition);
        expression(node.whenTrue);
        expression(node.whenFalse);
        return;
    }
    if (ts.isBinaryExpression(node) && [K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken].includes(node.operatorToken.kind)) {
        emit("binary", node.operatorToken.kind === K.EqualsEqualsEqualsToken ? "==" : "~=");
        expression(node.left);
        expression(node.right);
        return;
    }
    unsupported(node);
}

function statement(node) {
    if (ts.isReturnStatement(node)) {
        emit("return");
        return node.expression ? expression(node.expression) : emit("literal", "nil");
    }
    if (ts.isIfStatement(node)) {
        emit("if", node.elseStatement ? 1 : 0);
        condition(node.expression);
        body(node.thenStatement);
        if (node.elseStatement) body(node.elseStatement);
        return;
    }
    if (ts.isExpressionStatement(node) && ts.isBinaryExpression(node.expression) && node.expression.operatorToken.kind === K.EqualsToken) {
        emit("assign", name(node.expression.left));
        return expression(node.expression.right);
    }
    unsupported(node);
}

for (const node of file.statements) {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) continue;
    if (!ts.isFunctionDeclaration(node)) unsupported(node, "This backend currently accepts modules of functions and types");
    if (!node.body) continue;
    if (node.modifiers?.some(modifier => modifier.kind !== K.ExportKeyword)) unsupported(node);
    emit("function", node.modifiers?.some(modifier => modifier.kind === K.ExportKeyword) ? 1 : 0,
        name(node.name), ...parameters(node.parameters));
    body(node.body);
}
emit("end");
process.stdout.write(records.join("\n") + "\n");
