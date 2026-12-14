const moduleMarkers = new Set(["Module", "ModuleType", "Injectable", "Inject"]);

export function transformModuleDeclarations(ts, path, source, { program, rejectUnknown = false, onModule, isMarkerSymbol } = {}) {
    if (!/\.tsx?$/.test(path) || path.endsWith(".d.ts") || !source.includes("@")) return;
    const original = program?.getSourceFile(path);
    const file = original?.text === source ? original : ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
    const checker = file === original ? program.getTypeChecker() : undefined;
    const constants = new Map();
    const imports = new Map();
    const storeSchedules = new Set();
    const markerImports = [];
    const addedImports = new Map();
    const loweredProviders = new Set();
    const loweredProviderObjects = new Set();
    const usedNames = new Set();
    const changes = [];
    const loweredModule = freshName("__kumiDefineModule");
    let hasModule = false;
    let scopeImport;
    let eventImports;

    for (const node of file.statements) {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
            const clause = node.importClause;
            const bindings = clause?.namedBindings;
            if (!clause || clause.isTypeOnly || !bindings || !ts.isNamedImports(bindings)) continue;
            if (node.moduleSpecifier.text === "@kumi/core") {
                for (const binding of bindings.elements) {
                    if (!binding.isTypeOnly && (binding.propertyName ?? binding.name).text === "scheduleStore") {
                        storeSchedules.add(binding.name.text);
                    }
                }
            }
            const special = bindings.elements.filter(element => markerImport(element) !== undefined);
            if (special.length) {
                markerImports.push({ node, clause, bindings, special });
                for (const element of special) imports.set(element.name.text, markerImport(element));
            }
        } else if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Const) !== 0) {
            for (const declaration of node.declarationList.declarations) {
                if (ts.isIdentifier(declaration.name) && declaration.initializer) constants.set(declaration.name.text, declaration.initializer);
            }
        }
    }

    function freshName(base) {
        let name = base;
        while (usedNames.has(name) || source.includes(name)) name += "_";
        usedNames.add(name);
        return name;
    }

    function error(node, message) {
        const origin = node.getSourceFile();
        const { line, character } = origin.getLineAndCharacterOfPosition(node.getStart(origin));
        throw new Error((origin === file ? path : origin.fileName) + ":" + (line + 1) + ":" + (character + 1) + ": " + message);
    }

    function unwrap(node) {
        while (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) node = node.expression;
        return node;
    }

    function markerImport(node) {
        if (ts.isTypeOnlyImportOrExportDeclaration(node)) return;
        const declaration = node.parent.parent.parent;
        if (!ts.isImportDeclaration(declaration)) return;
        const imported = (node.propertyName ?? node.name).text;
        const recognized = declaration.moduleSpecifier.text === "@kumi/core" && moduleMarkers.has(imported)
            || declaration.moduleSpecifier.text === "@kumi/wow" && imported === "OnEvent";
        if (!recognized) return;
        if (isMarkerSymbol && (!checker || !isMarkerSymbol(checker.getAliasedSymbol(checker.getSymbolAtLocation(node.name)), imported))) return;
        return imported;
    }

    function marker(identifier) {
        if (!ts.isIdentifier(identifier)) return;
        if (checker === undefined) return imports.get(identifier.text);
        const declaration = checker.getSymbolAtLocation(identifier)?.declarations?.find(ts.isImportSpecifier);
        if (declaration !== undefined) return markerImport(declaration);
    }

    function decorated(node) {
        const expression = node.expression;
        const call = ts.isCallExpression(expression) ? expression : undefined;
        return { call, name: marker(call?.expression ?? expression) };
    }

    function preserveLines(start, end, replacement) {
        const breaks = source.slice(start, end).match(/\r\n|\n|\r/g) ?? [];
        const used = replacement.match(/\r\n|\n|\r/g)?.length ?? 0;
        return replacement + breaks.slice(used).join("");
    }

    function change(node, replacement) {
        const start = node.getStart(file);
        changes.push([start, node.end, preserveLines(start, node.end, replacement)]);
    }

    function erase(node) {
        const start = node.getStart(file);
        changes.push([start, node.end, source.slice(start, node.end).replace(/[^\r\n]/g, " ")]);
    }

    function validate(node, fieldPath = "") {
        node = unwrap(node);
        if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)
            || node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return;
        if (ts.isPropertyAccessExpression(node)) {
            validate(node.expression);
            return;
        }
        if (ts.isArrayLiteralExpression(node)) {
            for (const element of node.elements) validate(element, fieldPath + "[]");
            return;
        }
        if (fieldPath === ".scheduling.stores[]" && ts.isCallExpression(node) && ts.isIdentifier(node.expression)
            && storeSchedules.has(node.expression.text) && node.arguments.length === 2) {
            for (const argument of node.arguments) validate(argument);
            return;
        }
        if (ts.isObjectLiteralExpression(node)) {
            for (const field of node.properties) {
                if (ts.isShorthandPropertyAssignment(field) && !field.objectAssignmentInitializer) continue;
                if (!ts.isPropertyAssignment(field) || ts.isComputedPropertyName(field.name)) {
                    error(field, "Use static properties in @Module metadata");
                }
                validate(field.initializer, fieldPath + "." + field.name.text);
            }
            return;
        }
        error(node, "Use literals or named references in @Module metadata. Move function expressions and calls outside the declaration");
    }

    function runtimeSymbol(symbol) {
        if (symbol === undefined) return;
        if (symbol.flags & ts.SymbolFlags.Alias) {
            // The checker also detects type-only export stars, whose exported symbols can skip the re-export declaration.
            if (checker.getTypeOnlyAliasDeclaration?.(symbol)
                || symbol.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration)) return;
            symbol = checker.getAliasedSymbol(symbol);
        }
        if (symbol.flags & ts.SymbolFlags.Value) return checker.getExportSymbolOfSymbol(symbol);
    }

    function reference(node) {
        node = unwrap(node);
        const names = [];
        while (ts.isQualifiedName(node) || ts.isPropertyAccessExpression(node) && !node.questionDotToken) {
            const qualified = ts.isQualifiedName(node);
            const member = qualified ? node.right : node.name;
            if (!ts.isIdentifier(member)) return;
            names.unshift(member.text);
            node = qualified ? node.left : node.expression;
        }
        if (!ts.isIdentifier(node)) return;
        const binding = checker.getSymbolAtLocation(node);
        const root = runtimeSymbol(binding);
        if (root !== undefined) return { binding, root, name: node.text, names };
    }

    function copiedImport(dependency, location) {
        const sourceBinding = dependency.binding.declarations?.find(ts.isImportSpecifier);
        if (sourceBinding === undefined) return;
        const sourceImport = sourceBinding.parent.parent.parent;
        const specifier = sourceImport.moduleSpecifier;
        if (!ts.isStringLiteral(specifier) || specifier.text.startsWith(".") || specifier.text.startsWith("/")) return;
        const imported = checker.getSymbolAtLocation(specifier);
        if (imported === undefined) return;

        // Copy only from a non-relative import whose module resolution the original program already proved in this file.
        const targetImport = file.statements.find(node => ts.isImportDeclaration(node) && !node.attributes
            && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === specifier.text
            && checker.getSymbolAtLocation(node.moduleSpecifier) === imported);
        if (targetImport === undefined || sourceImport.attributes) return;
        let bindings = addedImports.get(targetImport);
        if (bindings === undefined) {
            bindings = new Map();
            addedImports.set(targetImport, bindings);
        }
        const exported = (sourceBinding.propertyName ?? sourceBinding.name).getText(sourceBinding.getSourceFile());
        let local = bindings.get(exported);
        if (local === undefined) {
            const name = dependency.name;
            const meaning = ts.SymbolFlags.Value | ts.SymbolFlags.Type | ts.SymbolFlags.Namespace | ts.SymbolFlags.Alias;
            local = usedNames.has(name) || checker.resolveName(name, location, meaning, false)
                ? freshName("__kumi_" + name) : name;
            usedNames.add(local);
            bindings.set(exported, local);
        }
        return local;
    }

    function tokenAt(dependency, location, parameter) {
        const meaning = ts.SymbolFlags.Value | ts.SymbolFlags.Alias;
        let name = dependency.name;
        if (runtimeSymbol(checker.resolveName(name, location, meaning, true)) !== dependency.root) {
            const binding = checker.getSymbolsInScope(location, meaning).find(symbol => runtimeSymbol(symbol) === dependency.root);
            name = binding?.name ?? copiedImport(dependency, location);
        }
        if (name === undefined) {
            error(parameter, `Import a runtime binding for '${dependency.name}' in the module that provides this class`);
        }
        return [name, ...dependency.names].join(".");
    }

    function constructorDependencies(service, point) {
        const markerNode = ts.getDecorators(service)?.find(node => decorated(node).name === "Injectable");
        if (markerNode === undefined) return;
        const { call } = decorated(markerNode);
        if (!call || call.arguments.length !== 0) error(markerNode, "@Injectable() does not take arguments");
        if (!service.name || !ts.isSourceFile(service.parent) || service.getSourceFile().isDeclarationFile
            || ts.getModifiers(service)?.some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword || modifier.kind === ts.SyntaxKind.AbstractKeyword)) {
            error(markerNode, "@Injectable() requires a named, concrete top-level class");
        }
        if (checker === undefined) error(markerNode, "@Injectable() requires the original TypeScript Program");

        const constructors = service.members.filter(ts.isConstructorDeclaration);
        const constructor = constructors.find(member => member.body !== undefined);
        if (constructor === undefined) {
            const symbol = checker.getSymbolAtLocation(service.name);
            if (constructors.length || symbol && requiresArguments(checker.getTypeOfSymbolAtLocation(symbol, service.name))) {
                error(markerNode, "Declare the constructor explicitly on an @Injectable() class with dependencies");
            }
            return [];
        }
        if (constructors.length !== 1) error(constructor, "@Injectable() requires a single constructor declaration");
        return constructor.parameters.map(parameter => {
            if (parameter.dotDotDotToken) error(parameter, "@Injectable() does not support rest parameters");
            const injections = ts.getDecorators(parameter)?.filter(node => decorated(node).name === "Inject") ?? [];
            let dependency;
            if (injections.length !== 0) {
                if (injections.length > 1) error(injections[1], "A constructor parameter cannot have multiple @Inject tokens");
                const { call } = decorated(injections[0]);
                if (!call || call.arguments.length !== 1) error(parameter, "@Inject(token) requires one runtime token");
                dependency = reference(call.arguments[0]);
                if (dependency === undefined || runtimeSymbol(checker.getSymbolAtLocation(unwrap(call.arguments[0]))) === undefined) {
                    error(parameter, "@Inject(token) requires an in-scope runtime binding");
                }
            } else {
                const annotation = parameter.type === undefined ? undefined : unwrapType(parameter.type);
                const type = annotation !== undefined && ts.isTypeReferenceNode(annotation) ? annotation : undefined;
                const symbol = type === undefined ? undefined : runtimeSymbol(checker.getSymbolAtLocation(type.typeName));
                const concreteClass = symbol?.declarations?.find(ts.isClassDeclaration);
                if (type !== undefined && type.typeArguments === undefined && concreteClass !== undefined
                    && concreteClass.typeParameters === undefined && !parameter.questionToken && !parameter.initializer
                    && !ts.getModifiers(concreteClass)?.some(modifier => modifier.kind === ts.SyntaxKind.AbstractKeyword)) {
                    dependency = reference(type.typeName);
                }
                if (dependency === undefined) {
                    error(parameter, "Cannot infer a concrete class value for this constructor parameter. Use @Inject(token)");
                }
            }
            return point === undefined ? undefined : tokenAt(dependency, point, parameter);
        });
    }

    function unwrapType(node) {
        while (ts.isParenthesizedTypeNode(node)) node = node.type;
        return node;
    }

    function requiresArguments(type) {
        const signatures = checker.getSignaturesOfType(type, ts.SignatureKind.Construct);
        return signatures.length > 0 && signatures.every(signature => signature.minArgumentCount > 0);
    }

    function unitFilters(argument) {
        if (argument === undefined) return {};
        const object = unwrap(argument);
        if (!ts.isObjectLiteralExpression(object)) error(argument, "@OnEvent filters must be an object literal");
        if (!object.properties.length) return {};
        if (object.properties.length !== 1) error(argument, "@OnEvent accepts either a unit or a units filter");
        const option = object.properties[0];
        if (!ts.isPropertyAssignment(option) || !["unit", "units"].includes(option.name.text)) {
            error(option, "@OnEvent filters must use a static unit or units property");
        }
        const selected = unwrap(option.initializer);
        const key = option.name.text;
        if (key === "units" && !ts.isArrayLiteralExpression(selected)) error(selected, "@OnEvent units must be an array literal");
        const list = key === "unit" ? [selected] : selected.elements;
        const units = list.map(element => {
            const value = unwrap(element);
            if (!ts.isStringLiteralLike(value) || value.text === "") error(value, "@OnEvent unit filters require nonempty string literals");
            return value.text;
        });
        const normalized = [...new Set(units.map(unit => unit.toLowerCase()))].sort();
        const strings = units.map(unit => JSON.stringify(unit));
        const value = key === "unit" ? strings[0] : "[" + strings.join(", ") + "]";
        return { normalized, options: "{ " + key + ": " + value + " }" };
    }

    function eventDeclaration(decorator, method) {
        validateMethod(method, "@OnEvent");
        const { call } = decorated(decorator);
        if (!call || call.arguments.length < 1 || call.arguments.length > 2) {
            error(decorator, "@OnEvent requires an event name and optional unit filters");
        }
        const event = unwrap(call.arguments[0]);
        if (!ts.isStringLiteralLike(event) || event.text === "") error(event, "@OnEvent requires a WoW event name string literal");
        const { normalized, options } = unitFilters(call.arguments[1]);
        const parameters = method.parameters.filter(parameter => !ts.isIdentifier(parameter.name) || parameter.name.text !== "this");
        const args = parameters.some(parameter => parameter.dotDotDotToken)
            ? "...payload" : parameters.map((_, index) => "__arg" + index).join(", ");
        return {
            key: JSON.stringify([event.text, normalized ?? null]),
            event: JSON.stringify(event.text),
            options,
            method: ts.isIdentifier(method.name) ? "." + method.name.text : "[" + JSON.stringify(method.name.text) + "]",
            args,
        };
    }

    function validateMethod(method, label) {
        if (!ts.isMethodDeclaration(method) || !method.body || method.asteriskToken
            || !ts.isIdentifier(method.name) && !ts.isStringLiteral(method.name)
            || ts.getModifiers(method)?.some(modifier => [ts.SyntaxKind.AbstractKeyword, ts.SyntaxKind.AsyncKeyword,
                ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.StaticKeyword].includes(modifier.kind))) {
            error(method, label + " requires a public synchronous instance method");
        }
    }

    function classLifecycle(service) {
        const hooks = new Set();
        const events = [];
        for (const member of service.members) {
            const name = member.name?.text;
            if (["onModuleInit", "onModuleDestroy", "onEnable", "onDisable"].includes(name)) {
                validateMethod(member, name);
                const parameters = member.parameters.filter(parameter => parameter.name.getText() !== "this");
                if (name === "onEnable") {
                    if (parameters.length !== 1 || parameters[0].dotDotDotToken) error(member, "onEnable requires one feature scope parameter");
                } else if (parameters.length !== 0) {
                    error(member, name + " does not take arguments");
                }
                hooks.add(name);
            }

            const seen = new Set();
            for (const decorator of ts.getDecorators(member) ?? []) {
                if (decorated(decorator).name !== "OnEvent") continue;
                const event = eventDeclaration(decorator, member);
                if (seen.has(event.key)) error(decorator, "Duplicate @OnEvent subscription on this method");
                seen.add(event.key);
                events.push(event);
            }
        }
        return { hooks, events };
    }

    function lifecycleDescriptor(service, name, feature, binding) {
        const { hooks, events } = classLifecycle(service);
        const enable = hooks.has("onEnable");
        const disable = hooks.has("onDisable");
        if (feature === false && (enable || disable)) {
            error(binding, "Class onEnable/onDisable hooks require feature: true in this @Module");
        }
        const fields = [];
        const instance = "instance: InstanceType<typeof " + name + ">";
        if (hooks.has("onModuleInit")) fields.push("initialize(this: void, " + instance + ") { return instance.onModuleInit(); }");
        if (hooks.has("onModuleDestroy")) fields.push("destroy(this: void, " + instance + ") { instance.onModuleDestroy(); }");
        if (enable || events.length) scopeImport ??= freshName("__kumiRuntimeScope");
        if (enable) fields.push("enable(this: void, " + instance + ", scope: " + scopeImport + ") { return instance.onEnable(scope); }");
        if (disable) fields.push("disable(this: void, " + instance + ") { instance.onDisable(); }");
        if (events.length) {
            eventImports ??= { token: freshName("__kumiModuleEvents"), input: freshName("__kumiResolveProviderInput") };
            const subscriptions = events.map(({ event, method, options, args }, index) => {
                const filter = options === undefined ? "" : ", " + options;
                const registered = "registered" + index;
                return "const " + registered + " = events.value.on(scope, " + event
                    + ", (" + args + ") => { if (ready()) instance" + method + "(" + args + "); }" + filter
                    + "); if (!" + registered + ".ok) return " + registered + ";";
            });
            fields.push("subscribe(this: void, " + instance + ", scope: " + scopeImport
                + ", ready: (this: void) => boolean, input: " + eventImports.input + ") { const events = input("
                + eventImports.token + "); if (!events.ok) return events; " + subscriptions.join(" ") + " }");
        }
        return fields.length ? "lifecycle: { " + fields.join(", ") + " }" : "";
    }

    function classDeclaration(expression) {
        const symbol = runtimeSymbol(checker.getSymbolAtLocation(expression));
        return symbol?.declarations?.find(ts.isClassDeclaration);
    }

    function explicitClassLifecycle(entry, expression, feature, replacements) {
        const binding = ts.isIdentifier(expression) ? runtimeSymbol(checker.getSymbolAtLocation(expression))?.valueDeclaration : undefined;
        const descriptor = binding !== undefined && ts.isVariableDeclaration(binding) && binding.initializer !== undefined
            ? unwrap(binding.initializer) : expression;
        if (!ts.isObjectLiteralExpression(descriptor)) return;

        const useClass = descriptor.properties.find(field => field.name?.text === "useClass");
        if (useClass === undefined) return;
        const reference = ts.isShorthandPropertyAssignment(useClass) ? useClass.name : useClass.initializer;
        if (reference === undefined) return;
        const service = classDeclaration(unwrap(reference));
        if (service === undefined || !ts.getDecorators(service)?.some(node => decorated(node).name === "Injectable")) return;

        const lifecycle = lifecycleDescriptor(service, unwrap(reference).getText(), feature, entry);
        if (lifecycle === "") return;
        if (descriptor.getSourceFile() !== file || descriptor.properties.some(field =>
            ts.isSpreadAssignment(field) || field.name !== undefined && ts.isComputedPropertyName(field.name))) {
            error(entry, "Declare this class provider next to the module or use @Injectable() shorthand to lower its lifecycle");
        }
        const conflict = descriptor.properties.find(field => field.name?.text === "lifecycle");
        if (conflict !== undefined) error(conflict, "A class provider cannot combine an explicit lifecycle with @Injectable() lifecycle declarations");
        if (loweredProviderObjects.has(descriptor)) return;
        loweredProviderObjects.add(descriptor);
        const position = descriptor.end - 1;
        const separator = descriptor.properties.hasTrailingComma ? " " : ", ";
        replacements.push([position, position, separator + lifecycle + " "]);
    }

    function moduleFeature(metadata) {
        const field = metadata.properties.find(property => property.name?.text === "feature");
        if (field === undefined) return false;
        let value = ts.isShorthandPropertyAssignment(field) ? field.name : field.initializer;
        const visited = new Set();
        while (value !== undefined) {
            value = unwrap(value);
            if (value.kind === ts.SyntaxKind.TrueKeyword) return true;
            if (value.kind === ts.SyntaxKind.FalseKeyword) return false;
            if (!ts.isIdentifier(value)) return;
            const binding = ts.isShorthandPropertyAssignment(value.parent)
                ? checker.getShorthandAssignmentValueSymbol(value.parent) : checker.getSymbolAtLocation(value);
            const declaration = runtimeSymbol(binding)?.valueDeclaration;
            if (declaration === undefined || !ts.isVariableDeclaration(declaration)
                || !(declaration.parent.flags & ts.NodeFlags.Const) || visited.has(declaration)) return;
            visited.add(declaration);
            value = declaration.initializer;
        }
    }

    function providerChanges(declaration) {
        if (checker === undefined) return [];
        const property = declaration.properties.find(field => field.name?.text === "providers");
        if (property === undefined) return [];
        let list = ts.isShorthandPropertyAssignment(property) ? property.name : property.initializer;
        const seen = new Set();
        while (list !== undefined && ts.isIdentifier(unwrap(list)) && !seen.has(unwrap(list).text)) {
            const name = unwrap(list).text;
            seen.add(name);
            list = constants.get(name);
        }
        if (list === undefined || !ts.isArrayLiteralExpression(unwrap(list))) return [];
        const providers = unwrap(list);
        const feature = moduleFeature(declaration);
        const lowered = loweredProviders.has(providers);
        if (lowered && feature !== false) return [];
        loweredProviders.add(providers);

        const replacements = [];
        for (const entry of providers.elements) {
            const expression = unwrap(entry);
            const service = classDeclaration(expression);
            if (service === undefined) {
                explicitClassLifecycle(entry, expression, feature, replacements);
                continue;
            }
            const inject = constructorDependencies(service, expression);
            if (inject === undefined) {
                if (requiresArguments(checker.getTypeAtLocation(expression))) {
                    error(entry, "A bare provider with constructor dependencies requires @Injectable() or an explicit provider declaration");
                }
                continue;
            }
            const name = expression.getText(file);
            const start = entry.getStart(file);
            const lifecycle = lifecycleDescriptor(service, name, feature, entry);
            if (lowered) continue;
            const extra = lifecycle === "" ? "" : ", " + lifecycle;
            const replacement = preserveLines(start, entry.end,
                `{ provide: ${name}, inject: [${inject.join(", ")}], useClass: ${name}${extra} }`);
            replacements.push([start, entry.end, replacement]);
        }
        return replacements;
    }

    function replace(text, offset, replacements) {
        for (const [start, end, replacement] of replacements.sort(([left], [right]) => right - left)) {
            text = text.slice(0, start - offset) + replacement + text.slice(end - offset);
        }
        return text;
    }

    function lower(decorator, call) {
        const node = decorator.parent;
        if (!ts.isClassDeclaration(node) || node.parent !== file || !node.name || node.members.length) {
            error(decorator, "@Module requires an empty named top-level class");
        }
        if (ts.getDecorators(node)?.length !== 1) error(decorator, "@Module must be the only decorator on its class");
        const heritage = node.heritageClauses?.[0]?.types[0];
        if (node.heritageClauses?.length !== 1 || node.heritageClauses[0].token !== ts.SyntaxKind.ExtendsKeyword || !heritage
            || marker(heritage.expression) !== "ModuleType" || (heritage.typeArguments?.length ?? 0) > 1) {
            error(node, "Extend ModuleType. Supply its metadata type when the module exports services");
        }
        if (node.typeParameters?.length || ts.getModifiers(node)?.some(modifier =>
            modifier.kind !== ts.SyntaxKind.ExportKeyword && modifier.kind !== ts.SyntaxKind.DefaultKeyword)) {
            error(node, "Use an ordinary class declaration for @Module");
        }
        if (!call || call.arguments.length !== 1) error(decorator, "@Module expects one metadata object");
        const argument = call.arguments[0];
        const expression = unwrap(argument);
        const declaration = ts.isIdentifier(expression) ? constants.get(expression.text) : expression;
        if (!declaration || !ts.isObjectLiteralExpression(unwrap(declaration))) {
            error(argument, "Pass a metadata object or a top-level const object to @Module");
        }
        const metadata = unwrap(declaration);
        validate(metadata);
        const insideArgument = [];
        const insideMetadata = [];
        for (const replacement of providerChanges(metadata)) {
            const [start, end] = replacement;
            if (start >= metadata.getStart(file) && end <= metadata.end) insideMetadata.push(replacement);
            if (start >= argument.getStart(file) && end <= argument.end) insideArgument.push(replacement);
            else changes.push(replacement);
        }

        const modifiers = ts.getModifiers(node);
        const exported = modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
        const isDefault = modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword);
        const name = node.name.text;
        const lowered = replace(argument.getText(file), argument.getStart(file), insideArgument);
        const statement = (exported && !isDefault ? "export " : "") + "const " + name + " = " + loweredModule
            + "(" + lowered + ");" + (isDefault ? " export default " + name + ";" : "");
        change(node, statement);
        hasModule = true;
        const { line } = file.getLineAndCharacterOfPosition(decorator.getStart(file));
        onModule?.({ name, path, line: line + 1, definition: replace(metadata.getText(file), metadata.getStart(file), insideMetadata) });
    }

    function visit(node) {
        if (ts.isDecorator(node)) {
            const { call, name } = decorated(node);
            if (name === "Module") {
                lower(node, call);
            } else if (name === "Injectable") {
                if (!ts.isClassDeclaration(node.parent)) error(node, "@Injectable() decorates a service class");
                if (ts.getDecorators(node.parent)?.filter(decorator => decorated(decorator).name === "Injectable").length !== 1) {
                    error(node, "A service class cannot have multiple @Injectable decorators");
                }
                constructorDependencies(node.parent);
                classLifecycle(node.parent);
                erase(node);
            } else if (name === "Inject") {
                const parameter = node.parent;
                if (!ts.isParameter(parameter) || !ts.isConstructorDeclaration(parameter.parent)
                    || !ts.getDecorators(parameter.parent.parent)?.some(decorator => decorated(decorator).name === "Injectable")) {
                    error(node, "@Inject(token) belongs on the constructor of an @Injectable() class");
                }
                erase(node);
            } else if (name === "OnEvent") {
                const method = node.parent;
                if (!ts.isMethodDeclaration(method) || !ts.isClassDeclaration(method.parent)
                    || !ts.getDecorators(method.parent)?.some(decorator => decorated(decorator).name === "Injectable")) {
                    error(node, "@OnEvent belongs on a method of an @Injectable() class");
                }
                erase(node);
            } else if (rejectUnknown) {
                error(node, "Unsupported WoW decorator. Import markers from @kumi/core or @kumi/wow");

            }
        }
        ts.forEachChild(node, visit);
    }

    visit(file);
    if (!changes.length) return;

    const moduleImport = markerImports.find(({ node }) => node.moduleSpecifier.text === "@kumi/core")?.node;
    for (const { node, clause, bindings, special } of markerImports) {
        const rest = bindings.elements.filter(element => !special.includes(element)).map(element => element.getText(file));
        if (hasModule && node === moduleImport) rest.push("defineModule as " + loweredModule);
        const names = [clause.name?.text, rest.length ? "{ " + rest.join(", ") + " }" : undefined].filter(Boolean).join(", ");
        const named = addedImports.get(node);
        let extra = named === undefined ? "" : importAdded(node, named);
        if (node === moduleImport && scopeImport !== undefined) {
            let names = "RuntimeScope as " + scopeImport;
            if (eventImports !== undefined) {
                extra += ' import { moduleEvents as ' + eventImports.token + ' } from "@kumi/wow";';
                names += ", ResolveProviderInput as " + eventImports.input;
            }
            extra += " import type { " + names + ' } from "@kumi/core";';
        }
        addedImports.delete(node);
        change(node, (names ? "import " + names + " from " + node.moduleSpecifier.getText(file) + ";" : "") + extra);
    }
    for (const [node, bindings] of addedImports) {
        changes.push([node.end, node.end, importAdded(node, bindings)]);
    }
    return replace(source, 0, changes);

    function importAdded(node, bindings) {
        const names = [...bindings].map(([name, local]) => name === local ? name : name + " as " + local);
        return " import { " + names.join(", ") + " } from " + node.moduleSpecifier.getText(file) + ";";
    }
}

export function viteModuleDeclarations(ts) {
    return {
        name: "kumi-module-declarations",
        enforce: "pre",
        transform(source, id) {
            return transformModuleDeclarations(ts, id.split("?", 1)[0], source);
        },
    };
}
