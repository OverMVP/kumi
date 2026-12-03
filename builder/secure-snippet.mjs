const eventParameters = new Map([
    ["OnClick", ["self", "button", "down", "control"]],
    ["PostClick", ["self", "message", "button", "down", "control"]],
    ["OnEnter", ["self", "control"]],
    ["OnLeave", ["self", "control"]],
    ["OnShow", ["self", "control"]],
    ["OnHide", ["self", "control"]],
    ["state", ["self", "stateid", "newstate", "control"]],
    ["childUpdate", ["self", "scriptid", "message", "control"]],
]);

const handleMethods = new Set([
    "GetFrameRef", "GetAttribute", "SetAttribute", "Show", "Hide", "IsShown", "IsUnderMouse", "GetName", "GetParent", "Raise",
    "SetBindingClick", "SetBinding", "ClearBindings", "SetHeight", "ClearAllPoints", "SetPoint", "ChildUpdate",
]);
const globalFunctions = new Set(["format", "newtable"]);
const libraryFunctions = new Map([
    ["string", new Set(["byte", "char", "find", "format", "gsub", "len", "lower", "match", "sub", "upper"])],
    ["math", new Set(["abs", "ceil", "floor", "max", "min", "sqrt"])],
]);

function luaString(text) {
    const escaped = text.replace(/["\\\x00-\x1f\x7f]/g, char => {
        if (char === '"' || char === "\\") return "\\" + char;
        return "\\" + String(char.charCodeAt(0)).padStart(3, "0");
    });
    return '"' + escaped + '"';
}

export function transformSecureSnippets(ts, path, source, { program, isMarkerSymbol }) {
    if (!/\.tsx?$/.test(path) || path.endsWith(".d.ts") || !source.includes("secureSnippet")) return;
    const file = program.getSourceFile(path);
    if (!file || file.text !== source) return;
    const checker = program.getTypeChecker();
    const edits = [];

    function error(node, reason) {
        const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
        throw new Error(`${path}:${line + 1}:${character + 1}: ${reason}`);
    }

    function isMarker(node) {
        if (!ts.isIdentifier(node)) return false;
        const symbol = checker.getSymbolAtLocation(node);
        const declaration = symbol?.declarations?.find(ts.isImportSpecifier);
        if (!declaration || declaration.isTypeOnly) return false;
        const clause = declaration.parent.parent;
        if (isMarkerSymbol) return !clause.isTypeOnly && isMarkerSymbol(checker.getAliasedSymbol(symbol));
        return !clause.isTypeOnly && clause.parent.moduleSpecifier.text === "@kumi/wow"
            && (declaration.propertyName ?? declaration.name).text === "secureSnippet";
    }

    function properties(node) {
        if (!ts.isObjectLiteralExpression(node)) error(node, "secureSnippet requires inline options and refs");
        return node.properties.map(property => {
            if ((!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
                || (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name))) {
                error(property, "secureSnippet option names must be static");
            }
            return [property.name.text, property.initializer ?? property.name];
        });
    }

    function options(node) {
        let event = "OnClick";
        const refs = new Set();
        if (!node) return { event, refs };
        const seen = new Set();
        for (const [key, value] of properties(node)) {
            if (seen.has(key)) error(value, `Repeated secureSnippet option ${key}`);
            seen.add(key);
            if (key === "event") {
                if (!ts.isStringLiteral(value) || !eventParameters.has(value.text)) error(value, "Expected a supported secure event literal");
                event = value.text;
            } else if (key === "refs") {
                for (const [name, target] of properties(value)) {
                    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name) || /^(?:kumi-secure-|frameref-)/.test(name) || refs.has(name)) {
                        error(target, "Expected a unique secure frame reference name");
                    }
                    refs.add(name);
                }
            } else error(value, `Unknown secureSnippet option ${key}`);
        }
        return { event, refs };
    }

    function visit(node) {
        if (ts.isCallExpression(node) && isMarker(node.expression)) {
            const [body, config] = node.arguments;
            if (!body || !ts.isArrowFunction(body) || node.arguments.length > 2 || body.modifiers?.length) {
                error(node, "Pass a synchronous inline arrow to secureSnippet");
            }
            const { event, refs } = options(config);
            const lua = compileBody(ts, checker, body, event, refs, error);
            const original = source.slice(body.getStart(file), body.end);
            const lines = original.match(/\r\n|\n|\r/g) ?? [];
            edits.push([body.getStart(file), body.end, `${JSON.stringify(lua)} as never${lines.join("")}`]);
            return;
        }
        if (ts.isIdentifier(node) && !ts.isImportSpecifier(node.parent) && isMarker(node)) {
            error(node, "Use secureSnippet as a direct call");
        }
        ts.forEachChild(node, visit);
    }

    visit(file);
    if (edits.length === 0) return;
    const diagnostics = [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)];
    const invalid = diagnostics.find(diagnostic => diagnostic.category === ts.DiagnosticCategory.Error);
    if (invalid) {
        const { line, character } = file.getLineAndCharacterOfPosition(invalid.start ?? 0);
        const reason = ts.flattenDiagnosticMessageText(invalid.messageText, "\n");
        throw new Error(`${path}:${line + 1}:${character + 1}: ${reason}`);
    }
    for (const [start, end, replacement] of edits.reverse()) source = source.slice(0, start) + replacement + source.slice(end);
    return source;
}

