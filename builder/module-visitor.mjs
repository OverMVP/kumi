import { recordSpreads } from "./record-spreads.mjs";
import { resultPairs } from "./result-pairs.mjs";
import { scalarRecords } from "./scalar-records.mjs";

export function createModuleVisitor(state, graph, analysis, lowering) {
    const { ids, stack, emit, textureIds, text, records, pathsById,
        forwardedRest, packedRest, nextId, nativeCalls, subscriptionGroups, templateInputs, templates, liftedBatches } = state;
    const {
        absolutePath, compilerOwnsPath, relative, workspaceRoot, uiCore, ui, usesAddonUi, sdkPath, pathToFileURL,
        resolve, sdkRoot, ts, program, fragments, checker, moduleMarker, addon, entryPaths, modules, disk,
        replayModule, counters, report, kumiJsxFactories, jsxPragma, options, nativeLeaves, realpathSync,
        eventCallbacks, isDevBuild, batchPlans, componentTemplates, K, captureModule,
    } = graph;
    const {
        moduleIdentity, exportSymbols, moduleOf, runtimeTarget, runtimeExport, addonTexture,
        nativeImageDeclaration, rememberForwardedRest, rememberCapturedVariables, validateForwardedRest,
        allocationDiagnostics, typeOnlyNamespace, hostGlobal, nativeMultiFunction, addonBinding, boundIdentifiers,
        functionHasSelf,
    } = analysis;
    const {
        unsupported, identifier, generatedStyle, jsx, body, returnValue, binding, moduleInitializer, expression,
        localDeclaration, propertyName, classBody, statement, parameters, emitCanonicalReveal,
    } = lowering;
    let uiLinked = false;

    async function visit(file, origin) {
        const path = absolutePath(file);
        if (ids.has(path)) return ids.get(path);
        if (!compilerOwnsPath(path)) {
            unsupported(origin, "Runtime module outside project or SDK");
        }
        const active = stack.indexOf(path);
        if (active >= 0) {
            const cycle = [...stack.slice(active), path].map(name => relative(workspaceRoot, name));
            unsupported(origin, `Circular runtime import: ${cycle.join(" -> ")}`);
        }
        stack.push(path);
        if (uiCore && file !== uiCore && !uiLinked && usesAddonUi(file, ui)) {
            const id = await visit(uiCore, file);
            emit("addon-core", id);
            uiLinked = true;
        }

        if (sdkPath(file) === "src/signal-kernel.ts") {
            const frontend = await import(pathToFileURL(resolve(sdkRoot, "builder/src/ts-lower.mjs")).href);
            const lowered = frontend.lowerSignalFactory(ts, program, sdkRoot, file.fileName);
            moduleIdentity(path, file.text);
            emit("native-signal", ids.size + textureIds.size + 1, lowered.source, lowered.fingerprint);
        } else {
            const imports = [];
            const forwarded = new Map();
            const exports = exportSymbols(file);
            for (const node of file.statements) {
                if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
                    const dependency = moduleOf(node);
                    if (!node.exportClause) {
                        const id = await visit(dependency, node);
                        for (const [name, candidate] of exportSymbols(dependency)) {
                            if (name === "default" || forwarded.has(name)) continue;
                            const selected = exports.get(name);
                            const target = runtimeTarget(selected);
                            if (target && target === runtimeTarget(candidate)
                                && !selected.declarations?.some(declaration => declaration.getSourceFile() === file)) {
                                forwarded.set(name, [id, text(name)]);
                            }
                        }
                        continue;
                    }
                    if (!ts.isNamedExports(node.exportClause)) unsupported(node, "Namespace re-exports are unsupported");
                    const elements = node.exportClause.elements.filter(element => !element.isTypeOnly && runtimeExport(element));
                    if (!elements.length && node.exportClause.elements.length > 0) continue;
                    const id = await visit(dependency, node);
                    for (const element of elements) {
                        forwarded.set(element.name.text, [id, text((element.propertyName ?? element.name).text)]);
                    }
                    continue;
                }
                if (!ts.isImportDeclaration(node) || node.importClause?.isTypeOnly) continue;
                const clause = node.importClause;
                const named = clause?.namedBindings;
                const elements = named && ts.isNamedImports(named) ? named.elements.filter(element => !element.isTypeOnly) : [];
                if (!clause?.name && named && ts.isNamedImports(named) && elements.length === 0 && named.elements.length > 0) continue;
                const id = addonTexture(node) ?? await visit(moduleOf(node), node);
                const importName = node => fragments ? node : identifier(node);
                if (clause?.name) imports.push(["import", importName(clause.name), id, text("default")]);
                if (named && ts.isNamespaceImport(named)) imports.push(["import-module", importName(named.name), id]);
                for (const element of elements ?? []) {
                    const symbol = checker.getSymbolAtLocation(element.name);
                    const target = checker.getAliasedSymbol(symbol);
                    if (moduleMarker(target)) unsupported(element, "Kumi module declaration must be lowered before linking");
                    if (!target.valueDeclaration || target.valueDeclaration.getSourceFile().isDeclarationFile
                        && !(addon && nativeImageDeclaration(target.valueDeclaration))) {
                        unsupported(element, "Runtime import must name a compiled value export");
                    }
                    imports.push(["import", importName(element.name), id, text((element.propertyName ?? element.name).text)]);
                }
            }
            moduleIdentity(path, file.text);
            const id = ids.size + textureIds.size + 1;
            const cacheable = fragments && !entryPaths.has(path);
            const cached = cacheable && modules.get(path);
            const tape = cacheable && (cached?.tape ?? disk?.read(file));
            if (tape && replayModule(tape, records, id, key => ids.get(key) ?? textureIds.get(key))) {
                if (cached) counters.reused++;
                else counters.restored++;
                report?.replay(cached.report);
                modules.set(path, cached || { tape });
                stack.pop();
                pathsById[id] = path;
                ids.set(path, id);
                return id;
            }
            counters.loweredCount++;
            const start = records.length;
            const checkpoint = report?.checkpoint();
            rememberForwardedRest(file);
            rememberCapturedVariables(file);
            state.scalars = scalarRecords(ts, checker, file);
            state.resultPairs = resultPairs(ts, checker, file, sdkPath);
            validateForwardedRest(file);
            for (const diagnostic of allocationDiagnostics(ts, program, file,
                param => !forwardedRest.has(param) || packedRest.has(param), report?.allocation)) {
                const { node, message, strict } = diagnostic;
                report?.allocation(node, message);
                if (strict) unsupported(node, message);
                const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
                console.warn(`${file.fileName}:${line + 1}:${character + 1}: warning ${message}`);
            }
            emit("module", id);
            if (fragments) {
                // Module locals have no cross-file identity. Start at the same slot in every entry graph.
                state.resetBindings();
            }
            for (const [operation, name, ...operands] of imports) {
                emit(operation, fragments ? identifier(name) : name, ...operands);
            }
            const factory = kumiJsxFactories.get(file.fileName)?.factory ?? jsxPragma(file, "jsx", "factory") ?? options.jsxFactory;
            const leafIds = new Map();
            const leaves = nativeLeaves(ts, checker, file, factory, sdkPath, report, spec => {
                if (!leafIds.has(spec.file)) leafIds.set(spec.file, ids.get(realpathSync(resolve(sdkRoot, spec.file))));
                return leafIds.get(spec.file) !== undefined;
            }, generatedStyle);
            const helpers = new Map();
            for (const [node, { spec, plain, kind, checks, literal, style, dynamic }] of leaves) {
                const id = leafIds.get(spec.file);
                if (id === undefined) continue;
                if (!literal && !helpers.has(spec)) {
                    const name = `b${nextId()}`;
                    emit("import", name, id, text(spec.helper));
                    helpers.set(spec, name);
                }
                if (dynamic && !helpers.has(dynamic)) {
                    const name = `b${nextId()}`;
                    emit("import", name, id, text(dynamic.helper));
                    helpers.set(dynamic, name);
                }
                nativeCalls.set(node, { helper: helpers.get(spec), component: spec.helper === "jsxComponent",
                    plain, kind, checks, literal, style, dynamic: helpers.get(dynamic) });
            }
            const subscriptions = eventCallbacks(ts, checker, file, sdkPath, isDevBuild);
            for (const [node, group] of subscriptions.groups) subscriptionGroups.set(node, group);
            const plans = batchPlans(ts, checker, file, sdkPath).filter(plan => !subscriptions.lifted.has(plan.call));
            const batchHelpers = new Map();
            for (const { kind, inputs } of plans) {
                if (!inputs.length || batchHelpers.has(kind)) continue;
                const id = ids.get(realpathSync(resolve(sdkRoot, "state/setup-store-persistence.ts")));
                if (id !== undefined) {
                    const helper = `b${nextId()}`;
                    batchHelpers.set(kind, helper);
                    emit("import", helper, id, text(kind + "Inputs"));
                }
            }
            for (const [name, forward] of forwarded) emit("re-export", text(name), ...forward);
            for (const sites of componentTemplates(ts, checker, leaves)) {
                const first = sites[0];
                const name = `b${nextId()}`;
                const params = first.args.map(() => `b${nextId()}`);
                emit("binding", "-", name);
                emit("arrow", ...params);
                emit("block", 1);
                emit("return");
                first.args.forEach((attr, i) => templateInputs.set(attr, params[i]));
                jsx(first.root.parent);
                for (const attr of first.args) templateInputs.delete(attr);
                for (const { root, args } of sites) templates.set(root, { name, args });
                report?.template(first.root, sites.length, first.siblings);
            }
            for (const { call, inputs, kind } of plans) {
                const batchHelper = batchHelpers.get(kind);
                if (inputs.length && !batchHelper) continue;
                const arrow = call.arguments[0];
                const name = `b${nextId()}`;
                liftedBatches.set(call, { name, inputs, helper: batchHelper });
                report?.batch(call, inputs.length, kind);
                emit("binding", "-", name);
                emit("arrow", ...inputs.map(identifier));
                if (ts.isBlock(arrow.body)) body(arrow.body, arrow.parameters);
                else {
                    emit("block", 1);
                    returnValue(arrow.body, arrow);
                }
            }
            const spreads = recordSpreads(ts, checker, file);
            for (const node of file.statements) {
                if (spreads.elided.has(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node)) continue;
                if (ts.isClassDeclaration(node) && node.name && moduleMarker(checker.getSymbolAtLocation(node.name))) continue;
                if (ts.isModuleDeclaration(node) && ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Ambient) continue;
                if (typeOnlyNamespace(node)) continue;
                if (ts.isExportDeclaration(node)) {
                    if (node.isTypeOnly || node.moduleSpecifier) continue;
                    if (!node.exportClause || !ts.isNamedExports(node.exportClause)) unsupported(node);
                    for (const element of node.exportClause.elements) {
                        if (element.isTypeOnly) continue;
                        const symbol = runtimeExport(element);
                        if (symbol) emit("export-binding", text(element.name.text), binding(symbol, element));
                    }
                    continue;
                }
                if (ts.isExportAssignment(node) && !node.isExportEquals) {
                    emit("binding", text("default"), `b${nextId()}`);
                    if (!addon) moduleInitializer(node.expression);
                    expression(node.expression);
                    continue;
                }
                if (ts.isVariableStatement(node) && ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Ambient
                    && node.declarationList.declarations.every(({ name, type }) =>
                        type && ts.isTypeOperatorNode(type) && type.operator === K.UniqueKeyword
                        || hostGlobal(checker.getSymbolAtLocation(name)) || nativeMultiFunction(checker.getSymbolAtLocation(name))
                        || addonBinding(checker.getSymbolAtLocation(name)))) continue;
                if (ts.isVariableStatement(node) && node.declarationList.flags & ts.NodeFlags.BlockScoped
                    && !node.modifiers?.some(modifier => modifier.kind !== K.ExportKeyword)) {
                    const exported = node.modifiers?.some(modifier => modifier.kind === K.ExportKeyword);
                    if (exported && !(node.declarationList.flags & ts.NodeFlags.Const)) {
                        unsupported(node, "Exported mutable bindings require a live module export");
                    }
                    for (const declaration of node.declarationList.declarations) {
                        if (!ts.isIdentifier(declaration.name)) {
                            if (!declaration.initializer) unsupported(declaration, "Module bindings require an initializer");
                            if (!addon) moduleInitializer(declaration.initializer);
                            const names = boundIdentifiers(declaration.name);
                            emit("module-locals", ...names.map(identifier));
                            if (exported) for (const name of names) emit("export-binding", text(name.text), identifier(name));
                            emit("module-init");
                            emit("block", 1);
                            localDeclaration(declaration, true);
                            continue;
                        }
                        emit("binding", exported ? text(propertyName(declaration.name)) : "-", identifier(declaration.name));
                        if (declaration.initializer) {
                            if (!addon) moduleInitializer(declaration.initializer);
                            expression(declaration.initializer);
                        } else emit("literal", "nil");
                    }
                    continue;
                }
                if (ts.isClassDeclaration(node) && node.name && !node.modifiers?.some(modifier => modifier.kind !== K.ExportKeyword)) {
                    const exported = node.modifiers?.some(modifier => modifier.kind === K.ExportKeyword);
                    emit("class", exported ? text(node.name.text) : "-", identifier(node.name));
                    classBody(node);
                    continue;
                }
                if (addon && (ts.isExpressionStatement(node) || ts.isIfStatement(node) || ts.isBlock(node)
                    || ts.isIterationStatement(node, false) || ts.isSwitchStatement(node) || ts.isThrowStatement(node) || ts.isTryStatement(node))) {
                    emit("module-init");
                    emit("block", 1);
                    statement(node);
                    continue;
                }
                if (!ts.isFunctionDeclaration(node)) unsupported(node, "Module scope accepts imports, types and declarations with native lowering");
                if (!node.body) continue;
                const defaultExport = node.modifiers?.some(modifier => modifier.kind === K.DefaultKeyword);
                if ((!node.name && !defaultExport) || node.asteriskToken || node.modifiers?.some(modifier =>
                    modifier.kind !== K.ExportKeyword && modifier.kind !== K.DefaultKeyword)) unsupported(node);
                const exported = node.modifiers?.some(modifier => modifier.kind === K.ExportKeyword);
                const usesSelf = functionHasSelf(node);
                const key = defaultExport ? "default" : exported ? node.name.text : undefined;
                const name = node.name ? identifier(node.name) : `b${nextId()}`;
                if (key === "createSetupStoreView" && sdkPath(node) === "state/setup-store-view.ts") {
                    emit("binding", text(key), name);
                    emit("global", "setupStoreView");
                    continue;
                }
                const params = parameters(node.parameters, usesSelf);
                emit(usesSelf ? "function-self" : "function", key === undefined ? "-" : text(key),
                    name, ...params);
                if (!emitCanonicalReveal(node, exports, params)) body(node.body, node.parameters);
            }
            emit("end-module");
            if (cacheable) {
                const tape = captureModule(records, start, pathsById);
                modules.set(path, { tape, report: report?.snapshot(checkpoint, file) });
                disk?.store(file, tape);
            }
        }
        stack.pop();
        const id = ids.size + textureIds.size + 1;
        pathsById[id] = path;
        ids.set(path, id);
        return id;
    }

    return visit;
}
