import { matchesGlob } from "node:path";

export function textureFormat(path, extension, data, patterns) {
    if (extension !== "png" || data.length < 24 || data.readUInt32BE(16) * data.readUInt32BE(20) < 65536) return "tga";
    return patterns.some(pattern => matchesGlob(path, pattern)) ? "blp" : "tga";
}

export function moduleResolution(state, context, analysis) {
    const {
        emit, text, textureIds, ids, pathsById, bindings,
    } = state;
    const {
        checker, ts, addon, resolve, workspaceRoot, inRoot, relative, rootSources, program, unsupported, options,
        link, sdkRoot, createHash, sdkPath, realpathSync, assets, readFileSync, textures, textureCompression = [], moduleMarker, K, T,
    } = context;
    const {
        addonOwnsPath, collectionConstructor, rawTableConstruction, hostGlobal, valueSymbol, nativeLuaStringCall,
        standardMember, knownString, knownNumber,
    } = analysis;

    function moduleOf(node) {
        const symbol = checker.getSymbolAtLocation(node.moduleSpecifier);
        const file = symbol?.declarations?.find(ts.isSourceFile);
        if (addon && file?.isDeclarationFile && ts.isStringLiteral(node.moduleSpecifier)) {
            const extension = /\.module\.(css|scss)$/u.exec(node.moduleSpecifier.text)?.[1];
            const typesRoot = resolve(workspaceRoot, "build", "style-types");
            if (extension && inRoot(typesRoot, file.fileName)) {
                const declaration = relative(typesRoot, file.fileName).replaceAll("\\", "/");
                const ending = `.module.d.${extension}.ts`;
                if (declaration.endsWith(ending)) {
                    const stem = declaration.slice(0, -ending.length);
                    const stylesheet = resolve(rootSources, `${stem}.module.${extension}`);
                    const implementation = program.getSourceFile(resolve(workspaceRoot, "build", "styles", `${stem}.ts`));
                    if (!ts.sys.fileExists(stylesheet) || !implementation || implementation.isDeclarationFile) {
                        unsupported(node, "CSS module is missing its compiled style. Run kumi check to regenerate style modules.");
                    }
                    return implementation;
                }
            }
        }
        if (!file || file.isDeclarationFile || !/\.tsx?$/.test(file.fileName)) {
            unsupported(node, "Runtime imports must resolve to a TypeScript implementation");
        }
        return file;
    }

    function usesAddonUi(file, symbol) {
        const jsx = file.fileName.endsWith(".tsx") && [options.jsxFactory, options.jsxFragmentFactory]
            .some(factory => factory?.startsWith("UI."));
        if (!jsx && !file.text.includes("UI")) return false;
        function inspect(node) {
            if (ts.isTypeNode(node)) return;
            if (ts.isIdentifier(node) && node.text === "UI" && checker.getSymbolAtLocation(node) === symbol) return true;
            if (jsx && (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node))
                && checker.resolveName("UI", node, ts.SymbolFlags.Value, false) === symbol) return true;
            return ts.forEachChild(node, inspect);
        }
        return inspect(file) === true;
    }

    function moduleIdentity(path, source) {
        if (!link) return;
        const sdkFile = inRoot(sdkRoot, path) && !addonOwnsPath(path);
        const name = relative(sdkFile ? sdkRoot : workspaceRoot, path).replaceAll("\\", "/");
        const key = `${sdkFile ? "sdk" : "addon"}/${name}`;
        emit("linked-module", text(key), createHash("sha256").update(source).digest("hex"));
    }

    function nativeImageDeclaration(declaration) {
        return declaration && sdkPath(declaration) === "src/image-imports.d.ts";
    }

    function addonTexture(node) {
        const specifier = node.moduleSpecifier;
        if (!addon || !ts.isStringLiteral(specifier)) return;
        const extension = /\.(tga|png|jpe?g|webp)$/iu.exec(specifier.text)?.[1]?.toLowerCase();
        if (!extension) return;
        const declaration = checker.getSymbolAtLocation(specifier)?.declarations;
        if (!declaration?.some(value => ts.isModuleDeclaration(value) && ts.isStringLiteral(value.name)
            && value.name.text === `*.${extension}` && nativeImageDeclaration(value))) return;
        if (!node.importClause?.name || node.importClause.namedBindings) unsupported(node, "An addon texture requires one default import");
        if (!/^\.{1,2}[/\\]/u.test(specifier.text)) unsupported(node, "Addon textures require relative imports");
        const requested = resolve(node.getSourceFile().fileName, "..", specifier.text);
        if (!inRoot(workspaceRoot, requested) || !ts.sys.fileExists(requested)) unsupported(node, "An addon texture must exist inside the workspace");
        const source = realpathSync(requested);
        if (!inRoot(workspaceRoot, source)) unsupported(node, "An addon texture must resolve inside the workspace");
        const root = resolve(workspaceRoot, "Assets");
        const direct = extension === "tga" && inRoot(root, requested) && inRoot(realpathSync(root), source);
        if (!direct && !assets) unsupported(node, "A converted addon texture requires --addon-assets-dir");
        const data = readFileSync(source);
        const hash = createHash("sha256").update(data).digest("hex");
        const localPath = relative(workspaceRoot, requested).replaceAll("\\", "/");
        const format = textureFormat(localPath, extension, data, textureCompression);
        const path = direct ? localPath : `KumiGenerated/Assets/${hash}.${format}`;
        if (!textureIds.has(path)) {
            const id = ids.size + textureIds.size + 1;
            textureIds.set(path, id);
            pathsById[id] = path;
            if (link) emit("linked-module", text(`asset/${path}`), hash);
            if (direct) emit("direct-tga", id, text(path));
            else {
                const encoded = text(path);
                if (!textures.has(encoded)) textures.set(encoded, { path, hash, source, format: extension });
                emit("addon-texture", id, encoded);
            }
        }
        return textureIds.get(path);
    }

    function runtimeExport(element) {
        const symbol = checker.getExportSpecifierLocalTargetSymbol(element) ?? checker.getSymbolAtLocation(element.name);
        const target = runtimeTarget(symbol);
        if (!target) return;
        const declaration = target.valueDeclaration;
        if (declaration && ts.isVariableDeclaration(declaration) && !(declaration.parent.flags & ts.NodeFlags.Const)) {
            unsupported(element, "Exported mutable bindings require a live module export");
        }
        return symbol;
    }

    function runtimeTarget(symbol) {
        if (!symbol) return;
        if (symbol.flags & ts.SymbolFlags.Alias) {
            if (checker.getTypeOnlyAliasDeclaration(symbol)) return;
            symbol = checker.getAliasedSymbol(symbol);
        }
        if (symbol.flags & ts.SymbolFlags.Value && !moduleMarker(symbol)) return symbol;
    }

    function exportSymbols(file) {
        const symbol = checker.getSymbolAtLocation(file);
        return new Map(symbol ? checker.getExportsOfModule(symbol).map(value => [value.getName(), value]) : []);
    }

    function staticData(node) {
        if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) || [K.TrueKeyword, K.FalseKeyword, K.NullKeyword].includes(node.kind)) return true;
        if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return staticData(node.expression);
        if (ts.isPrefixUnaryExpression(node)) return node.operator === K.MinusToken && ts.isNumericLiteral(node.operand);
        if (ts.isIdentifier(node)) return node.text === "undefined" && !checker.getSymbolAtLocation(node)?.declarations?.length;
        if (ts.isArrayLiteralExpression(node)) return node.elements.every(staticData);
        return ts.isObjectLiteralExpression(node) && node.properties.every(property => ts.isPropertyAssignment(property)
            && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) || ts.isNumericLiteral(property.name))
            && staticData(property.initializer));
    }

    const startupFactories = new Map([
        ["defineCVars", ["src/cvars.ts", 1]],
        ["integer", ["src/cvars.ts", "literals"]],
        ["oneOf", ["src/cvars.ts", "literals"]],
        ["createWoWCVars", ["wow/cvars.ts", 1]],
        ["createMacroBook", ["wow/macro-book.ts", 0]],
        ["gameButton", ["wow/native-menu-components.ts", "literals"]],
        ["railButton", ["wow/native-menu-components.ts", "literals"]],
        ["ok", ["src/result.ts", 1]],
        ["rawField", ["wow/lua-table.ts", 2]],
        ["setmetatable", ["wow/readable-api.ts", 2]],
        ["createOnUpdateDriver", ["wow/frame-timing.ts", 0]],
        ["createFrameDriver", ["src/frame-scheduler.ts", 2]],
    ]);

    function initializedFactory(node) {
        const declaration = checker.getResolvedSignature(node)?.getDeclaration();
        const factory = declaration && ts.isFunctionDeclaration(declaration) && startupFactories.get(declaration.name?.text);
        if (!factory) return false;
        const [expected, argumentsRule] = factory;
        const source = sdkPath(declaration);
        return source === expected && (argumentsRule === "literals" ? node.arguments.every(staticData) : node.arguments.length === argumentsRule);
    }

    function moduleInitializer(node) {
        if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
            return moduleInitializer(node.expression);
        }
        if (ts.isIdentifier(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node) || staticData(node)) return;
        if (ts.isTemplateExpression(node)) {
            for (const span of node.templateSpans) moduleInitializer(span.expression);
            return;
        }
        if (ts.isPrefixUnaryExpression(node) && node.operator === K.MinusToken && ts.isNumericLiteral(node.operand)) return;
        if (collectionConstructor(node) || rawTableConstruction(node)) {
            for (const argument of node.arguments ?? []) moduleInitializer(argument);
            return;
        }
        const luaStringChar = ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
            && node.expression.name.text === "char" && ts.isIdentifier(node.expression.expression)
            && hostGlobal(valueSymbol(node.expression.expression)) && node.expression.expression.text === "string";
        if ((nativeLuaStringCall(node, "char") || luaStringChar) && node.arguments.every(ts.isNumericLiteral)) return;
        if (ts.isBinaryExpression(node) && [K.PlusToken, K.MinusToken, K.AsteriskToken, K.AsteriskAsteriskToken, K.SlashToken, K.PercentToken]
            .includes(node.operatorToken.kind)) {
            moduleInitializer(node.left);
            return moduleInitializer(node.right);
        }
        if (ts.isPropertyAccessExpression(node)) return moduleInitializer(node.expression);
        if (ts.isElementAccessExpression(node)) {
            moduleInitializer(node.expression);
            return moduleInitializer(node.argumentExpression);
        }
        if (ts.isArrayLiteralExpression(node)) {
            for (const element of node.elements) moduleInitializer(ts.isSpreadElement(element) ? element.expression : element);
            return;
        }
        if (ts.isObjectLiteralExpression(node)) {
            for (const property of node.properties) {
                if (ts.isPropertyAssignment(property)) {
                    if (ts.isComputedPropertyName(property.name)) moduleInitializer(property.name.expression);
                    moduleInitializer(property.initializer);
                }
                else if (ts.isSpreadAssignment(property)) moduleInitializer(property.expression);
                else if (!ts.isShorthandPropertyAssignment(property) && !ts.isMethodDeclaration(property)) unsupported(property);
            }
            return;
        }
        if (ts.isCallExpression(node) && node.arguments.length === 1
            && ["keys", "entries", "values"].some(name => standardMember(node.expression, "Object", name))) return moduleInitializer(node.arguments[0]);
        if (ts.isCallExpression(node) && !(node.flags & ts.NodeFlags.OptionalChain) && initializedFactory(node)) {
            for (const argument of node.arguments) moduleInitializer(argument);
            return;
        }
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && !node.questionDotToken) {
            const symbol = checker.getSymbolAtLocation(node.expression);
            const staticArguments = node.arguments.every(staticData);
            const local = symbol?.valueDeclaration;
            if (staticArguments && local && local.getSourceFile() === node.getSourceFile() && ts.isFunctionDeclaration(local)
                && ts.isSourceFile(local.parent) && local.parameters.every(param => ts.isIdentifier(param.name) && !param.initializer)
                && local.body?.statements.length === 1) {
                const [statement] = local.body.statements;
                if (ts.isReturnStatement(statement) && statement.expression && ts.isArrowFunction(statement.expression)) return;
            }
            if (symbol?.flags & ts.SymbolFlags.Alias && bindings.has(symbol)) {
                // Imported modules are initialized. Static data cannot run
                // code in this module before its remaining bindings are initialized.
                if (staticArguments) return;
                if (node.arguments.every(arg => {
                    const type = checker.getTypeAtLocation(arg);
                    return knownString(type) || knownNumber(type) || Boolean(type.flags & (T.BooleanLike | T.Undefined | T.Null));
                })) {
                    for (const argument of node.arguments) moduleInitializer(argument);
                    return;
                }
                const target = checker.getAliasedSymbol(symbol);
                const declaration = target.valueDeclaration;
                if (target.name === "defineModule" && declaration && node.arguments.length === 1
                    && sdkPath(declaration) === "src/module.ts") {
                    let argument = node.arguments[0];
                    if (ts.isIdentifier(argument)) {
                        const metadata = checker.getSymbolAtLocation(argument)?.valueDeclaration;
                        if (metadata && ts.isVariableDeclaration(metadata) && metadata.getSourceFile() === node.getSourceFile()
                            && metadata.parent.flags & ts.NodeFlags.Const) argument = metadata.initializer;
                    }
                    while (argument && (ts.isAsExpression(argument) || ts.isParenthesizedExpression(argument)
                        || ts.isSatisfiesExpression(argument))) argument = argument.expression;
                    if (argument && ts.isObjectLiteralExpression(argument) && argument.properties.some(property =>
                        ts.isPropertyAssignment(property) && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
                        && (property.name.text === "providers" || property.name.text === "id"))) return moduleInitializer(node.arguments[0]);
                }
                if (target.name === "defineStore" && declaration && (node.arguments.length === 2 || node.arguments.length === 3)
                    && sdkPath(declaration) === "state/setup-store.ts") {
                    for (const argument of node.arguments) moduleInitializer(argument);
                    return;
                }
                if (target.name === "createSignalFactory" && declaration &&
                    sdkPath(declaration) === "src/signal-kernel.ts"
                    && node.arguments.every(arg => ts.isIdentifier(arg) || ts.isArrowFunction(arg))) return;
            }
        }
        unsupported(node, "Module initialization requires static data or an initialized import with safe arguments");
    }

    return {
        exportSymbols, runtimeTarget, moduleOf, staticData, usesAddonUi, moduleIdentity, runtimeExport,
        addonTexture, nativeImageDeclaration, moduleInitializer,
    };
}