function compileBody(ts, checker, arrow, event, refs, error) {
    const kind = ts.SyntaxKind;
    const parameters = eventParameters.get(event);
    const locals = new Map();
    let nextLocal = 0;

    function define(name, lua, writable) {
        if (!ts.isIdentifier(name)) error(name, "Secure locals and parameters require simple names");
        locals.set(checker.getSymbolAtLocation(name), { lua, writable });
    }

    function lookup(node) {
        return ts.isIdentifier(node) ? locals.get(checker.getSymbolAtLocation(node)) : undefined;
    }

    function isGlobal(node) {
        if (!ts.isIdentifier(node) || lookup(node)) return false;
        const declarations = checker.getSymbolAtLocation(node)?.declarations ?? [];
        return declarations.length > 0 && declarations.every(declaration => declaration.getSourceFile().isDeclarationFile
            || (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient) !== 0);
    }

    arrow.parameters.forEach(({ name, initializer, dotDotDotToken }, index) => {
        if (initializer || dotDotDotToken || !parameters[index]) error(name, `Unexpected parameter for ${event}`);
        define(name, parameters[index], false);
    });

    function hasType(node, flags) {
        const type = checker.getTypeAtLocation(node);
        return type.isUnion() ? type.types.every(part => (part.flags & flags) !== 0) : (type.flags & flags) !== 0;
    }

    function condition(node) {
        if (!hasType(node, ts.TypeFlags.BooleanLike)) error(node, "Secure conditions must be boolean");
        return expression(node);
    }

    function number(node) {
        if (!hasType(node, ts.TypeFlags.NumberLike)) error(node, "Secure arithmetic requires numbers");
        return expression(node);
    }

    function call(node) {
        const callee = node.expression;
        if (node.questionDotToken || (ts.isPropertyAccessExpression(callee) && callee.questionDotToken)) {
            error(node, "Optional calls are unsupported in a secure snippet");
        }
        let name;
        if (ts.isIdentifier(callee) && globalFunctions.has(callee.text) && isGlobal(callee)) name = callee.text;
        else if (ts.isPropertyAccessExpression(callee)) {
            const receiver = callee.expression;
            const method = callee.name.text;
            if (ts.isIdentifier(receiver) && libraryFunctions.get(receiver.text)?.has(method) && isGlobal(receiver)) {
                name = `${receiver.text}.${method}`;
            } else if (handleMethods.has(method)) {
                const [key] = node.arguments;
                if (method === "GetFrameRef" && (!key || !ts.isStringLiteral(key) || !refs.has(key.text))) {
                    error(key ?? node, "GetFrameRef requires a literal key declared in refs");
                }
                if (method === "GetFrameRef" && lookup(receiver)?.lua !== "control"
                    && !(event === "state" && lookup(receiver)?.lua === "self")) {
                    error(receiver, "Read declared frame references through the control parameter");
                }
                if (method === "SetAttribute" && key && ts.isStringLiteral(key) && /^(?:_|kumi-secure-|frameref-)/.test(key.text)) {
                    error(key, "Secure handlers cannot replace scripts, their markers or frame references");
                }
                name = `${expression(receiver)}:${method}`;
            }
        }
        if (!name) error(callee, "Expected an allowed restricted function or frame handle method");
        return `${name}(${node.arguments.map(expression).join(", ")})`;
    }

    function binary(node) {
        const { left, right } = node;
        const operator = node.operatorToken.kind;
        if (operator === kind.EqualsEqualsEqualsToken || operator === kind.ExclamationEqualsEqualsToken) {
            const op = operator === kind.EqualsEqualsEqualsToken ? "==" : "~=";
            if (ts.isTypeOfExpression(left) || ts.isTypeOfExpression(right)) {
                const [test, literal] = ts.isTypeOfExpression(left) ? [left, right] : [right, left];
                if (!ts.isStringLiteral(literal) || !["number", "string", "boolean", "undefined"].includes(literal.text)) {
                    error(literal, "Use typeof with number, string, boolean or undefined in a secure snippet");
                }
                return `(type(${expression(test.expression)}) ${op} ${luaString(literal.text === "undefined" ? "nil" : literal.text)})`;
            }
            return `(${expression(left)} ${op} ${expression(right)})`;
        }
        if (operator === kind.AmpersandAmpersandToken || operator === kind.BarBarToken) {
            return `(${condition(left)} ${operator === kind.AmpersandAmpersandToken ? "and" : "or"} ${condition(right)})`;
        }
        if (operator === kind.PlusToken && (hasType(left, ts.TypeFlags.StringLike) || hasType(right, ts.TypeFlags.StringLike))) {
            const flags = ts.TypeFlags.NumberLike | ts.TypeFlags.StringLike;
            if (!hasType(left, flags) || !hasType(right, flags)) error(node, "Secure concatenation accepts only strings and numbers");
            return `(${expression(left)} .. ${expression(right)})`;
        }
        const numeric = [kind.PlusToken, kind.MinusToken, kind.AsteriskToken, kind.SlashToken, kind.LessThanToken,
            kind.LessThanEqualsToken, kind.GreaterThanToken, kind.GreaterThanEqualsToken];
        if (!numeric.includes(operator)) error(node.operatorToken, "Unsupported secure operator");
        return `(${number(left)} ${node.operatorToken.getText()} ${number(right)})`;
    }

    function expression(node) {
        if (ts.isIdentifier(node)) {
            const local = lookup(node);
            if (local) return local.lua;
            if (node.text === "undefined" && !checker.getSymbolAtLocation(node)?.declarations?.length) return "nil";
            error(node, `Secure snippet cannot capture ${node.text}`);
        }
        if (ts.isStringLiteralLike(node)) return luaString(node.text);
        if (ts.isNumericLiteral(node)) {
            const value = Number(node.text);
            if (!Number.isFinite(value)) error(node, "Secure number literals must be finite");
            return String(value);
        }
        if (node.kind === kind.TrueKeyword) return "true";
        if (node.kind === kind.FalseKeyword) return "false";
        if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return expression(node.expression);
        if (ts.isPrefixUnaryExpression(node) && node.operator === kind.ExclamationToken) return `(not ${condition(node.operand)})`;
        if (ts.isPrefixUnaryExpression(node) && node.operator === kind.MinusToken) return `(-${number(node.operand)})`;
        if (ts.isBinaryExpression(node)) return binary(node);
        if (ts.isCallExpression(node)) return call(node);
        error(node, `Unsupported secure expression ${kind[node.kind]}`);
    }

    function declarations(list) {
        const writable = (list.flags & ts.NodeFlags.Let) !== 0;
        if (!writable && (list.flags & ts.NodeFlags.Const) === 0) error(list, "Declare secure locals with let or const");
        return list.declarations.map(declaration => {
            const value = declaration.initializer ? expression(declaration.initializer) : "nil";
            const lua = `local${++nextLocal}_${declaration.name.getText()}`;
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(lua)) error(declaration.name, "Use an ASCII identifier for a secure local");
            define(declaration.name, lua, writable);
            return `local ${lua} = ${value}`;
        }).join("\n");
    }

    function change(node) {
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === kind.EqualsToken) {
            const receiver = lookup(node.left);
            if (!receiver?.writable) error(node.left, "Secure assignments require a mutable local");
            return `${receiver.lua} = ${expression(node.right)}`;
        }
        if (ts.isPostfixUnaryExpression(node)) {
            const receiver = lookup(node.operand);
            if (!receiver?.writable) error(node.operand, "Secure increments require a mutable local");
            return `${receiver.lua} = ${number(node.operand)} ${node.operator === kind.PlusPlusToken ? "+" : "-"} 1`;
        }
        if (ts.isCallExpression(node)) return call(node);
        error(node, "Expected a restricted call or local assignment");
    }

    function returns(node) {
        if (!node) return "return";
        if (ts.isArrayLiteralExpression(node)) {
            if (event !== "OnClick" || node.elements.length !== 2) error(node, "Only OnClick handlers can return a pair");
            return `return ${node.elements.map(expression).join(", ")}`;
        }
        if (event === "state" || event === "childUpdate" || event === "PostClick") error(node, `${event} handlers do not return a value`);
        return `return ${expression(node)}`;
    }

    function indent(text) {
        return text.split("\n").map(line => line ? "    " + line : "").join("\n");
    }

    function branch(node) {
        if (!ts.isBlock(node)) return statement(node);
        return node.statements.map((value, index) => {
            if (index > 0 && ts.isReturnStatement(node.statements[index - 1])) error(value, "Move the statement before the secure return");
            return statement(value);
        }).join("\n");
    }

    function statement(node) {
        if (ts.isVariableStatement(node)) return declarations(node.declarationList);
        if (ts.isExpressionStatement(node)) return change(node.expression);
        if (ts.isReturnStatement(node)) return returns(node.expression);
        if (ts.isBlock(node)) return `do\n${indent(branch(node))}\nend`;
        if (ts.isIfStatement(node)) {
            const otherwise = node.elseStatement ? `\nelse\n${indent(branch(node.elseStatement))}` : "";
            return `if ${condition(node.expression)} then\n${indent(branch(node.thenStatement))}${otherwise}\nend`;
        }
        if (ts.isWhileStatement(node)) return `while ${condition(node.expression)} do\n${indent(branch(node.statement))}\nend`;
        if (ts.isForStatement(node)) {
            const { initializer, condition: test, incrementor } = node;
            if (!initializer || !ts.isVariableDeclarationList(initializer) || !test || !incrementor) {
                error(node, "Use a local counter, condition and increment in a secure loop");
            }
            const start = declarations(initializer);
            const check = condition(test);
            const loop = [`do\n${indent(branch(node.statement))}\nend`, change(incrementor)].join("\n");
            return `do\n${indent(start)}\n    while ${check} do\n${indent(indent(loop))}\n    end\nend`;
        }
        error(node, `Unsupported secure statement ${kind[node.kind]}`);
    }

    if (ts.isBlock(arrow.body)) return branch(arrow.body);
    return hasType(arrow.body, ts.TypeFlags.Void) ? change(arrow.body) : returns(arrow.body);
}
