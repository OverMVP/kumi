import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(resolve("package.json"));
const ts = require("typescript");
const [entry, workspace, sdk, tsconfig, mode, link, assets, pack, checkAssets, fragments] = process.argv.slice(2);
const workspaceRoot = realpathSync(workspace);
const sdkRoot = realpathSync(sdk);
const { nativeLeaves } = await import(pathToFileURL(resolve(sdkRoot, "builder/native-jsx.mjs")).href);
const { stableName } = await import(pathToFileURL(resolve(sdkRoot, "builder/jsx-bindings.mjs")).href);
const { componentTemplates } = await import(pathToFileURL(resolve(sdkRoot, "builder/jsx-templates.mjs")).href);
const { batchPlans } = await import(pathToFileURL(resolve(sdkRoot, "builder/batch-plans.mjs")).href);
const { eventCallbacks } = await import(pathToFileURL(resolve(sdkRoot, "builder/event-callbacks.mjs")).href);
const { createExpressionEmitter } = await import(pathToFileURL(resolve(sdkRoot, "builder/lower-expression.mjs")).href);
const { createModuleVisitor } = await import(pathToFileURL(resolve(sdkRoot, "builder/module-visitor.mjs")).href);
const { moduleResolution } = await import(pathToFileURL(resolve(sdkRoot, "builder/module-resolution.mjs")).href);
const { readableHost } = await import(pathToFileURL(resolve(sdkRoot, "builder/readable-host.mjs")).href);
const { createStatementEmitter } = await import(pathToFileURL(resolve(sdkRoot, "builder/lower-statements.mjs")).href);
const { textureOutput } = await import(pathToFileURL(resolve(sdkRoot, "builder/texture-output.mjs")).href);
const entries = [entry, ...process.argv.slice(12)];
const reportDir = process.env.KUMI_JSX_REPORT;
const sourceSites = reportDir ? new Map() : undefined;
const entryPath = realpathSync(entry);
// SDK fixtures compile like an addon. Their ambient `declare` mocks bind to Lua globals.
const testMode = mode === "test";
const addon = mode === "addon" || testMode;
const textureCompression = mode === "addon" ? JSON.parse(process.env.KUMI_TEXTURE_COMPRESSION || "[]") : [];
const releaseAddon = mode === "addon" && process.env.KUMI_ADDON_MODE === "release";
const rootSources = resolve(workspaceRoot, "src");
const rootEntry = relative(resolve(rootSources, "app"), entryPath);
const generatedLazyEntry = relative(resolve(workspaceRoot, "build/kumi/plugins"), entryPath);
const usesRootSources = [rootEntry, generatedLazyEntry].some(path => path !== "" && !isAbsolute(path)
    && path.split(/[\\/]/)[0] !== "..");
const addonSources = usesRootSources ? rootSources : resolve(workspaceRoot, "dev/uikit/src");
const addonPlatform = resolve(addonSources, "platform/ui-globals.d.ts");
const options = { strict: true, noEmit: true, target: ts.ScriptTarget.ES2020, types: [] };
const display = {
    getCurrentDirectory: ts.sys.getCurrentDirectory, getCanonicalFileName: name => name, getNewLine: () => "\n",
};
let declarations = [];

function diagnostics(errors) {
    if (errors.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(errors, display).trimEnd());
}

if (tsconfig) {
    const config = ts.getParsedCommandLineOfConfigFile(tsconfig, {}, {
        ...ts.sys, onUnRecoverableConfigFileDiagnostic: diagnostic => diagnostics([diagnostic]),
    });
    diagnostics(config.errors);
    Object.assign(options, config.options, { noEmit: true });
    declarations = config.fileNames.filter(file => file.endsWith(".d.ts"));
}

const { sdkIdentity } = await import(pathToFileURL(resolve(sdkRoot, "builder/sdk-identity.mjs")).href);
const { entryState } = await import(pathToFileURL(resolve(sdkRoot, "builder/entry-state.mjs")).href);
const identities = new WeakMap();
function identity(program) {
    if (!identities.has(program)) identities.set(program, sdkIdentity(ts, sdkRoot));
    return identities.get(program);
}

const kumiJsxFactories = new Map();

function jsxPragma(file, key, argument) {
    const found = file.pragmas.get(key);
    return (Array.isArray(found) ? found[0] : found)?.arguments[argument];
}

function withKumiJsx(file, source) {
    if (options.jsx !== ts.JsxEmit.ReactJSX || !file.fileName.endsWith(".tsx")) return source;
    const runtime = jsxPragma(file, "jsxruntime", "runtime");
    const importSource = jsxPragma(file, "jsximportsource", "factory") ?? options.jsxImportSource;
    if (runtime === "classic" || importSource !== "@kumi/core") return source;
    function hasJsx(node) {
        return ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)
            || ts.forEachChild(node, hasJsx);
    }
    if (!hasJsx(file)) return source;
    let suffix = 0;
    while (source.includes("__kumiCreateElement" + suffix) || source.includes("__kumiFragment" + suffix)) suffix += 1;
    const factory = "__kumiCreateElement" + suffix;
    const fragment = "__kumiFragment" + suffix;
    kumiJsxFactories.set(file.fileName, { factory, fragment });
    // Imports are hoisted. Append the aliases to preserve source diagnostic positions.
    return source + `\nimport { createElement as ${factory}, Fragment as ${fragment} } from "@kumi/core";\n`;
}

async function checkedProgram() {
    const paths = [...entries, ...declarations];
    const host = ts.createCompilerHost(options);
    const frontend = name => import(pathToFileURL(resolve(sdkRoot, `builder/${name}.mjs`)).href);
    if (addon) {
        const { useNativeRoutes } = await frontend("native-routes");
        useNativeRoutes(ts, host, resolve(addonSources, "app/routes"));
    }
    const original = ts.createProgram(paths, options, host);
    diagnostics(ts.getPreEmitDiagnostics(original));
    if (sourceSites) {
        for (const file of original.getSourceFiles()) {
            if (!file.fileName.endsWith(".tsx")) continue;
            const sites = [];
            function visit(node) {
                if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
                    sites.push({ tag: node.tagName.getText(file), ...file.getLineAndCharacterOfPosition(node.getStart(file)) });
                }
                ts.forEachChild(node, visit);
            }
            visit(file);
            sourceSites.set(file.fileName, sites);
        }
    }
    const candidates = original.getSourceFiles().filter(file => !file.isDeclarationFile && compilerOwnsPath(file.fileName)
        && (file.text.includes("@") || file.text.includes("secureSnippet") || file.fileName.endsWith(".tsx"))).map(file => file.fileName);
    if (!candidates.length) return original;
    const [{ transformSecureSnippets }, { transformModuleDeclarations }, { transformJsx }] = await Promise.all([
        frontend("secure-snippet"), frontend("module-declarations"), frontend("jsx-lists"),
    ]);
    const canonical = path => host.getCanonicalFileName(resolve(path));
    const changes = new Map();
    const read = host.readFile;
    host.readFile = file => changes.get(canonical(file)) ?? read(file);
    for (const path of candidates) {
        const file = original.getSourceFile(path);
        const source = transformSecureSnippets(ts, path, file.text, { program: original, isMarkerSymbol: identity(original).secureSnippetMarker });
        if (source !== undefined) changes.set(canonical(path), source);
    }
    const firstSecured = changes.size ? ts.createProgram(paths, options, host) : original;
    // Inline computed bindings become getter refs while the type checker still matches the source text.
    const { transformJsxGetters } = await frontend("jsx-getters");
    let derivedBindings = false;
    for (const path of candidates) {
        const file = firstSecured.getSourceFile(path);
        if (file === undefined) continue;
        // Resolve the binding helper from the selected SDK without exposing it through the public barrel.
        const helper = relative(dirname(path), resolve(sdkRoot, "src/reactivity")).replaceAll("\\", "/");
        const bindingModule = isAbsolute(helper) || helper.startsWith(".") ? helper : "./" + helper;
        const source = transformJsxGetters(ts, path, file.text, {
            program: firstSecured, isComputedSymbol: identity(firstSecured).computedMarker, bindingModule,
        });
        if (source === undefined) continue;
        derivedBindings = true;
        changes.set(canonical(path), source);
    }
    const secured = derivedBindings ? ts.createProgram(paths, options, host) : firstSecured;
    let rewritten = false;
    for (const path of candidates) {
        const file = secured.getSourceFile(path);
        if (file === undefined) continue;
        const declared = transformModuleDeclarations(ts, path, file.text, {
            program: secured, rejectUnknown: true, isMarkerSymbol: identity(secured).moduleMarker,
        }) ?? file.text;
        const source = withKumiJsx(file, transformJsx(ts, path, declared) ?? declared);
        if (source === file.text) continue;
        rewritten = true;
        changes.set(canonical(path), source);
    }
    const lowered = rewritten ? ts.createProgram(paths, options, host) : secured;
    if (lowered !== original) diagnostics(ts.getPreEmitDiagnostics(lowered));
    return lowered;
}

function inRoot(root, file) {
    const path = relative(root, file);
    return !isAbsolute(path) && path.split(/[\\/]/)[0] !== "..";
}

function compilerOwnsPath(path) {
    const root = inRoot(sdkRoot, path) ? sdkRoot : workspaceRoot;
    return inRoot(root, path) && !relative(root, path).split(/[\\/]/).some(part => part.toLowerCase() === "node_modules");
}

const checkingAt = performance.now();
const program = await checkedProgram();
const { sdkPath, absolutePath, moduleMarker } = identity(program);
const checkedAt = performance.now();
const { directRestUse, allocationDiagnostics } = await import(pathToFileURL(resolve(sdkRoot, "builder/allocation-diagnostics.mjs")).href);
const { storeWriteIssue } = await import(pathToFileURL(resolve(sdkRoot, "builder/store-writes.mjs")).href);
const { recordSpreads } = await import(pathToFileURL(resolve(sdkRoot, "builder/record-spreads.mjs")).href);
const checker = program.getTypeChecker();
const { searchCompiler, emitSearchPlan } = await import(pathToFileURL(resolve(sdkRoot, "builder/search-index.mjs")).href);
const staticSearch = program.getSourceFiles().some(file => file.fileName.replaceAll("\\", "/").endsWith("/search/index.ts"))
    ? await searchCompiler(ts) : undefined;
const { SyntaxKind: K, TypeFlags: T } = ts;
const { captureModule, replayModule, incrementalIR } = await import(pathToFileURL(resolve(sdkRoot, "builder/module-ir.mjs")).href);
const entryPaths = new Set(entries.map(path => realpathSync(path)));
const modules = new Map(), textures = new Map();
let conversionMs = 0, restoredTextures = 0;
let disk;
const counters = { reused: 0, restored: 0, loweredCount: 0 };
if (fragments && mode === "addon" && !reportDir && process.env.KUMI_BUILD_CACHE === "1") {
    try { disk = incrementalIR(ts, program, workspaceRoot, sdkRoot, releaseAddon ? "release" : "dev"); }
    catch (error) { console.warn("Kumi IR cache bypassed:", error.message); }
}
function writeEntry(records, index) {
    const started = performance.now();
    // Defer conversion until release liveness has dropped dev-only assets.
    for (let i = 0; i < records.length; i++) {
        if (!records[i].startsWith("addon-texture\t")) continue;
        const [kind, id, encoded] = records[i].split("\t");
        const image = textures.get(encoded);
        if (!image.result) {
            const { source, hash, path, format } = image;
            const cache = checkAssets ? undefined : disk;
            image.result = textureOutput(image, assets, cache, process.env.KUMI_ADDON_TARGET, forever => {
                const args = ["image", "-", "--image-output", resolve(assets, path)];
                if (forever) args.push("--forever-texture");
                if (format === "tga") args.push("--image-input-tga");
                if (checkAssets) args.push("--check");
                const input = readFileSync(source);
                if (createHash("sha256").update(input).digest("hex") !== hash) throw new Error("Texture changed during compilation: " + source);
                return execFileSync(pack, args, { input, encoding: "utf8", windowsHide: true });
            });
            if (image.result.restored) restoredTextures++;
        }
        const { output, dimensions } = image.result;
        // A linked module's cache identity and runtime path describe the same file.
        if (output !== image.path && records[i - 1].startsWith("linked-module\t")) {
            const key = Buffer.from("asset/" + output, "utf8").toString("hex");
            records[i - 1] = ["linked-module", key, image.hash].join("\t");
        }
        records[i] = [kind, id, Buffer.from(output, "utf8").toString("hex"), dimensions].join("\t");
    }
    conversionMs += performance.now() - started;
    if (index) process.stdout.write("\0");
    process.stdout.write(records.join("\n") + "\n");
}
if (releaseAddon) {
    const { shakeIR } = await import(pathToFileURL(resolve(sdkRoot, "builder/shake-ir.mjs")).href);
    const graphs = [];
    for (const [index, path] of entries.entries()) graphs.push(await emitEntry(path, index));
    shakeIR(graphs).forEach(writeEntry);
} else {
    for (const [index, path] of entries.entries()) writeEntry(await emitEntry(path, index), index);
}
if (process.env.KUMI_BUILD_TIMING) {
    console.error(`Kumi modules lowered ${counters.loweredCount}, reused ${counters.reused}, restored ${counters.restored}`);
    console.error(`Kumi textures ${Math.round(conversionMs)} ms, restored ${restoredTextures}`);
}
try { disk?.save(); } catch (error) { console.warn("Kumi IR cache write skipped:", error.message); }

async function emitEntry(entry, index) {
const loweringAt = performance.now();
const entryPath = realpathSync(entry);
const state = entryState();
const {
    nativeCalls, templates, templateInputs, liftedBatches,
    records, emit, text, bindings, forwardedRest, packedRest,
    delayedReferences, capturedVariables, patternParameters, addonSourceFiles, nextId,
} = state;

function unsupported(node, message = `${K[node.kind]} is outside the Kumi compiler subset`) {
    const file = node.getSourceFile();
    const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
    throw new Error(`${file.fileName}:${line + 1}:${character + 1}: ${message}`);
}

function propertyName(node) {
    if (!ts.isIdentifier(node) && !ts.isStringLiteral(node)) unsupported(node, "Expected a literal property name");
    return node.text;
}

function binding(symbol, node) {
    if (symbol === undefined) unsupported(node, "Unresolved value symbol");
    const declaration = symbol.valueDeclaration;
    // The checker exposes distinct symbols for the field and the lexical binding of a parameter property.
    const key = declaration && ts.isParameter(declaration) && ts.isIdentifier(declaration.name) ? declaration : symbol;
    if (!bindings.has(key)) bindings.set(key, `b${nextId()}`);
    return bindings.get(key);
}

function identifier(node) {
    if (!ts.isIdentifier(node)) unsupported(node, "Expected an identifier");
    const symbol = checker.getSymbolAtLocation(node);
    if (!symbol?.declarations?.some(declaration => declaration.getSourceFile() === node.getSourceFile())) {
        unsupported(node, "Expected a local value symbol");
    }
    return binding(symbol, node);
}

const hostGlobals = new Map([
    ["pcall", ["wow/protect.ts"]],
    ["xpcall", ["wow/protect.ts"]],
    ["_G", ["wow/native.ts"]],
    ["issecretvalue", ["wow/native.ts"]],
    ["rawget", ["wow/lua-table.ts", "wow/frames.ts", "wow/native-hooks.ts", "wow/secure-transaction.ts", "wow/aura-slot-registration.ts"]],
    ["rawset", ["wow/lua-table.ts", "wow/frames.ts", "wow/native-hooks.ts", "wow/secure-transaction.ts", "wow/aura-slot-registration.ts"]],
    ["getmetatable", ["wow/native-placement.ts", "wow/structural-equals.ts"]],
    ["collectgarbage", ["wow/profiler.ts"]],
    ["setmetatable", ["wow/lua-table.ts", "wow/native-hooks.ts", "wow/readable-api.ts"]],
    ["error", ["wow/readable-api.ts"]],
    ["string", ["wow/lua-string.ts"]],
    ["CreateFrame", ["wow/frames.ts"]],
    ["GameFontNormal", ["wow/view-editbox.ts"]],
    ["rawequal", ["wow/view-bindings.ts"]],
    ["DoReadyCheck", ["wow/index.ts"]],
    ["pairs", ["wow/special-window.ts"]],
    ["table", ["wow/special-window.ts"]],
    ["type", ["wow/special-window.ts"]],
    ["tonumber", ["wow/aura-countdown.ts", "wow/number-input.ts"]],
]);

const addonHostGlobals = new Set([
    "_G", "assert", "collectgarbage", "coroutine", "date", "error", "getmetatable", "ipairs", "loadstring", "math", "next", "pairs", "pcall",
    "print", "rawequal", "rawget", "rawset", "select", "setfenv", "setmetatable", "string", "table", "time", "tonumber", "tostring", "type", "unpack", "xpcall",
    "C_AddOns", "C_ChallengeMode", "C_Timer", "ChatFrame1", "ChatTypeInfo", "CreateFont", "DEFAULT_CHAT_FRAME", "EnumerateFrames", "GetAddOnMetadata",
    "GetInstanceInfo", "GetLocale", "GetNormalizedRealmName", "GetPlayerInfoByGUID", "GetRealmName", "InCombatLockdown", "IsInGroup",
    "LibStub", "ReloadUI", "STANDARD_TEXT_FONT", "UIParent", "UNKNOWN", "UNKNOWNOBJECT", "UnitClass", "UnitExists", "UnitFullName",
    "UnitGUID", "UnitGroupRolesAssigned", "UnitIsUnit", "UnitName", "UnitNameFromGUID", "debugstack", "geterrorhandler", "hooksecurefunc",
    "issecretvalue", "strsplit", "wipe",
]);

function hostGlobal(symbol) {
    const sources = hostGlobals.get(symbol?.name);
    const addonHost = addon && (addonHostGlobals.has(symbol?.name) || testMode && symbol?.name !== undefined);
    if (!sources && !addonHost) return false;
    const declarations = symbol.declarations?.filter(declaration => !ts.isTypeAliasDeclaration(declaration) && !ts.isInterfaceDeclaration(declaration));
    return declarations?.length && declarations.every(declaration => {
        const externalFunction = ts.isFunctionDeclaration(declaration) && !declaration.body;
        if (!externalFunction && !ambientVariable(declaration)) return false;
        const path = absolutePath(declaration);
        if (sources?.includes(sdkPath(declaration))) return true;
        if (!addonHost || !addonOwnsPath(path)) return false;
        if (!externalFunction) return true;
        const [receiver] = declaration.parameters;
        return receiver && ts.isIdentifier(receiver.name) && receiver.name.text === "this" && receiver.type?.kind === K.VoidKeyword;
    });
}

function ambientVariable(declaration) {
    return declaration && ts.isVariableDeclaration(declaration)
        && ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient;
}

function addonBinding(symbol) {
    const declaration = symbol?.valueDeclaration;
    if (!ambientVariable(declaration)) return;
    const path = absolutePath(declaration);
    if (symbol.name === "kumiAddonTable" && sdkPath(declaration) === "wow/addon-manifest.ts") {
        return addon ? "addonApp" : "nil";
    }
    if (!addon) return;
    if (path === entryPath) {
        if (symbol.name === "addonName") return "addonName";
        if (symbol.name === "addonTable") return "addonTable";
    }
    if (symbol.name === "KumiUI" && addonOwnsPath(path)) return "addonApp";
    if (relative(addonPlatform, path) === "") {
        if (symbol.name === "t") return "addonLocale";
        if (symbol.name === "UI") return "addonUi";
    }
}

function nativeLuaDeclaration(declaration) {
    const file = declaration?.getSourceFile();
    return file?.isDeclarationFile && /(?:^|[/\\])native-lua\.d\.ts$/.test(file.fileName)
        && sdkPath(file)
        === "builder/native-lua.d.ts";
}

function nativeMultiFunction(symbol) {
    const declaration = symbol?.valueDeclaration;
    if (symbol?.name !== "$multi" || !declaration || !ts.isVariableDeclaration(declaration)
        || !(ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient)) return false;
    if (nativeLuaDeclaration(declaration)) return true;
    const file = sdkPath(declaration);
    if (!["wow/class-colors.ts", "wow/cursor.ts", "wow/map-position.ts", "wow/readable-api.ts"].includes(file)) return false;
    const marker = checker.getTypeOfSymbolAtLocation(symbol, declaration).getProperty("__tstlExtension");
    return marker && checker.getTypeOfSymbolAtLocation(marker, declaration).value === "MultiFunction";
}

function variableDeclaration(symbol) {
    let node = symbol?.valueDeclaration;
    while (node && ts.isBindingElement(node)) node = node.parent.parent;
    if (node && ts.isVariableDeclaration(node) && node.parent.flags & ts.NodeFlags.BlockScoped) return node;
}

function rememberCapturedVariables(file) {
    function inspect(node, owner) {
        if (ts.isTypeNode(node)) return;
        if (ts.isFunctionLike(node)) owner = node;
        if (owner && ts.isIdentifier(node)) {
            const symbol = ts.isShorthandPropertyAssignment(node.parent)
                ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
            const declaration = variableDeclaration(symbol);
            if (declaration && declaration.getSourceFile() === file && owner.end <= declaration.getStart(file)) {
                capturedVariables.add(declaration);
                delayedReferences.add(node);
            }
        }
        ts.forEachChild(node, child => { inspect(child, owner); });
    }
    inspect(file);
}

function reference(symbol, node) {
    if (symbol?.name === "Infinity" && symbol.declarations?.some(declaration =>
        program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) return emit("global", "math.huge");
    if (symbol?.name === "NaN" && symbol.declarations?.some(declaration =>
        program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) return emit("literal", "nan");
    if (symbol?.name === "String" && symbol.declarations?.some(declaration =>
        program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) {
        return emit("global", "tostring");
    }
    if (symbol?.name === "Number" && symbol.declarations?.some(declaration =>
        program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) return emit("global", "numberValue");
    if (hostGlobal(symbol)) return emit("host-global", symbol.name);
    const addonGlobal = addonBinding(symbol);
    if (addonGlobal === "nil") return emit("literal", "nil");
    if (addonGlobal) return emit("addon-global", addonGlobal);
    if (addon && symbol?.name === "$vararg" && nativeLuaDeclaration(symbol.valueDeclaration) && absolutePath(node) === entryPath) {
        return emit("addon-global", "addonArgs");
    }
    if (symbol?.declarations?.some(declaration => ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient)) {
        unsupported(node, "Ambient value has no native host binding");
    }
    const file = node.getSourceFile();
    if (!symbol?.declarations?.some(declaration => declaration.getSourceFile() === file)) {
        unsupported(node, "Value requires a local declaration or named import");
    }
    if (symbol.flags & ts.SymbolFlags.Alias && !bindings.has(symbol)) {
        unsupported(node, "Value requires a runtime import");
    }
    if (moduleMarker(symbol)) unsupported(node, "Kumi module declaration must be lowered before linking");
    const declaration = variableDeclaration(symbol);
    if (declaration && declaration.getStart(file) > node.getStart(file) && !delayedReferences.has(node)) {
        unsupported(node, "Local binding must be declared before it is referenced");
    }
    emit("ref", binding(symbol, node));
}

// True when every value of the type is truthy in Lua: never nil or false. Lua treats 0 and "" as true.
function luaAlwaysTruthy(input) {
    const type = nativeBase(input);
    if (type.isUnion()) return type.types.every(luaAlwaysTruthy);
    if (type.isIntersection()) {
        return !type.types.some(part => part.flags & T.BooleanLike) && type.types.some(luaAlwaysTruthy);
    }
    if (type.flags & (T.Any | T.Unknown | T.Null | T.Undefined | T.Void | T.Never | T.BooleanLike | T.TypeParameter)) return false;
    return Boolean(type.flags & (T.NumberLike | T.StringLike | T.BigIntLike | T.ESSymbolLike)) || luaTableValue(type);
}

function secretBranded(type) {
    return type.getProperties().some(property => String(property.escapedName).startsWith("__@secret"));
}

/** Structural object types can include booleans through shared methods such as toString. */
function luaTableValue(type) {
    return Boolean(type.flags & (T.Object | T.NonPrimitive)) && !secretBranded(type)
        && !checker.isTypeAssignableTo(checker.getFalseType(), type);
}

function luaNullishOr(type) {
    if (type.isUnion()) return type.types.every(luaNullishOr);
    if (type.isIntersection()) {
        return !type.types.some(part => (part.flags & T.BooleanLike) || secretBranded(part)) && type.types.some(luaNullishOr);
    }
    if (type.flags & T.TypeParameter) {
        const constraint = checker.getBaseConstraintOfType(type);
        return constraint !== undefined && constraint !== type && luaNullishOr(constraint);
    }
    // Keep opaque, unconstrained generic and false-capable types on the nil-check path.
    return Boolean(type.flags & (T.NumberLike | T.StringLike | T.Null | T.Undefined | T.Void))
        || type.flags === T.BooleanLiteral && type.intrinsicName === "true"
        || luaTableValue(type);
}

function luaTruthValue(input) {
    const type = nativeBase(input);
    if (type.isUnionOrIntersection()) return type.types.every(luaTruthValue);
    return Boolean(type.flags & (T.BooleanLike | T.Undefined | T.Null | T.Void | T.Never | T.Object | T.NonPrimitive)
        || type.isStringLiteral() && type.value !== "" || type.isNumberLiteral() && type.value !== 0
        || type.getCallSignatures().length > 0);
}

function booleanCondition(node) {
    const type = checker.getTypeAtLocation(node);
    if (!addonSource(node) && !luaTruthValue(type)) {
        unsupported(node, "Use an explicit comparison in a condition");
    }
    expression(node);
}

function body(node, params = []) {
    statements(ts.isBlock(node) ? node.statements : [node], parameterPrelude(params));
}

function canonicalReveal(declaration, guard) {
    if (!declaration || !ts.isFunctionDeclaration(declaration) || declaration.name?.text !== "reveal"
        || !declaration.body || declaration.parameters.length !== 1) return false;
    const file = declaration.getSourceFile();
    if (sdkPath(file) !== "wow/native.ts"
        || !guard?.body || !ts.isFunctionDeclaration(guard) || guard.getSourceFile() !== file) return false;

    // The Rust lowering inlines this exact pair, including its single read of the host predicate.
    // A changed SDK body uses ordinary function emission.
    const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
    const source = [guard, declaration].map(node => printer.printNode(ts.EmitHint.Unspecified, node, file)).join("\n");
    if (createHash("sha256").update(source).digest("hex") !== "b37a4d648682becadede60fa3a88813830eb3c65cac2a1d2acc23d1a320fdd1b") return false;
    const callee = declaration.body.statements[0].expression.condition.expression;
    const predicate = guard.body.statements[0].declarationList.declarations[0].initializer;
    return checker.getSymbolAtLocation(callee)?.valueDeclaration === guard
        && hostGlobal(checker.getSymbolAtLocation(predicate));
}

function emitCanonicalReveal(declaration, exports, params) {
    if (params.length !== 1 || exports.get("reveal")?.valueDeclaration !== declaration
        || !canonicalReveal(declaration, exports.get("isSecret")?.valueDeclaration)) return false;

    emit("block", 1);
    emit("return-wow-reveal", params[0]);
    return true;
}

function parameters(nodes, usesSelf = false) {
    const names = [];
    for (const param of nodes) {
        if (ts.isIdentifier(param.name) && param.name.text === "this") {
            if (!usesSelf && !(checker.getTypeAtLocation(param).flags & T.Void)) unsupported(param, "A declared function must use this: void");
            continue;
        }
        const name = parameterName(param);
        const rest = forwardedRest.has(param) ? packedRest.has(param) ? "forwarded-rest" : "direct-rest" : "rest";
        names.push(param.dotDotDotToken ? `${rest}:${name}` : name);
    }
    return names;
}

function parameterName(param) {
    if (ts.isIdentifier(param.name)) return identifier(param.name);
    if (!patternParameters.has(param)) patternParameters.set(param, `b${nextId()}`);
    return patternParameters.get(param);
}

function parameterPrelude(params) {
    const steps = [];
    for (const param of params) {
        if (param.initializer) steps.push(() => {
            emit("nil-assign", parameterName(param));
            expression(param.initializer);
        });
        if (ts.isIdentifier(param.name)) continue;
        const read = () => emit("ref", parameterName(param));
        if (ts.isObjectBindingPattern(param.name)) {
            steps.push(() => bindObject(param.name, read, () => isOwnedRecord(checker.getTypeAtLocation(param))));
        } else {
            if (!nativeArrayReference(param.name) && !knownTuple(checker.getTypeAtLocation(param)) && !param.dotDotDotToken) {
                unsupported(param, "A destructured parameter requires a native tuple or record");
            }
            steps.push(() => bindTuple(param.name, read));
        }
    }
    return steps;
}

function valueSymbol(node) {
    const symbol = checker.getSymbolAtLocation(node);
    return symbol?.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

const readableOverrides = new WeakMap();

function sdkVariable(symbol, name, path) {
    const declaration = symbol?.valueDeclaration;
    return symbol?.name === name && declaration && ts.isVariableDeclaration(declaration)
        && sdkPath(declaration) === path
        && (declaration.parent.flags & ts.NodeFlags.Const) !== 0 ? declaration : undefined;
}

// Match the SDK declaration, including aliased imports. Never fold an addon's own devBuild variable.
function isDevBuild(node) {
    return ts.isIdentifier(node) && sdkVariable(valueSymbol(node), "devBuild", "src/dev-build.ts") !== undefined;
}

function nativeClass(node) {
    const declaration = valueSymbol(ts.isPropertyAccessExpression(node) ? node.name : node)?.valueDeclaration;
    return declaration && ts.isClassDeclaration(declaration) && ts.isSourceFile(declaration.parent)
        && !declaration.getSourceFile().isDeclarationFile;
}

function classMethodUsesSelf(declaration) {
    if (!declaration || !ts.isMethodDeclaration(declaration) || !ts.isClassDeclaration(declaration.parent)) return false;
    const receiver = checker.getSignatureFromDeclaration(declaration)?.thisParameter;
    if (receiver) return !(checker.getTypeOfSymbolAtLocation(receiver, declaration).flags & T.Void);
    return addonMethodUsesSelf(declaration, declaration) !== false;
}

function nativeLuaStringCall(node, method) {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)
        || node.expression.name.text !== method) return false;
    const declaration = valueSymbol(node.expression.expression)?.valueDeclaration;
    return declaration && ts.isVariableDeclaration(declaration) && declaration.name.getText() === "luaString"
        && sdkPath(declaration) === "wow/lua-string.ts";
}

const classModifiers = [K.PublicKeyword, K.PrivateKeyword, K.ProtectedKeyword, K.ReadonlyKeyword];

function classBody(node) {
    const fields = [];
    const methods = [];
    let constructor;
    const base = node.heritageClauses?.find(clause => clause.token === K.ExtendsKeyword)?.types[0]?.expression;
    if (base && !nativeClass(base)) unsupported(node, "Class inheritance requires a declared native base class");
    for (const member of node.members) {
        if (ts.isSemicolonClassElement(member)) continue;
        if (member.modifiers?.some(modifier => !classModifiers.includes(modifier.kind)
            && !(modifier.kind === K.StaticKeyword && ts.isMethodDeclaration(member)))) unsupported(member);
        if (ts.isConstructorDeclaration(member) && member.body && !constructor) constructor = member;
        else if (ts.isPropertyDeclaration(member)) fields.push(member);
        else if ((ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member))
            && member.body && !member.asteriskToken) methods.push(member);
        else unsupported(member);
    }
    emit("class-body", text(node.name.text), methods.length, base ? 1 : 0);
    if (base) expression(base);
    for (const member of methods) {
        const method = ts.isGetAccessorDeclaration(member) ? "getter"
            : ts.isSetAccessorDeclaration(member) ? "setter"
            : member.modifiers?.some(modifier => modifier.kind === K.StaticKeyword) ? "static-method" : "method";
        const receiver = member.parameters[0];
        const explicit = receiver && ts.isIdentifier(receiver.name) && receiver.name.text === "this";
        const params = explicit ? member.parameters.slice(1) : member.parameters;
        const free = ts.isMethodDeclaration(member) ? !classMethodUsesSelf(member) : explicit && receiver.type?.kind === K.VoidKeyword;
        if (free && (method === "getter" || method === "setter")) unsupported(receiver, "A native accessor requires a receiver");
        emit(free ? `free-${method}` : method, text(propertyName(member.name)), ...parameters(params));
        body(member.body, params);
    }
    const params = constructor?.parameters ?? [];
    const parameterFields = params.filter(param => param.modifiers?.some(modifier => classModifiers.includes(modifier.kind)));
    const constructorParameters = base && !constructor ? [`forwarded-rest:b${nextId()}`] : parameters(params);
    emit("constructor", fields.length + parameterFields.length, ...constructorParameters);
    statements([], parameterPrelude(params));
    let constructorBody = constructor?.body.statements ?? [];
    if (base) {
        if (constructor) {
            const first = constructorBody[0];
            const call = first && ts.isExpressionStatement(first) && first.expression;
            if (!call || !ts.isCallExpression(call) || call.expression.kind !== K.SuperKeyword) {
                unsupported(constructor, "A derived constructor must start with its super call");
            }
            emit("super-init", call.arguments.length);
            callArguments(call.arguments);
            constructorBody = constructorBody.slice(1);
        } else emit("super-forward");
    }
    const defineFields = options.useDefineForClassFields ?? (options.target >= ts.ScriptTarget.ES2022);
    const fieldOperation = defineFields && base ? "define-class-field" : "class-field";
    const parameterInitializers = () => {
        for (const param of parameterFields) {
            emit(fieldOperation, text(propertyName(param.name)));
            emit("ref", identifier(param.name));
        }
    };
    if (!defineFields) parameterInitializers();
    for (const field of fields) {
        emit(fieldOperation, text(propertyName(field.name)));
        if (field.initializer) expression(field.initializer);
        else emit("literal", "nil");
    }
    if (defineFields) parameterInitializers();
    statements(constructorBody);
}

function collectionConstructor(node) {
    if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression)) return;
    const symbol = checker.getSymbolAtLocation(node.expression);
    if (["Map", "Set", "WeakMap"].includes(symbol?.name) && symbol.declarations?.some(declaration =>
        program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) return symbol.name.toLowerCase();
}

function rawTableConstruction(node) {
    if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression)) return false;
    const symbol = valueSymbol(node.expression);
    return ["LuaMap", "LuaSet", "LuaTable"].includes(symbol?.name) && nativeLuaDeclaration(symbol.valueDeclaration);
}

const rawTableArity = { get: 1, has: 1, set: 2, add: 1, delete: 1, length: 0, isEmpty: 0 };

function rawTableMember(declaration) {
    if (!declaration || !ts.isMethodSignature(declaration) || !nativeLuaDeclaration(declaration)) return;
    const name = propertyName(declaration.name);
    if (Object.hasOwn(rawTableArity, name)) return name;
}

function rawTableOperation(node, declaration, discard) {
    const operation = rawTableMember(declaration);
    if (!operation) return false;
    const member = node.expression;
    const optional = ts.isPropertyAccessExpression(member) && member.questionDotToken && !node.questionDotToken
        && !(member.expression.flags & ts.NodeFlags.OptionalChain);
    if (!ts.isPropertyAccessExpression(member) || !optional && node.flags & ts.NodeFlags.OptionalChain
        || node.arguments.length !== rawTableArity[operation] || node.arguments.some(ts.isSpreadElement)) {
        unsupported(node, "Lua table operations require a direct call with an explicit receiver");
    }
    if (!optional && discard && ["set", "add", "delete"].includes(operation)) {
        emit("table-write");
        expression(member.expression);
        expression(node.arguments[0]);
        if (operation === "set") expression(node.arguments[1]);
        else emit("literal", operation === "add" ? "true" : "nil");
        return true;
    }
    if (discard) emit("effect-value");
    emit(optional ? "optional-raw-table" : "raw-table", operation);
    expression(member.expression);
    for (const arg of node.arguments) expression(arg);
    return true;
}

function nativeLuaIteration(node) {
    const brand = checker.getTypeAtLocation(node).getProperty("__kumiLuaIteration");
    if (!brand?.declarations?.length || !brand.declarations.every(nativeLuaDeclaration)) return;
    const type = checker.getTypeOfSymbolAtLocation(brand, node);
    if (type.isStringLiteral()) return type.value;
}

function nativeMatchIterator(node) {
    const brand = checker.getTypeAtLocation(node).getProperty("__tstlIterable");
    return brand?.declarations?.some(declaration =>
        sdkPath(declaration) === "wow/lua-string.ts");
}

function collectionReference(node) {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
        const inner = collectionReference(node.expression);
        if (inner) return inner;
    }
    const constructed = collectionConstructor(node);
    if (constructed) return constructed;
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
    const symbol = type.getSymbol();
    if (["OwnedMap", "OwnedReadonlyMap", "OwnedSet", "OwnedWeakMap"].includes(symbol?.name) && symbol.declarations?.some(declaration =>
        sdkPath(declaration) === "src/owned-collections.ts")) {
        if (symbol.name === "OwnedWeakMap") return "weakmap";
        return symbol.name === "OwnedSet" ? "set" : "map";
    }
    const field = privateReadonlyInitializer(node);
    if (field) return collectionConstructor(field);
    if (!ts.isIdentifier(node)) return;
    const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
    if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
        && declaration.getSourceFile() === node.getSourceFile() && declaration.getStart() < node.getStart()
        && ts.isVariableDeclarationList(declaration.parent) && declaration.parent.flags & ts.NodeFlags.Const) {
        return collectionConstructor(declaration.initializer) ?? collectionReference(declaration.initializer);
    }
}

function privateReadonlyInitializer(node) {
    if (!ts.isPropertyAccessExpression(node) || node.flags & ts.NodeFlags.OptionalChain) return;
    const declaration = valueSymbol(node.name)?.valueDeclaration;
    if (declaration && ts.isPropertyDeclaration(declaration) && declaration.initializer
        && declaration.modifiers?.some(modifier => modifier.kind === K.PrivateKeyword)
        && declaration.modifiers.some(modifier => modifier.kind === K.ReadonlyKeyword)) return declaration.initializer;
}

function arrayMethod(declaration) {
    if (declaration && ts.isMethodSignature(declaration) && ts.isInterfaceDeclaration(declaration.parent)
        && ["Array", "ReadonlyArray"].includes(declaration.parent.name.text)
        && program.isSourceFileDefaultLibrary(declaration.getSourceFile())) return propertyName(declaration.name);
}

function denseArrayReference(node) {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
    const item = knownTuple(type) && checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    if (item && knownPresent(item)) return true;
    const field = privateReadonlyInitializer(node);
    if (field && ts.isArrayLiteralExpression(field)) {
        const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
        if (element && knownPresent(element) && denseArrayReference(field)) return true;
    }
    const symbol = type.getSymbol();
    if (["OwnedArray", "OwnedReadonlyArray", "OwnedLuaArray"].includes(symbol?.name) && symbol.declarations?.some(declaration =>
        sdkPath(declaration) === "src/owned-collections.ts")) {
        return symbol.name !== "OwnedLuaArray";
    }
    if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) {
        return denseArrayReference(node.expression);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.QuestionQuestionToken) {
        return denseArrayReference(node.left) && denseArrayReference(node.right);
    }
    if (ts.isConditionalExpression(node)) return denseArrayReference(node.whenTrue) && denseArrayReference(node.whenFalse);
    if (collectionSnapshot(node)) return true;
    if (ts.isArrayLiteralExpression(node)) return node.elements.every(element => {
        if (ts.isOmittedExpression(element)) return false;
        if (!ts.isSpreadElement(element)) return knownPresent(checker.getTypeAtLocation(element));
        return denseMultiCall(element.expression) || denseArrayReference(element.expression);
    });
    if (ts.isCallExpression(node) && ["keys", "entries", "values"].some(name => standardMember(node.expression, "Object", name))) return true;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "split"
        && stringDeclaration(checker.getResolvedSignature(node)?.getDeclaration())) return true;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && !(node.flags & ts.NodeFlags.OptionalChain)
        && ["slice", "filter", "sort", "map"].includes(node.expression.name.text)
        && arrayMethod(checker.getResolvedSignature(node)?.getDeclaration()) === node.expression.name.text) {
        const output = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
        return (node.expression.name.text !== "map" || output && knownPresent(output)) && denseArrayReference(node.expression.expression);
    }
    if (!ts.isIdentifier(node)) return false;
    const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
    const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    if (addonSource(node) && element?.isUnion() && element.types.some(item => item.flags & (T.Null | T.Undefined))) return false;
    return declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
        && declaration.getStart() < node.getStart() && declaration.parent.flags & ts.NodeFlags.Const
        && (denseMultiCall(declaration.initializer) || denseArrayReference(declaration.initializer));
}

function nativeArrayReference(node) {
    if (denseArrayReference(node) || nativeRest(node)) return true;
    if (luaArrayAbiReference(node)) return true;
    const symbol = checker.getNonNullableType(checker.getTypeAtLocation(node)).getSymbol();
    return symbol?.name === "OwnedLuaArray" && symbol.declarations?.some(declaration =>
        sdkPath(declaration) === "src/owned-collections.ts");
}

function luaArrayAbiReference(node) {
    if (!usesLuaTableAbi(node)) return false;
    function arrayStorage(value) {
        const type = nativeBase(value);
        if (type.isUnion()) return type.types.every(arrayStorage);
        if (type.isIntersection()) return type.types.some(arrayStorage);
        return checker.isArrayType(type) || checker.isTupleType(type);
    }
    return arrayStorage(checker.getNonNullableType(checker.getTypeAtLocation(node)));
}

function arrayOrSetReference(node) {
    const declaration = ts.isIdentifier(node) && valueSymbol(node)?.valueDeclaration;
    if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.getSourceFile() !== node.getSourceFile()
        || !(declaration.parent.flags & ts.NodeFlags.Const) || !declaration.initializer
        || !ts.isConditionalExpression(declaration.initializer)) return false;
    const { whenTrue, whenFalse } = declaration.initializer;
    return collectionReference(whenTrue) === "set" && denseArrayReference(whenFalse)
        || denseArrayReference(whenTrue) && collectionReference(whenFalse) === "set";
}

function nativeRest(node) {
    if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) {
        return nativeRest(node.expression);
    }
    const declaration = ts.isIdentifier(node) && valueSymbol(node)?.valueDeclaration;
    return declaration && ts.isParameter(declaration) && declaration.dotDotDotToken ? declaration : undefined;
}

function rememberForwardedRest(node) {
    if (ts.isSpreadElement(node) && (ts.isCallExpression(node.parent) || ts.isNewExpression(node.parent))) {
        const parameter = nativeRest(node.expression);
        if (parameter) forwardedRest.add(parameter);
    }
    ts.forEachChild(node, rememberForwardedRest);
}

function outerExpression(node) {
    let enclosing = node;
    while (ts.isAsExpression(enclosing.parent) || ts.isParenthesizedExpression(enclosing.parent)
        || ts.isSatisfiesExpression(enclosing.parent) || ts.isNonNullExpression(enclosing.parent)) enclosing = enclosing.parent;
    return enclosing;
}

function validateForwardedRest(node) {
    if (ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node) && forwardedRest.has(nativeRest(node))) {
        const use = outerExpression(node);
        const parent = use.parent;
        const parameter = nativeRest(node);
        if (ts.isParameter(parent) && parent.name === node) return;
        if (ts.isSpreadElement(parent) && directRestUse(ts, program, parent, parameter)) return;
        packedRest.add(parameter);
        if (ts.isSpreadElement(parent) || ts.isForOfStatement(parent) && parent.expression === use) return;
        if (ts.isCallExpression(parent) && parent.arguments[0] === use && ts.isIdentifier(parent.expression)
            && parent.expression.text === "unpack" && hostGlobal(valueSymbol(parent.expression))) return;
        if ((ts.isElementAccessExpression(parent) || ts.isPropertyAccessExpression(parent) && parent.name.text === "length")
            && parent.expression === use) {
            const access = outerExpression(parent);
            const operation = access.parent;
            const write = ts.isBinaryExpression(operation) && operation.left === access
                && operation.operatorToken.kind >= K.FirstAssignment && operation.operatorToken.kind <= K.LastAssignment
                || ts.isDeleteExpression(operation)
                || (ts.isPrefixUnaryExpression(operation) || ts.isPostfixUnaryExpression(operation))
                    && (operation.operator === K.PlusPlusToken || operation.operator === K.MinusMinusToken);
            if (!write) return;
        }
        unsupported(node, "A forwarded rest sequence may only be read or spread");
    }
    ts.forEachChild(node, validateForwardedRest);
}

function collectionSnapshot(node) {
    if (!ts.isArrayLiteralExpression(node) || node.elements.length !== 1 || !ts.isSpreadElement(node.elements[0])) return;
    return spreadCollection(node.elements[0].expression);
}

function spreadCollection(source) {
    const kind = collectionReference(source);
    if (kind === "set" || kind === "map") return { source, field: kind === "set" ? "key" : "entry" };
    return collectionProjection(source, true);
}

function collectionProjection(node, includeEntries = false) {
    if (!ts.isCallExpression(node) || node.arguments.length || node.flags & ts.NodeFlags.OptionalChain
        || !ts.isPropertyAccessExpression(node.expression)) return;
    const { expression: owner, name } = node.expression;
    if (name.text !== "keys" && name.text !== "values" && !(includeEntries && name.text === "entries")
        || collectionReference(owner) !== "map") return;
    const declaration = checker.getResolvedSignature(node)?.getDeclaration();
    if (declaration && ts.isMethodSignature(declaration) && ts.isInterfaceDeclaration(declaration.parent)
        && ["Map", "ReadonlyMap"].includes(declaration.parent.name.text) && program.isSourceFileDefaultLibrary(declaration.getSourceFile())) {
        return { source: owner, field: name.text === "keys" ? "key" : name.text === "values" ? "value" : "entry" };
    }
}

function nativeRouterEntries(node) {
    if (ts.isIdentifier(node)) {
        const declaration = valueSymbol(node)?.valueDeclaration;
        return declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
            && declaration.getStart() < node.getStart() && declaration.parent.flags & ts.NodeFlags.Const
            && nativeRouterEntries(declaration.initializer);
    }
    if (!ts.isCallExpression(node) || node.arguments.length || node.flags & ts.NodeFlags.OptionalChain) return false;
    const declaration = checker.getResolvedSignature(node)?.getDeclaration();
    return declaration && ts.isArrowFunction(declaration) && ts.isPropertyAssignment(declaration.parent)
        && ts.isIdentifier(declaration.parent.name) && declaration.parent.name.text === "entries"
        && sdkPath(declaration) === "router/index.ts";
}

function denseValue(node) {
    denseType(node, checker.getTypeAtLocation(node));
}

function denseType(node, type) {
    if (!knownPresent(type)) unsupported(node, "A dense array value must be known to be present");
}

function knownPresent(type) {
    if (type.flags & T.TypeParameter) {
        const constraint = checker.getBaseConstraintOfType(type);
        if (constraint && constraint !== type) return knownPresent(constraint);
    }
    const alternatives = type.isUnion() ? type.types : [type];
    return alternatives.every(value => !(value.flags & (T.Null | T.Undefined | T.Any | T.Unknown | T.TypeParameter | T.Void)));
}

function precedingConstInitializer(node) {
    if (!ts.isIdentifier(node)) return undefined;
    const declaration = valueSymbol(node)?.valueDeclaration;
    if (!declaration || !ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name)
        || !declaration.initializer || !ts.isVariableDeclarationList(declaration.parent)
        || !(declaration.parent.flags & ts.NodeFlags.Const)) return undefined;
    const statement = declaration.parent.parent;
    if (!ts.isVariableStatement(statement)) return undefined;
    const block = statement.parent;
    if (!ts.isBlock(block) && !ts.isSourceFile(block)) return undefined;
    // A closure can run before an earlier textual initializer. Follow only reads dominated by it.
    for (let ancestor = node; ancestor.parent; ancestor = ancestor.parent) {
        if (ts.isFunctionLike(ancestor)) return undefined;
        if (ancestor.parent === block) {
            return statement.end <= ancestor.getStart() ? declaration.initializer : undefined;
        }
    }
}

const luaValueIsPresent = 1;
const luaValueIsNotClass = 2;
const ordinaryLuaValue = luaValueIsPresent | luaValueIsNotClass;
const knownLuaValues = new WeakMap();

function luaValueFacts(node) {
    const known = knownLuaValues.get(node);
    if (known !== undefined) return known;
    const facts = computeLuaValueFacts(node);
    knownLuaValues.set(node, facts);
    return facts;
}

function computeLuaValueFacts(node) {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)
        || ts.isSatisfiesExpression(node)) return luaValueFacts(node.expression);
    if (ts.isNumericLiteral(node) || ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)
        || ts.isArrayLiteralExpression(node) || ts.isObjectLiteralExpression(node)
        || ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isTypeOfExpression(node)
        || node.kind === K.TrueKeyword || node.kind === K.FalseKeyword) return ordinaryLuaValue;
    if (node.kind === K.NullKeyword || node.kind === K.VoidExpression) return luaValueIsNotClass;
    if (ts.isPrefixUnaryExpression(node) && (node.operator === K.ExclamationToken
        || node.operator === K.MinusToken && ts.isNumericLiteral(node.operand))) return ordinaryLuaValue;
    if (ts.isConditionalExpression(node)) {
        const thenFacts = luaValueFacts(node.whenTrue);
        return thenFacts === 0 ? 0 : thenFacts & luaValueFacts(node.whenFalse);
    }
    if (ts.isNewExpression(node) && (rawTableConstruction(node) || collectionConstructor(node))) return ordinaryLuaValue;
    if (ts.isCallExpression(node) && !(node.flags & ts.NodeFlags.OptionalChain) && node.arguments.length === 1
        && ["keys", "entries", "values"].some(name => standardMember(node.expression, "Object", name))) return ordinaryLuaValue;
    const initializer = precedingConstInitializer(node);
    return initializer ? luaValueFacts(initializer) : 0;
}

function nativeMultiCall(node) {
    return ts.isCallExpression(node) && !(node.flags & ts.NodeFlags.OptionalChain)
        && hasNativeMultiReturn(node, checker.getTypeAtLocation(node));
}

function denseMultiCall(node) {
    if (!nativeMultiCall(node)) return false;
    const type = checker.getTypeAtLocation(node);
    const item = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    return item !== undefined && knownPresent(item);
}

function numericIndex(node) {
    numberOperand(node, "Dense array indices must be numeric");
    expression(node);
}

function nativeBase(type) {
    return checker.getBaseConstraintOfType(type) ?? type;
}

function knownTuple(value) {
    const type = nativeBase(value);
    if (type.isUnion()) return type.types.every(knownTuple);
    if (type.isIntersection()) return type.types.some(knownTuple);
    return checker.isTupleType(type);
}

function knownString(value) {
    const type = nativeBase(value);
    if (type.isUnion()) return type.types.every(knownString);
    if (type.isIntersection()) return type.types.some(knownString);
    return Boolean(type.flags & T.StringLike);
}

function knownNumber(value) {
    const type = nativeBase(value);
    if (type.isUnion()) return type.types.every(knownNumber);
    if (type.isIntersection()) return type.types.some(knownNumber);
    return Boolean(type.flags & T.NumberLike);
}

function stringOrNumber(value) {
    const type = nativeBase(value);
    return type.isUnion() ? type.types.every(stringOrNumber) : knownString(type) || knownNumber(type);
}

function recordKey(value) {
    const type = nativeBase(value);
    if (type.isUnion()) return type.types.every(recordKey);
    if (type.isIntersection()) return type.types.some(recordKey);
    return Boolean(type.flags & (T.StringLike | T.NumberLike) || value.flags & T.TypeParameter
        && (checker.isTypeAssignableTo(value, checker.getStringType()) || checker.isTypeAssignableTo(value, checker.getNumberType())));
}

function recordType(value) {
    const type = nativeBase(value);
    if (type.isUnionOrIntersection()) return type.types.every(recordType);
    return Boolean(type.flags & (T.Object | T.NonPrimitive)) && !checker.isArrayType(type) && !checker.isTupleType(type);
}

function tableType(value) {
    const type = nativeBase(value);
    if (type.isUnionOrIntersection()) return type.types.every(tableType);
    return Boolean(type.flags & (T.Object | T.NonPrimitive)) && type.getCallSignatures().length === 0;
}

function addonSource(node) {
    if (!addon) return false;
    const source = node.getSourceFile();
    if (!addonSourceFiles.has(source)) addonSourceFiles.set(source, addonOwnsPath(source.fileName));
    return addonSourceFiles.get(source);
}

function addonOwnsPath(path) {
    const nestedWorkspace = workspaceRoot !== sdkRoot && inRoot(sdkRoot, workspaceRoot);
    return inRoot(workspaceRoot, path) && (nestedWorkspace || !inRoot(sdkRoot, path));
}

function usesLuaTableAbi(node) {
    const path = sdkPath(node);
    return addonSource(node) || path === "form/index.ts" || path === "form/context.ts" || path === "form/values.ts" || addon && (
        path === "animation/presets.ts" || path === "validate/index.ts" || path === "router/routes.ts" || path === "router/index.ts"
        || path === "wow/secure-target-visibility.ts");
}

function structuralLuaTable(node) {
    return usesLuaTableAbi(node) && tableType(checker.getNonNullableType(checker.getTypeAtLocation(node)));
}

function addonAny(node, type = checker.getTypeAtLocation(node)) {
    return addonSource(node) && Boolean(type.flags & T.Any);
}

function tableIndex(node, optional = false) {
    let target = checker.getTypeAtLocation(node.expression);
    if (optional) target = checker.getNonNullableType(target);
    if ((!recordType(target) && !addonAny(node.expression, target)) || collectionReference(node.expression)
        || !recordKey(checker.getTypeAtLocation(node.argumentExpression))) {
        unsupported(node, "Table indexing requires an object with known string or number keys");
    }
    expression(node.expression);
    expression(node.argumentExpression);
}

function numberOperand(node, message) {
    if (!knownNumber(checker.getTypeAtLocation(node))) unsupported(node, message);
}

function update(node) {
    const operand = node.operand;
    numberOperand(operand, "An increment or decrement requires a known number");
    const operator = node.operator === K.PlusPlusToken ? "+" : "-";
    const result = ts.isPrefixUnaryExpression(node) ? "new" : "old";
    if (ts.isIdentifier(operand)) {
        return emit("update-local", operator, result, identifier(operand));
    }
    if (ts.isPropertyAccessExpression(operand) && !(operand.flags & ts.NodeFlags.OptionalChain)) {
        if (operand.name.text === "length" && nativeArrayReference(operand.expression)) {
            unsupported(operand, "Change dense array lengths explicitly");
        }
        emit("update-property", operator, result, text(operand.name.text));
        return expression(operand.expression);
    }
    if (ts.isElementAccessExpression(operand) && !(operand.flags & ts.NodeFlags.OptionalChain)) {
        emit("update-index", operator, result);
        return tableIndex(operand);
    }
    unsupported(operand, "An update requires a local variable or table field");
}

function assignable(node) {
    if (ts.isIdentifier(node)) return emit("target-local", identifier(node));
    if (ts.isPropertyAccessExpression(node) && !(node.flags & ts.NodeFlags.OptionalChain)) {
        if (collectionReference(node.expression) || node.name.text === "length" && nativeArrayReference(node.expression)) {
            unsupported(node, "Collection operations require an explicit write");
        }
        emit("target-property", text(node.name.text));
        return expression(node.expression);
    }
    if (ts.isElementAccessExpression(node) && !(node.flags & ts.NodeFlags.OptionalChain)) {
        if (nativeArrayReference(node.expression)) {
            emit("target-array-index");
            expression(node.expression);
            return numericIndex(node.argumentExpression);
        }
        emit("target-index");
        return tableIndex(node);
    }
    unsupported(node, "Assignment expression requires a local or property");
}

const compoundOperators = new Map([
    [K.PlusEqualsToken, "+"], [K.MinusEqualsToken, "-"], [K.AsteriskEqualsToken, "*"],
    [K.SlashEqualsToken, "/"], [K.AsteriskAsteriskEqualsToken, "^"],
]);

function compoundAssignment(node) {
    const left = checker.getTypeAtLocation(node.left);
    const right = checker.getTypeAtLocation(node.right);
    let operator = compoundOperators.get(node.operatorToken.kind);
    if (operator === "+" && knownString(left) && knownString(right)) operator = "..";
    else if (!operator || !knownNumber(left) || !knownNumber(right)) {
        unsupported(node, "Compound assignment requires matching numeric or string operands");
    }
    emit("compound", operator);
    assignable(node.left);
    return expression(node.right);
}

function collectionMember(declaration, receiver) {
    if (!declaration || !ts.isMethodSignature(declaration) || !ts.isInterfaceDeclaration(declaration.parent)
        || !program.isSourceFileDefaultLibrary(declaration.getSourceFile())) return false;
    const kind = declaration.parent.name.text.replace(/^Readonly/, "");
    if (kind !== "Map" && kind !== "Set" && kind !== "WeakMap") return false;
    const name = propertyName(declaration.name);
    const owned = collectionReference(receiver) === kind.toLowerCase();
    if (!owned && (!addonSource(receiver) || name === "entries")) {
        unsupported(receiver, "Collection receiver has no proven native representation");
    }
    const methods = kind === "WeakMap" ? ["get", "has", "set", "delete"]
        : kind === "Map" ? ["get", "has", "set", "delete", "clear", "entries"] : ["has", "add", "delete", "clear"];
    if (!methods.includes(name)) unsupported(receiver, `Unsupported ${kind} method: ${name}`);
    return true;
}

const numericMembers = {
    Math: { floor: "math.floor", ceil: "math.ceil", abs: "math.abs", sqrt: "math.sqrt", atan2: "math.atan2",
        sin: "math.sin", cos: "math.cos", tan: "math.tan", atan: "math.atan", random: "math.random",
        exp: "math.exp", log: "math.log", pow: "math.pow",
        min: "numberMin", max: "numberMax", round: "numberRound" },
    Number: { isFinite: "numberFinite", isNaN: "numberNaN", isInteger: "numberInteger" },
};

const arrayCallbacks = { every: "arrayEvery", some: "arraySome", forEach: "arrayForEach", map: "arrayMap",
    filter: "arrayFilter", find: "arrayFind", findIndex: "arrayFindIndex", flatMap: "arrayFlatMap" };

function arrayCallbackTarget(node, method) {
    if (!Object.hasOwn(arrayCallbacks, method) || node.arguments.length !== 1) return;
    if (!addonSource(node) && ["every", "some", "filter", "find", "findIndex"].includes(method)) {
        const signatures = checker.getTypeAtLocation(node.arguments[0]).getCallSignatures();
        if (!signatures.length || signatures.some(signature => !luaTruthValue(checker.getReturnTypeOfSignature(signature)))) {
            unsupported(node.arguments[0], "Array predicate must have a Lua-compatible truth value");
        }
    }
    return arrayCallbacks[method];
}

// Share record searches with an immutable comparison operand. Plain scalar
// membership (notably raid unit tokens) stays in the direct numeric loop.
function emitArraySearch(method, target, arrow) {
    const mode = method === "some" ? 0 : method === "find" ? 1 : method === "findIndex" ? 2 : undefined;
    if (mode === undefined || !ts.isArrowFunction(arrow) || arrow.parameters.length !== 1 || arrow.modifiers) return false;
    const [param] = arrow.parameters;
    const body = arrow.body;
    if (!ts.isIdentifier(param.name) || param.dotDotDotToken || param.initializer ||
        !ts.isBinaryExpression(body) || body.operatorToken.kind !== K.EqualsEqualsEqualsToken) return false;
    const field = body.left, expected = body.right;
    if (!ts.isPropertyAccessExpression(field) || field.questionDotToken || !ts.isIdentifier(field.name)
        || !ts.isIdentifier(field.expression) || field.expression.text !== param.name.text || field.name.text === "length") return false;
    if (!stableReadableArgument(expected) || ts.isIdentifier(expected)
        && (expected.text === param.name.text || !stableName(ts, checker, expected))) return false;
    const decl = checker.getSymbolAtLocation(field.name)?.valueDeclaration;
    if (!decl || !(ts.isPropertySignature(decl) || ts.isPropertyAssignment(decl))) return false;
    emit("call", 4);
    emit("global", "arraySearch");
    expression(target);
    expression(expected);
    emit("number", mode);
    emit("string", text(field.name.text));
    report?.resolved(arrow, "arraySearch");
    return true;
}

function arrayChainTarget(node, declaration) {
    const method = arrayMethod(declaration);
    const count = node.arguments.length;
    if (method === "push" && node.arguments.every(argument => !ts.isSpreadElement(argument))) {
        if (addonSource(node) && luaArrayAbiReference(node.expression.expression)
            && node.arguments.some(argument => !knownPresent(checker.getTypeAtLocation(argument)))) return "arrayPushSlots";
        for (const argument of node.arguments) denseValue(argument);
        return "arrayPushValues";
    }
    if (method === "includes" && count >= 1 && count <= 2) return "arrayIncludes";
    if (method === "indexOf" && count >= 1 && count <= 2) return "arrayIndexOf";
    if (method === "join" && count <= 1) return "arrayJoin";
    if (method === "slice" && count <= 2) return "arraySlice";
    if (method === "splice" && count === 1) return "arrayTakeTail";
    if (method === "splice" && count === 2) return "arraySplice";
    if (method === "reduce" && count === 2) return "arrayReduce";
    if (method === "pop" && count === 0) return "arrayPop";
    if (method === "shift" && count === 0) return "arrayShift";
    if (method === "reverse" && count === 0) return "arrayReverse";
    return arrayCallbackTarget(node, method);
}

// A namespace holding only types, such as the JSX namespace, has no runtime value.
function typeOnlyNamespace(node) {
    if (!ts.isModuleDeclaration(node) || !node.body) return false;
    if (ts.isModuleDeclaration(node.body)) return typeOnlyNamespace(node.body);
    return ts.isModuleBlock(node.body) && node.body.statements.every(statement => ts.isInterfaceDeclaration(statement)
        || ts.isTypeAliasDeclaration(statement) || typeOnlyNamespace(statement));
}

function standardMember(node, ownerName, key) {
    if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression) || node.name.text !== key) return false;
    const owner = checker.getSymbolAtLocation(node.expression);
    const member = checker.getSymbolAtLocation(node.name);
    return owner?.name === ownerName && owner.declarations?.some(declaration => program.isSourceFileDefaultLibrary(declaration.getSourceFile()))
        && member?.declarations?.some(declaration => program.isSourceFileDefaultLibrary(declaration.getSourceFile()));
}

const stringMethods = {
    charAt: ["byteCharAt", 1, 1], charCodeAt: ["byteCharCodeAt", 1, 1],
    endsWith: ["byteEndsWith", 1, 2], startsWith: ["byteStartsWith", 1, 2],
    indexOf: ["byteIndexOf", 1, 2], includes: ["byteIncludes", 1, 2],
    slice: ["byteSlice", 0, 2], split: ["byteSplit", 0, 1], trim: ["byteTrim", 0, 0],
    substring: ["byteSubstring", 1, 2], replace: ["byteReplace", 2, 2],
    repeat: ["byteRepeat", 1, 1], trimEnd: ["byteTrimEnd", 0, 0],
    toLowerCase: ["string.lower", 0, 0], toUpperCase: ["string.upper", 0, 0],
};

function stringDeclaration(declaration) {
    return declaration && ts.isMethodSignature(declaration) && ts.isInterfaceDeclaration(declaration.parent)
        && declaration.parent.name.text === "String" && program.isSourceFileDefaultLibrary(declaration.getSourceFile());
}

function nativeStringTarget(node, declaration, optional) {
    if (!ts.isPropertyAccessExpression(node.expression) || !stringDeclaration(declaration)) return;
    const type = checker.getTypeAtLocation(node.expression.expression);
    if (!knownString(optional ? checker.getNonNullableType(type) : type)) unsupported(node, "String operation requires a primitive string");
    const name = propertyName(declaration.name);
    if (!Object.hasOwn(stringMethods, name)) unsupported(node, "String method is outside the native string subset");
    const [target, minimum, maximum] = stringMethods[name];
    if (node.arguments.length < minimum || node.arguments.length > maximum) unsupported(node);
    if (name === "split" && node.arguments.length && !knownString(checker.getTypeAtLocation(node.arguments[0]))) {
        unsupported(node, "String split requires a literal-string separator");
    }
    if (name === "replace" && !node.arguments.every(arg => knownString(checker.getTypeAtLocation(arg)))) {
        unsupported(node, "String replace requires a plain search string and replacement");
    }
    return target;
}

function nativeStringCall(node, declaration, optional = false) {
    const target = nativeStringTarget(node, declaration, optional);
    if (!target) return false;
    if (!optional && fixedByteStringCall(node, target)) return true;
    emit(optional ? "optional-intrinsic" : "call", node.arguments.length + Number(!optional));
    emit("global", target);
    expression(node.expression.expression);
    for (const arg of node.arguments) expression(arg);
    return true;
}

function literalByteOffset(node) {
    const negative = ts.isPrefixUnaryExpression(node) && node.operator === K.MinusToken;
    const number = negative ? node.operand : node;
    if (!ts.isNumericLiteral(number)) return;
    const value = Number(number.text) * (negative ? -1 : 1);
    // Keep converted indices inside the integer range of Lua 5.1's string API.
    if (Number.isInteger(value) && Math.abs(value) <= 0x7ffe) return value;
}

function fixedByteStringCall(node, target) {
    const receiver = node.expression.expression;
    if (target === "byteSlice") {
        const offsets = node.arguments.map(literalByteOffset);
        if (offsets.some(value => value === undefined)) return false;
        const [first = 0, last] = offsets;
        const start = first < 0 ? first : first + 1;
        if (last === undefined) emit("byte-substring", start);
        else emit("byte-substring", start, last < 0 ? last - 1 : last);
        expression(receiver);
        return true;
    }
    if (target !== "byteStartsWith" && target !== "byteEndsWith") return false;
    const [match] = node.arguments;
    if (node.arguments.length !== 1 || !ts.isStringLiteralLike(match)) return false;
    const bytes = Buffer.byteLength(match.text);
    if (bytes > 0x7ffe) return false;
    emit("binary", "==");
    if (target === "byteStartsWith" || bytes === 0) emit("byte-substring", 1, bytes);
    else emit("byte-substring", -bytes);
    expression(receiver);
    expression(match);
    return true;
}

function nativeFixedNumber(node, declaration) {
    if (!ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "toFixed"
        || !declaration || !ts.isMethodSignature(declaration) || !ts.isInterfaceDeclaration(declaration.parent)
        || declaration.parent.name.text !== "Number" || !program.isSourceFileDefaultLibrary(declaration.getSourceFile())) return false;
    const target = node.expression.expression;
    if (!knownNumber(checker.getTypeAtLocation(target)) || node.arguments.length > 1 || node.arguments.some(ts.isSpreadElement)) {
        unsupported(node, "Number.toFixed requires a number and optional digits");
    }
    emit("call", 1 + node.arguments.length);
    emit("global", "numberFixed");
    expression(target);
    for (const arg of node.arguments) expression(arg);
    return true;
}

function numericIntrinsic(node) {
    if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression)) return;
    const owner = checker.getSymbolAtLocation(node.expression);
    const intrinsic = numericMembers[owner?.name];
    if (!intrinsic || !owner.declarations?.some(declaration => program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) return;
    if (!Object.hasOwn(intrinsic, node.name.text)) return;
    const member = checker.getSymbolAtLocation(node.name);
    if (!member?.declarations?.some(declaration => program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) return;
    return intrinsic[node.name.text];
}

function callArguments(args) {
    for (const arg of args) {
        if (!ts.isSpreadElement(arg)) {
            expression(arg);
            continue;
        }
        const parameter = nativeRest(arg.expression);
        if (parameter) {
            if (packedRest.has(parameter)) emit("spread-rest", identifier(parameter.name));
            else emit("spread-varargs");
        }
        else {
            const source = arg.expression;
            const type = checker.getTypeAtLocation(source);
            if (ts.isCallExpression(source) && !(source.flags & ts.NodeFlags.OptionalChain) && hasNativeMultiReturn(source, type)) {
                emit("spread-native");
                call(source, "multi");
                continue;
            }
            if (!nativeArrayReference(source) && !knownTuple(type)) {
                unsupported(arg, "Argument spread requires a native tuple or dense sequence");
            }
            emit("spread-array");
            expression(source);
        }
    }
}

function optionalReceiverConvention(node, signature) {
    const declaration = signature.getDeclaration();
    if (!declaration && addonAny(node.expression)) return "free";
    const receiver = signature.thisParameter;
    const classMethod = declaration && ts.isMethodDeclaration(declaration) && ts.isClassDeclaration(declaration.parent);
    const collection = ts.isPropertyAccessExpression(node.expression) && collectionMember(declaration, node.expression.expression);
    const freeFunction = declaration && (ts.isFunctionDeclaration(declaration) && declaration.body || ts.isArrowFunction(declaration)
        || ts.isFunctionExpression(declaration) || ts.isFunctionTypeNode(declaration));
    const addonMethod = addonMethodUsesSelf(node, declaration);
    if (!receiver && !classMethod && !collection && !freeFunction && addonMethod === undefined) {
        unsupported(node, "Optional calls require an explicit calling convention");
    }
    const usesSelf = receiver ? !(checker.getTypeOfSymbolAtLocation(receiver, node).flags & T.Void)
        : collection || (addonMethod ?? classMethod);
    return usesSelf ? "self" : "free";
}

function optionalCall(node, signature) {
    const callee = node.expression;
    const member = ts.isPropertyAccessExpression(callee);
    const optionalReceiver = member && callee.questionDotToken;
    const optionalMethod = node.questionDotToken;
    if (ts.isElementAccessExpression(callee)
        || !optionalReceiver && !optionalMethod || !optionalReceiver && callee.flags & ts.NodeFlags.OptionalChain
        || optionalReceiver && callee.expression.flags & ts.NodeFlags.OptionalChain) return optionalChain(node);
    const convention = optionalReceiverConvention(node, signature);
    if (member) {
        const mode = optionalReceiver && optionalMethod ? "both" : optionalReceiver ? "receiver" : "member";
        emit("optional-member-call", node.arguments.length, text(callee.name.text), convention, mode);
        expression(callee.expression);
    } else {
        if (convention === "self") unsupported(node, "An optional method call requires its receiver");
        emit("optional-call", node.arguments.length);
        expression(callee);
    }
    callArguments(node.arguments);
}

function optionalChain(node) {
    const steps = [];
    let target = node;
    while (target.flags & ts.NodeFlags.OptionalChain) {
        const step = target;
        const guard = step.questionDotToken ? 1 : 0;
        if (ts.isCallExpression(step)) {
            const signature = checker.getResolvedSignature(step);
            if (!signature || hasNativeMultiReturn(step, checker.getReturnTypeOfSignature(signature))) {
                unsupported(step, "Optional chains require single-result calls");
            }
            const callee = step.expression;
            if (!guard && ts.isPropertyAccessExpression(callee)) {
                const declaration = signature.getDeclaration();
                const intrinsic = nativeArrayReference(callee.expression) ? arrayChainTarget(step, declaration)
                    : nativeStringTarget(step, declaration, true);
                if (intrinsic) {
                    steps.push(() => {
                        emit("chain-intrinsic", callee.questionDotToken ? 1 : 0, step.arguments.length);
                        emit("global", intrinsic);
                        callArguments(step.arguments);
                    });
                    target = callee.expression;
                    continue;
                }
            }
            const convention = optionalReceiverConvention(step, signature);
            if (ts.isPropertyAccessExpression(callee)) {
                steps.push(() => {
                    emit("chain-member", callee.questionDotToken ? 1 : 0, guard, convention, step.arguments.length, text(callee.name.text));
                    callArguments(step.arguments);
                });
                target = callee.expression;
                continue;
            }
            if (ts.isElementAccessExpression(callee)) {
                steps.push(() => {
                    emit("chain-index-call", callee.questionDotToken ? 1 : 0, guard, convention, step.arguments.length,
                        optionalIndexKind(callee));
                    optionalIndexKey(callee);
                    callArguments(step.arguments);
                });
                target = callee.expression;
                continue;
            }
            if (convention === "self") unsupported(step, "An optional method call requires its receiver");
            steps.push(() => { emit("chain-call", guard, step.arguments.length); callArguments(step.arguments); });
        } else if (ts.isPropertyAccessExpression(step)) {
            const member = valueSymbol(step.name)?.valueDeclaration;
            if (classMethodUsesSelf(member)) {
                unsupported(step, "A class method requires its receiver at the call site");
            }
            const type = checker.getNonNullableType(checker.getTypeAtLocation(step.expression));
            const length = step.name.text === "length" && (knownString(type) || nativeArrayReference(step.expression) || knownTuple(type));
            if (!length && (!tableType(type) || step.name.text === "length" && (checker.isArrayType(type) || checker.isTupleType(type)))) {
                unsupported(step, "Optional access requires a native property or length");
            }
            steps.push(() => emit(length ? "chain-length" : "chain-field", guard, ...(length ? [] : [text(step.name.text)])));
        } else if (ts.isElementAccessExpression(step)) {
            steps.push(() => { emit("chain-index", guard, optionalIndexKind(step)); optionalIndexKey(step); });
        } else unsupported(step, "Unsupported part of optional chain");
        target = step.expression;
    }
    emit("optional-chain", steps.length);
    expression(target);
    for (const step of steps.reverse()) step();
}

function optionalIndexKind(node) {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
    if (nativeArrayReference(node.expression) || knownTuple(type)) return "array";
    if ((!recordType(type) && !addonAny(node.expression, type)) || collectionReference(node.expression)
        || !recordKey(checker.getTypeAtLocation(node.argumentExpression))) {
        unsupported(node, "Table indexing requires an object with known string or number keys");
    }
    return "table";
}

function optionalIndexKey(node) {
    if (optionalIndexKind(node) === "array") numericIndex(node.argumentExpression);
    else expression(node.argumentExpression);
}

function nativeReceiverCall(node, declaration) {
    if (!ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "call"
        || !declaration || !ts.isMethodSignature(declaration) || !ts.isInterfaceDeclaration(declaration.parent)
        || !["Function", "CallableFunction"].includes(declaration.parent.name.text)
        || !program.isSourceFileDefaultLibrary(declaration.getSourceFile())) return false;
    const callee = node.expression;
    const target = callee.expression;
    if (target.flags & ts.NodeFlags.OptionalChain) unsupported(node, "Bind the optional callback before calling it with a receiver");
    const optional = Boolean(callee.questionDotToken);
    const type = checker.getTypeAtLocation(target);
    const signatures = (optional ? checker.getNonNullableType(type) : type).getCallSignatures();
    if (!node.arguments.length || ts.isSpreadElement(node.arguments[0]) || !signatures.length
        || signatures.some(signature => {
            if (!signature.thisParameter) return true;
            const receiver = checker.getTypeOfSymbolAtLocation(signature.thisParameter, target);
            return receiver.flags & T.Void || !addonSource(node) && !tableType(receiver);
        })) {
        unsupported(node, "Function.call requires a callable with an explicit table receiver");
    }
    emit(optional ? "optional-call" : "call", node.arguments.length);
    expression(target);
    callArguments(node.arguments);
    return true;
}

function hasNativeMultiReturn(node, type) {
    const brand = type.getProperty("__tstlMultiReturn");
    if (!brand) return false;
    if (brand.declarations?.length && brand.declarations.every(nativeLuaDeclaration)) return true;
    const generated = ts.resolveModuleName("@kumi/wow-generated", node.getSourceFile().fileName, options, ts.sys)
        .resolvedModule?.resolvedFileName;
    const generatedPath = generated && realpathSync(generated);
    if (!brand.declarations?.length || !brand.declarations.every(declaration =>
        nativeLuaDeclaration(declaration) || generatedPath && absolutePath(declaration) === generatedPath)) {
        unsupported(node, "Lua multiple returns require the SDK generated ABI declaration");
    }
    return true;
}

function returnValue(node, owner) {
    if (node && state.resultPairs.returns.has(node)) {
        const value = state.resultPairs.returns.get(node);
        emit("return-multi", 2);
        if (value) expression(value);
        else emit("literal", "nil");
        if (value) return emit("literal", "nil");
        return expression(node);
    }
    if (node && owner) {
        const signature = checker.getSignatureFromDeclaration(owner);
        if (signature && hasNativeMultiReturn(node, checker.getReturnTypeOfSignature(signature))) {
            while (ts.isParenthesizedExpression(node)) node = node.expression;
            if (ts.isConditionalExpression(node)) {
                emit("if", 1);
                booleanCondition(node.condition);
                emit("block", 1);
                returnValue(node.whenTrue, owner);
                emit("block", 1);
                return returnValue(node.whenFalse, owner);
            }
            if (!ts.isCallExpression(node) || node.flags & ts.NodeFlags.OptionalChain) {
                unsupported(node, "Return a native multiple result directly");
            }
            if (ts.isIdentifier(node.expression) && nativeMultiFunction(valueSymbol(node.expression))) {
                emit("return-multi", node.arguments.length);
                return callArguments(node.arguments);
            }
            emit("return-native");
            return call(node, "multi");
        }
    }
    emit("return");
    if (node) return expression(node);
    emit("literal", "nil");
}

function call(node, mode = "scalar") {
    if (staticSearch && ts.isIdentifier(node.expression) && !(node.flags & ts.NodeFlags.OptionalChain)
        && sdkVariable(valueSymbol(node.expression), "createSearchIndex", "search/search-index.ts")) {
        const plan = staticSearch(node.arguments);
        if (plan) {
            emit("call", 3);
            expression(node.expression);
            callArguments(node.arguments);
            return emitSearchPlan(plan, emit, text);
        }
    }
    const lifted = liftedBatches.get(node);
    if (lifted) {
        emit("call", 1 + lifted.inputs.length);
        if (lifted.inputs.length) emit("ref", lifted.helper);
        else expression(node.expression);
        emit("ref", lifted.name);
        for (const input of lifted.inputs) emit("ref", identifier(input));
        return;
    }
    const signature = checker.getResolvedSignature(node);
    if (!signature) unsupported(node, "Call has no resolved signature");
    const brand = state.resultPairs.declarations.has(node.parent) && node.parent.initializer === node
        || hasNativeMultiReturn(node, checker.getReturnTypeOfSignature(signature));
    if (mode === "multi" && !brand) unsupported(node, "Array assignment requires a declared Lua multiple return");
    if (mode === "scalar" && brand) unsupported(node, "Destructure a Lua multiple return in a single declaration");
    const receiver = signature.thisParameter;
    const declaration = signature.getDeclaration();
    // Only inline a direct reference to the SDK function. A callback with its
    // signature or a user-defined function named readonly may have side effects.
    if (ts.isIdentifier(node.expression) && !node.questionDotToken && node.arguments.length === 1
        && !ts.isSpreadElement(node.arguments[0]) && declaration?.name?.text === "readonly"
        && ts.isFunctionDeclaration(declaration) && sdkPath(declaration) === "state/setup-store.ts"
        && valueSymbol(node.expression)?.valueDeclaration === declaration) {
        return expression(node.arguments[0]);
    }
    if (rawTableOperation(node, declaration, false)) return;
    if (nativeReceiverCall(node, declaration)) return;
    if (standardMember(node.expression, "Array", "from")) {
        const [source, map] = node.arguments;
        if (node.arguments.length === 1) {
            const projection = collectionProjection(source);
            if (projection) {
                emit("collection-snapshot", projection.field);
                return expression(projection.source);
            }
        }
        if (node.arguments.length === 2 && ts.isObjectLiteralExpression(source) && source.properties.length === 1) {
            const [length] = source.properties;
            if (ts.isPropertyAssignment(length) && (ts.isIdentifier(length.name) || ts.isStringLiteral(length.name))
                && length.name.text === "length" && knownNumber(checker.getTypeAtLocation(length.initializer)) && !ts.isSpreadElement(map)) {
                emit("call", 2);
                emit("global", "arrayFromLength");
                expression(length.initializer);
                return expression(map);
            }
        }
        if (node.arguments.length === 2 && !ts.isSpreadElement(source) && !ts.isSpreadElement(map)) {
            const collection = collectionReference(source);
            if (collection === "map" || collection === "set") {
                emit("map-collection", collection);
                expression(source);
                return expression(map);
            }
        }
    }
    if (node.flags & ts.NodeFlags.OptionalChain) {
        if (ts.isPropertyAccessExpression(node.expression) && node.expression.questionDotToken && !node.questionDotToken
            && !(node.expression.expression.flags & ts.NodeFlags.OptionalChain)) {
            if (nativeStringCall(node, declaration, true)) return;
            const target = node.expression.expression;
            if (nativeArrayReference(target)) {
                const intrinsic = arrayChainTarget(node, declaration);
                if (intrinsic) {
                    emit("optional-intrinsic", node.arguments.length);
                    emit("global", intrinsic);
                    expression(target);
                    return callArguments(node.arguments);
                }
            }
        }
        return optionalCall(node, signature);
    }
    if (mode === "scalar" && emitReadableHostCall(node)) return;
    if (nativeStringCall(node, declaration)) return;
    if (nativeFixedNumber(node, declaration)) return;
    if (standardMember(node.expression, "Array", "isArray") && node.arguments.length === 1) {
        emit("call", 1);
        emit("global", "isLuaArray");
        return expression(node.arguments[0]);
    }
    if (["keys", "entries", "values"].some(name => standardMember(node.expression, "Object", name)) && node.arguments.length === 1) {
        const target = node.arguments[0];
        const iteration = nativeLuaIteration(target);
        const rawTable = iteration === "pairs" || iteration === "keys" && node.expression.name.text === "keys";
        if (!rawTable && (!(recordType(checker.getTypeAtLocation(target)) || nativeArrayReference(target)) || collectionReference(target))) {
            unsupported(target, "Own key enumeration requires a record or proven native sequence");
        }
        emit(`object-${node.expression.name.text}`);
        return expression(target);
    }
    if (standardMember(node.expression, "Object", "fromEntries") && node.arguments.length === 1) {
        const [source] = node.arguments;
        const item = checker.getIndexTypeOfType(checker.getTypeAtLocation(source), ts.IndexKind.Number);
        if (!nativeArrayReference(source) || !item || !knownTuple(item)) {
            unsupported(source, "Object.fromEntries requires native pairs");
        }
        emit("call", 1);
        emit("global", "objectFromEntries");
        return expression(source);
    }
    if (standardMember(node.expression, "Object", "getOwnPropertyDescriptor") && node.arguments.length === 2) {
        const [target, key] = node.arguments;
        if (!tableType(checker.getTypeAtLocation(target)) || !knownString(checker.getTypeAtLocation(key))) {
            unsupported(node, "Own descriptor lookup requires a table and a string key");
        }
        emit("object-descriptor");
        expression(target);
        return expression(key);
    }
    if (standardMember(node.expression, "Object", "assign") && node.arguments.length >= 2) {
        const issue = storeWriteIssue(ts, program, node);
        if (issue) unsupported(node, issue);
        const [target, ...sources] = node.arguments;
        const proven = sources.every(nativeRecord);
        if ((!tableType(checker.getTypeAtLocation(target)) && !addonAny(target))
            || !proven && !sources.every(value => nativeRecord(value) || structuralLuaTable(value) || addonAny(value))) {
            unsupported(node, "Object.assign requires a table target and proven native source records");
        }
        emit("call", node.arguments.length);
        emit("global", !proven ? "copyStructuralSources" : node.arguments.length === 2 ? "copyFields" : "copyAllFields");
        for (const arg of node.arguments) expression(arg);
        return;
    }
    const number = numericIntrinsic(node.expression);
    if (number) {
        const numericPair = (number === "numberMin" || number === "numberMax") && node.arguments.length === 2
            && node.arguments.every(argument => !ts.isSpreadElement(argument) && knownNumber(checker.getTypeAtLocation(argument)));
        emit("call", node.arguments.length);
        emit("global", numericPair ? number + "2" : number);
        callArguments(node.arguments);
        return;
    }
    const method = arrayMethod(declaration);
    if (ts.isPropertyAccessExpression(node.expression) && method !== undefined) {
        const target = node.expression.expression;
        if (!denseArrayReference(target) && !luaArrayAbiReference(target)) {
            const type = checker.getTypeAtLocation(target);
            const item = knownTuple(type) && checker.getIndexTypeOfType(type, ts.IndexKind.Number);
            if (!item || !knownPresent(item)) unsupported(target, "Array operation requires a proven dense representation");
        }
        if (method === "push" && addonSource(node) && luaArrayAbiReference(target)
            && node.arguments.every(argument => !ts.isSpreadElement(argument))
            && node.arguments.some(argument => !knownPresent(checker.getTypeAtLocation(argument)))) {
            emit("call", node.arguments.length + 1);
            emit("global", "arrayPushSlots");
            expression(target);
            return callArguments(node.arguments);
        }
        if (method === "push" && node.arguments.length === 1) {
            if (ts.isSpreadElement(node.arguments[0])) {
                const source = node.arguments[0].expression;
                if (!nativeArrayReference(source)) unsupported(source, "Array push spread requires a native sequence");
                emit("call", 2);
                emit("global", "arrayPushAll");
                expression(target);
                return expression(source);
            }
            const value = node.arguments[0];
            denseValue(value);
            emit(luaValueFacts(value) & luaValueIsPresent ? "array-push-present" : "array-push");
            expression(target);
            return expression(value);
        }
        if (method === "push" && node.arguments.every(argument => !ts.isSpreadElement(argument))) {
            for (const argument of node.arguments) denseValue(argument);
            emit("call", node.arguments.length + 1);
            emit("global", "arrayPushValues");
            expression(target);
            return callArguments(node.arguments);
        }
        if (method === "pop" && node.arguments.length === 0) {
            emit("array-pop");
            return expression(target);
        }
        if ((method === "shift" || method === "reverse") && node.arguments.length === 0) {
            emit("call", 1);
            emit("global", method === "shift" ? "arrayShift" : "arrayReverse");
            return expression(target);
        }
        if (method === "concat" && node.arguments.every(argument => !ts.isSpreadElement(argument) && nativeArrayReference(argument))) {
            emit("call", node.arguments.length + 1);
            emit("global", "arrayConcat");
            expression(target);
            return callArguments(node.arguments);
        }
        if (method === "unshift" && node.arguments.every(argument => !ts.isSpreadElement(argument))) {
            for (const argument of node.arguments) denseValue(argument);
            emit("call", node.arguments.length + 1);
            emit("global", "arrayUnshift");
            expression(target);
            return callArguments(node.arguments);
        }
        if (method === "reduce" && node.arguments.length === 2) {
            emit("call", 3);
            emit("global", "arrayReduce");
            expression(target);
            return callArguments(node.arguments);
        }
        if (method === "includes" && (node.arguments.length === 1 || node.arguments.length === 2)
            || method === "join" && node.arguments.length <= 1) {
            emit("call", node.arguments.length + 1);
            emit("global", method === "includes" ? "arrayIncludes" : "arrayJoin");
            expression(target);
            for (const argument of node.arguments) expression(argument);
            return;
        }
        if (method === "indexOf" && (node.arguments.length === 1 || node.arguments.length === 2)
            || method === "slice" && node.arguments.length <= 2) {
            emit("call", node.arguments.length + 1);
            emit("global", method === "indexOf" ? "arrayIndexOf" : "arraySlice");
            expression(target);
            for (const argument of node.arguments) expression(argument);
            return;
        }
        if (method === "splice" && node.arguments.length > 0
            || method === "sort" && node.arguments.length <= 1) {
            if (method === "sort" && (!node.arguments.length || !checker.getTypeAtLocation(node.arguments[0]).getCallSignatures().length)) {
                const item = checker.getIndexTypeOfType(checker.getTypeAtLocation(target), ts.IndexKind.Number);
                if (!item || !knownString(item)) unsupported(target, "Default sorting requires a dense string sequence");
            }
            if (method === "splice") for (const value of node.arguments.slice(2)) denseValue(value);
            let compareUsesSelf = false;
            const [comparator] = node.arguments;
            if (method === "sort" && comparator) {
                const conventions = checker.getTypeAtLocation(comparator).getCallSignatures().map(signature => signature.thisParameter
                    && !(checker.getTypeOfSymbolAtLocation(signature.thisParameter, comparator).flags & T.Void));
                compareUsesSelf = Boolean(conventions[0]);
                if (conventions.some(convention => Boolean(convention) !== compareUsesSelf)) {
                    unsupported(comparator, "Array sorting requires one comparator calling convention");
                }
            }
            emit("call", node.arguments.length + 1 + Number(compareUsesSelf));
            emit("global", method === "sort" ? "arraySort" : node.arguments.length === 1 ? "arrayTakeTail"
                : node.arguments.length === 2 ? "arraySplice" : "arraySpliceInsert");
            expression(target);
            for (const argument of node.arguments) expression(argument);
            if (compareUsesSelf) emit("literal", "true");
            return;
        }
        const callback = arrayCallbackTarget(node, method);
        if (callback) {
            if (emitArraySearch(method, target, node.arguments[0])) return;
            emit("call", 2);
            emit("global", callback);
            expression(target);
            return expression(node.arguments[0]);
        }
        unsupported(node, "Array method is outside the native dense subset");
    }
    let callee = node.expression;
    while (ts.isNonNullExpression(callee)) callee = callee.expression;
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === "next" && !node.arguments.length
        && nativeRouterEntries(callee.expression)) {
        emit("method", 0, text("next"));
        return expression(callee.expression);
    }
    const member = ts.isPropertyAccessExpression(callee) && collectionMember(declaration, callee.expression);
    const classMethod = declaration && ts.isMethodDeclaration(declaration) && ts.isClassDeclaration(declaration.parent);
    const addonMethod = addonMethodUsesSelf(node, declaration);
    if (member && callee.name.text === "entries" && node.arguments.length === 0) {
        emit("map-entry-iterator");
        return expression(callee.expression);
    }
    if (!receiver && !member && !classMethod && addonMethod === undefined && declaration
        && (ts.isMethodSignature(declaration) || ts.isMethodDeclaration(declaration))) {
        unsupported(node, "Method signatures require an explicit this type");
    }
    const usesSelf = receiver ? !(checker.getTypeOfSymbolAtLocation(receiver, node).flags & T.Void)
        : member || (addonMethod ?? classMethod);
    if (usesSelf) {
        if (ts.isElementAccessExpression(callee) && !(callee.flags & ts.NodeFlags.OptionalChain)) {
            emit("method-index", node.arguments.length);
            tableIndex(callee);
            return callArguments(node.arguments);
        }
        if (!ts.isPropertyAccessExpression(callee) || callee.flags & ts.NodeFlags.OptionalChain) {
            unsupported(node, "A native method call requires its explicit receiver");
        }
        emit("method", node.arguments.length, text(callee.name.text));
        expression(callee.expression);
    } else {
        emit("call", node.arguments.length);
        expression(node.expression);
    }
    callArguments(node.arguments);
}

function addonMethodUsesSelf(use, declaration) {
    if (!declaration || !addonSource(use)
        || !ts.isMethodSignature(declaration) && !ts.isMethodDeclaration(declaration)) return;
    if (!addonSource(declaration) && !inRoot(sdkRoot, declaration.getSourceFile().fileName)) return;
    if (ts.getJSDocTags(declaration).some(tag => tag.tagName.text === "noSelf")) return false;
    let owner = declaration.parent;
    while (owner && !ts.isSourceFile(owner)) {
        if (ts.isClassDeclaration(owner) || ts.isClassExpression(owner) || ts.isInterfaceDeclaration(owner)) {
            return !ts.getJSDocTags(owner).some(tag => tag.tagName.text === "noSelf");
        }
        owner = owner.parent;
    }
    return true;
}

function objectMethodHasSelf(node) {
    const key = propertyName(node.name);
    const method = checker.getSignatureFromDeclaration(node);
    const context = checker.getContextualType(node.parent);
    const contextual = (context && checker.getTypeOfPropertyOfType(context, key))
        ?? (addonSource(node) ? checker.getContextualTypeForObjectLiteralElement(node) : undefined);
    const candidates = method?.thisParameter ? [method] : contextual?.getCallSignatures();
    if (addonSource(node)) {
        const signatures = candidates?.length ? candidates : [method];
        const conventions = signatures.map(signature => {
            if (signature?.thisParameter) {
                const receiver = checker.getTypeOfSymbolAtLocation(signature.thisParameter, node);
                return receiver.flags & T.Void ? false : tableType(receiver) ? true : undefined;
            }
            const declaration = signature?.getDeclaration();
            return addonMethodUsesSelf(node, declaration);
        });
        const [convention] = conventions;
        if (convention !== undefined && conventions.every(value => value === convention)) return convention;
    }
    if (!candidates?.length || candidates.some(signature => !signature.thisParameter)) {
        unsupported(node, "Object method requires a declared or contextual this type");
    }
    const receivers = candidates.map(signature => checker.getTypeOfSymbolAtLocation(signature.thisParameter, node));
    if (receivers.every(type => type.flags & T.Void)) return false;
    if (receivers.every(tableType)) return true;
    unsupported(node, "Object method requires one calling convention and a known table receiver");
}

function objectMethod(node) {
    if (!node.body || node.asteriskToken || node.modifiers?.length) unsupported(node);
    const usesSelf = objectMethodHasSelf(node);
    emit("field", text(propertyName(node.name)));
    emit(usesSelf ? "object-method" : "arrow", ...parameters(node.parameters, usesSelf));
    body(node.body, node.parameters);
}

function functionHasSelf(node) {
    const [receiver] = node.parameters;
    if (receiver && ts.isIdentifier(receiver.name) && receiver.name.text === "this") {
        const type = checker.getTypeAtLocation(receiver);
        return !(type.flags & T.Void) && (addonSource(node) || tableType(type));
    }
    if (!ts.isFunctionExpression(node)) return false;
    const type = checker.getContextualType(node);
    const signatures = type && checker.getNonNullableType(type).getCallSignatures();
    return signatures?.length && signatures.every(signature => signature.thisParameter
        && tableType(checker.getTypeOfSymbolAtLocation(signature.thisParameter, node)));
}

function arrowReceivesSelf(node) {
    const assigned = outerExpression(node);
    const assignment = assigned.parent;
    if (!ts.isBinaryExpression(assignment) || assignment.operatorToken.kind !== K.EqualsToken || assignment.right !== assigned
        || !ts.isPropertyAccessExpression(assignment.left) && !ts.isElementAccessExpression(assignment.left)) return false;
    const type = checker.getContextualType(node);
    const signatures = type && checker.getNonNullableType(type).getCallSignatures();
    if (!signatures?.length) return false;
    const conventions = signatures.map(signature => {
        if (!signature.thisParameter) return false;
        const receiver = checker.getTypeOfSymbolAtLocation(signature.thisParameter, node);
        return !(receiver.flags & T.Void);
    });
    if (conventions.some(self => self !== conventions[0])) unsupported(node, "An arrow requires one receiver convention");
    return conventions[0];
}

function isOwnedRecord(type) {
    const alias = type.aliasSymbol;
    return alias?.name === "OwnedRecord" && alias.declarations?.some(declaration =>
        sdkPath(declaration) === "src/owned-collections.ts");
}

function nativeRecord(node) {
    if (isOwnedRecord(checker.getTypeAtLocation(node))) return true;
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
        return nativeRecord(node.expression);
    }
    if (ts.isObjectLiteralExpression(node)) return true;
    if (ts.isCallExpression(node) && standardMember(node.expression, "Object", "assign")) {
        return node.arguments.length >= 2 && node.arguments.every(nativeRecord);
    }
    if (ts.isCallExpression(node) && standardMember(node.expression, "Object", "fromEntries")) return node.arguments.length === 1;
    if (ts.isIdentifier(node)) {
        const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
        if (declaration && ts.isBindingElement(declaration) && declaration.dotDotDotToken
            && ts.isObjectBindingPattern(declaration.parent) && ts.isVariableDeclaration(declaration.parent.parent)
            && declaration.parent.parent.parent.flags & ts.NodeFlags.Const) return true;
        return declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
            && declaration.getStart() < node.getStart() && declaration.parent.flags & ts.NodeFlags.Const
            && nativeRecord(declaration.initializer);
    }
    if (!ts.isCallExpression(node) || node.flags & ts.NodeFlags.OptionalChain) return false;
    let declaration = checker.getResolvedSignature(node)?.getDeclaration();
    if (!declaration?.body && ts.isIdentifier(node.expression)) declaration = valueSymbol(node.expression)?.valueDeclaration;
    if (declaration && ts.isVariableDeclaration(declaration) && declaration.parent.flags & ts.NodeFlags.Const) {
        declaration = declaration.initializer;
    }
    if (!declaration || (!ts.isFunctionDeclaration(declaration) && !ts.isArrowFunction(declaration)) || !declaration.body) return false;
    let body = declaration.body;
    while (ts.isParenthesizedExpression(body)) body = body.expression;
    if (!ts.isBlock(body)) return ts.isObjectLiteralExpression(body);
    const tail = body.statements.at(-1);
    if (!tail || !ts.isReturnStatement(tail)) return false;
    const returns = [];
    function inspect(part) {
        if (ts.isReturnStatement(part)) returns.push(part.expression);
        else if (!ts.isFunctionLike(part)) ts.forEachChild(part, inspect);
    }
    inspect(body);
    return returns.length > 0 && returns.every(value => value && ts.isObjectLiteralExpression(value));
}

function nativeSpreadMode(node) {
    const type = checker.getTypeAtLocation(node);
    const source = checker.getNonNullableType(type);
    if (nativeRecord(node) || isOwnedRecord(source) || source.flags & T.Never) return knownPresent(type) ? "present" : "nullable";
}

const parameterRecord = new WeakMap();

function privateRecordParameter(parameter) {
    if (!parameter || !ts.isParameter(parameter) || !ts.isIdentifier(parameter.name) || parameter.dotDotDotToken) return false;
    if (parameterRecord.has(parameter)) return parameterRecord.get(parameter);
    const owner = parameter.parent;
    if (!ts.isFunctionDeclaration(owner) || !owner.name || !owner.body) return false;
    const file = owner.getSourceFile();
    const symbol = checker.getSymbolAtLocation(owner.name);
    const binding = checker.getSymbolAtLocation(parameter.name);
    if (!symbol || [...exportSymbols(file).values()].some(value => runtimeTarget(value) === symbol)) return false;
    const index = owner.parameters.filter(current => !ts.isIdentifier(current.name) || current.name.text !== "this").indexOf(parameter);
    if (index < 0) return false;
    parameterRecord.set(parameter, false);
    let called = false;
    function rejects(node) {
        if (ts.isTypeNode(node)) return;
        if (ts.isIdentifier(node) && node !== owner.name) {
            const value = ts.isShorthandPropertyAssignment(node.parent)
                ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
            if (value === binding && ts.isAssignmentTarget(node)) return true;
            if (value === symbol) {
                const call = node.parent;
                if (!ts.isCallExpression(call) || call.expression !== node || call.arguments.some(ts.isSpreadElement)) return true;
                called = true;
                const argument = call.arguments[index];
                const mode = argument === undefined ? "nullable" : nativeSpreadMode(argument);
                return mode === undefined || mode === "nullable" && parameter.initializer !== undefined
                    && nativeSpreadMode(parameter.initializer) === undefined;
            }
        }
        return ts.forEachChild(node, child => rejects(child) || undefined);
    }
    const proven = !rejects(file) && called;
    parameterRecord.set(parameter, proven);
    return proven;
}

function nativeSpread(node) {
    const mode = nativeSpreadMode(node);
    if (mode !== undefined) return mode;
    if (ts.isIdentifier(node) && privateRecordParameter(valueSymbol(node)?.valueDeclaration)) {
        return knownPresent(checker.getTypeAtLocation(node)) ? "present" : "nullable";
    }
    if (structuralLuaTable(node)) return "structural";
    unsupported(node, "Object spread requires a proven native record");
}

const jsxEntities = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: "\u00a0", quot: '"' };

function jsxString(node, value) {
    return value.replace(/&(#x[\da-fA-F]+|#\d+|\w+);/g, (entity, word) => {
        if (word.startsWith("#")) {
            const hexadecimal = word.startsWith("#x");
            const code = Number.parseInt(word.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
            if (code > 0x10ffff || code >= 0xd800 && code <= 0xdfff) unsupported(node, "JSX text has an invalid code point");
            return String.fromCodePoint(code);
        }
        if (Object.hasOwn(jsxEntities, word)) return jsxEntities[word];
        unsupported(node, `JSX entity ${entity} is outside the native subset`);
    });
}

function jsxText(node) {
    const lines = node.text.split(/\r\n|[\r\n\u2028\u2029]/);
    if (lines.length === 1) return jsxString(node, lines[0]);
    const parts = [];
    for (let index = 0; index < lines.length; index++) {
        let line = lines[index];
        if (index > 0) line = line.trimStart();
        if (index < lines.length - 1) line = line.trimEnd();
        if (line) parts.push(jsxString(node, line));
    }
    return parts.length ? parts.join(" ") : undefined;
}

function jsxFactory(name, node, invoke = false) {
    const [root, ...members] = name?.split(".") ?? [];
    if (!root || ![root, ...members].every(part => /^[$A-Z_a-z][$\w]*$/.test(part))) {
        unsupported(node, "Classic JSX requires a named factory");
    }
    const symbol = checker.resolveName(root, node, ts.SymbolFlags.Value, false);
    if (members.length && symbol) {
        let type = checker.getTypeOfSymbolAtLocation(symbol, node);
        for (const key of members) {
            const member = checker.getPropertyOfType(type, key);
            if (!member) unsupported(node, `JSX factory member '${key}' cannot be resolved`);
            type = checker.getTypeOfSymbolAtLocation(member, node);
        }
        if (invoke && type.getCallSignatures().some(signature => {
            const declaration = signature.getDeclaration();
            return signature.thisParameter && !(checker.getTypeOfSymbolAtLocation(signature.thisParameter, node).flags & T.Void)
                || !signature.thisParameter && declaration && (ts.isMethodSignature(declaration) || ts.isMethodDeclaration(declaration));
        })) unsupported(node, "A qualified JSX factory must have a free calling convention");
    }
    for (const member of members.reverse()) emit("property", text(member));
    reference(symbol, node);
}

// Generated CSS modules have a closed set of fields. Resolve primitive styles at
// compile time, keeping a fresh style table per instance and token data by reference.
function generatedClass(value) {
    if (!value || !ts.isPropertyAccessExpression(value) || !ts.isIdentifier(value.expression)) return;
    const clause = checker.getSymbolAtLocation(value.expression)?.declarations?.[0];
    if (!clause || !ts.isImportClause(clause) || clause.name?.text !== value.expression.text) return;
    const file = moduleOf(clause.parent);
    if (!inRoot(resolve(workspaceRoot, "build/styles"), file.fileName)) return;
    const exported = file.statements.find(ts.isExportAssignment)?.expression;
    const table = exported && ts.isSatisfiesExpression(exported) ? exported.expression : exported;
    if (!table || !ts.isObjectLiteralExpression(table)) return;
    const rule = table.properties.find(field => ts.isPropertyAssignment(field) && field.name.text === value.name.text)?.initializer;
    if (!rule || !ts.isObjectLiteralExpression(rule) || rule.properties.length > 12 || !staticData(rule)) return;
    const name = rule.properties.find(field => field.name.text === "className")?.initializer;
    if (!name || !ts.isStringLiteral(name)) return;
    for (const field of rule.properties) {
        if (["stateStyles", "mediaStyles"].includes(field.name.text) && !ts.isArrayLiteralExpression(field.initializer)) return;
    }
    return { name: name.text, fields: rule.properties.filter(field => field.initializer !== name
        && (field.name.text !== "stateStyles" || field.initializer.elements.length > 0)).map(field => ({ field, value })) };
}

function generatedStyle(attr) {
    const value = attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression;
    if (!value || !ts.isArrayLiteralExpression(value)) return generatedClass(value);
    if (value.elements.length < 2 || value.elements.length > 4) return;
    const fields = new Map(), names = [];
    for (const element of value.elements) {
        const rule = generatedClass(element);
        // A later class can invalidate recipes by path. Keep that case and
        // concatenated state/media lists on the runtime resolver.
        if (!rule || fields.has("styleTokens")) return;
        names.push(rule.name);
        for (const item of rule.fields) {
            const key = item.field.name.text;
            if ((key === "stateStyles" || key === "mediaStyles") && fields.has(key)) return;
            fields.set(key, item);
        }
    }
    if (fields.size <= 12) return { name: names.join(" "), fields: [...fields.values()] };
}

function jsxInput(attr) {
    const input = templateInputs.get(attr);
    if (input) emit("ref", input);
    else if (!attr.initializer) emit("literal", "true");
    else if (ts.isStringLiteral(attr.initializer)) emit("string", text(jsxString(attr, attr.initializer.text)));
    else if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) expression(attr.initializer.expression);
    else unsupported(attr, "Unsupported JSX property value");
}

function jsxProps(attributes, style) {
    if (!attributes?.length) return emit("literal", "nil");
    // A fixed CSS anchor is already a native Anchor. Share that constant directly
    // with the leaf. Token-backed rules must resolve against the instance first.
    const anchor = style && !style.fields.some(({ field }) => field.name.text === "styleTokens")
        && !attributes.some(attr => ts.isJsxSpreadAttribute(attr) || attr.name.text === "anchor")
        && style.fields.find(({ field }) => field.name.text === "anchor");
    emit("object", attributes.length + (style ? 1 : 0) + (anchor ? 1 : 0));
    for (const attr of attributes) {
        if (ts.isJsxSpreadAttribute(attr)) {
            emit("spread-fields", nativeSpread(attr.expression));
            expression(attr.expression);
            continue;
        }
        emit("field", text(propertyName(attr.name)));
        if (style && attr.name.text === "className") {
            emit("string", text(style.name));
            emit("field", text("style"));
            emit("object", style.fields.length - (anchor ? 1 : 0));
            for (const { field, value } of style.fields) {
                if (anchor && field === anchor.field) continue;
                emit("field", text(field.name.text));
                if (ts.isArrayLiteralExpression(field.initializer) || ts.isObjectLiteralExpression(field.initializer)) {
                    if (field.name.text === "stateStyles" || field.name.text === "mediaStyles") emit("array-copy");
                    emit("property", text(field.name.text));
                    expression(value);
                } else expression(field.initializer);
            }
            if (anchor) {
                emit("field", text("anchor"));
                emit("property", text("anchor"));
                expression(anchor.value);
            }
            continue;
        }
        jsxInput(attr);
    }
}

// A 17th field doubles Lua 5.1's initial hash reservation even when its value is nil.
// For sparse native props, append the last optional expression in source order.
function nativeProps(attributes, style) {
    if (style) return jsxProps(attributes, style);
    const count = attributes.length;
    if (count > 16 && ((count - 1) & (count - 2)) === 0) {
        const last = attributes[count - 1];
        const value = last.initializer && ts.isJsxExpression(last.initializer) && last.initializer.expression;
        const type = value && checker.getTypeAtLocation(value);
        if (type && type.isUnion() && type.types.some(part => part.flags & T.Undefined)) {
            emit("call", 3);
            emit("global", "setField");
            jsxProps(attributes.slice(0, -1));
            emit("string", text(propertyName(last.name)));
            expression(value);
            return;
        }
    }
    jsxProps(attributes);
}

function emitChildren(children, helper) {
    if (helper) {
        emit("call", children.length);
        emit("ref", helper);
    } else emit("array", children.length);
    for (const child of children) {
        if (typeof child === "string") emit("string", text(child));
        else expression(child);
    }
}

function jsx(node) {
    const pragma = (key, argument) => jsxPragma(node.getSourceFile(), key, argument);
    const automatic = kumiJsxFactories.get(node.getSourceFile().fileName);
    if (!automatic && (options.jsx !== ts.JsxEmit.React || pragma("jsxruntime", "runtime") === "automatic")) {
        unsupported(node, "The native compiler requires classic JSX or Kumi's automatic JSX runtime");
    }
    const fragment = ts.isJsxFragment(node);
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const template = templates.get(opening);
    if (template) {
        emit("call", template.args.length);
        emit("ref", template.name);
        for (const input of template.args) jsxInput(input);
        return;
    }
    const children = [];
    for (const child of node.children ?? []) {
        if (ts.isJsxText(child)) {
            const value = jsxText(child);
            if (value !== undefined) children.push(value);
        } else if (ts.isJsxExpression(child)) {
            if (child.dotDotDotToken) unsupported(child, "JSX spread children are unsupported");
            if (child.expression) children.push(child.expression);
        } else children.push(child);
    }
    const leaf = nativeCalls.get(opening);
    if (leaf !== undefined) {
        const attrs = opening.attributes.properties;
        if (leaf.literal) {
            emit("object", 3);
            emit("field", text("kind"));
            emit("string", text(leaf.kind));
            emit("field", text("props"));
            if (attrs.length) nativeProps(attrs, leaf.style);
            else emit("object", 0);
            emit("field", text("children"));
            emit("array", children.length);
            for (const child of children) expression(child);
            return;
        }
        if (leaf.component) {
            emit("call", children.length ? 3 : 2);
            emit("ref", leaf.helper);
            expression(opening.tagName);
            if (attrs.length) jsxProps(attrs);
            else emit("object", 0);
            if (children.length) emitChildren(children, leaf.dynamic);
            return;
        }
        if (leaf.kind) {
            emit("call", 2 + leaf.checks.length);
            emit("ref", leaf.helper);
            if (!children.length) emit("string", text(leaf.kind));
            if (attrs.length) nativeProps(attrs, leaf.style);
            else emit("object", 0);
            if (children.length) emitChildren(children, leaf.dynamic);
            for (const name of leaf.checks) emit("string", text(name));
            return;
        }
        emit("call", 3);
        emit("ref", leaf.helper);
        expression(opening.tagName);
        jsxProps(opening.attributes.properties);
        emit("literal", leaf.plain ? "true" : "false");
        return;
    }
    emit("call", 2 + children.length);
    jsxFactory(automatic?.factory ?? pragma("jsx", "factory") ?? options.jsxFactory, node, true);
    if (fragment) jsxFactory(automatic?.fragment ?? pragma("jsxfrag", "factory") ?? options.jsxFragmentFactory, node);
    else if (ts.isIdentifier(opening.tagName) && ts.isIntrinsicJsxName(opening.tagName.text)) emit("string", text(opening.tagName.text));
    else expression(opening.tagName);
    jsxProps(opening.attributes?.properties);
    for (const child of children) {
        if (typeof child === "string") emit("string", text(child));
        else expression(child);
    }
}

// A spread of a fresh literal has no externally visible identity. Restrict
// flattening to disjoint named fields: nil in a spread cannot erase an earlier key.
function objectFields(node) {
    if (!node.properties.some(ts.isSpreadAssignment)) return node.properties;
    const expanded = recordSpreads(ts, checker, node.getSourceFile()).expanded.get(node);
    if (expanded) return expanded;
    const fields = [], seen = new Set();
    for (const prop of node.properties) {
        const spread = ts.isSpreadAssignment(prop);
        if (spread && !ts.isObjectLiteralExpression(prop.expression)) return node.properties;
        for (const field of spread ? prop.expression.properties : [prop]) {
            if (!ts.isPropertyAssignment(field) && !ts.isShorthandPropertyAssignment(field)
                || !ts.isIdentifier(field.name) && !ts.isStringLiteral(field.name)
                || seen.has(field.name.text) || field.name.text === "__proto__") return node.properties;
            seen.add(field.name.text);
            fields.push(field);
        }
    }
    return fields;
}

const report = reportDir
    ? (await import(pathToFileURL(resolve(sdkRoot, "builder/jsx-report.mjs")).href)).jsxReport(ts, checker, workspaceRoot, entryPath, reportDir, sourceSites)
    : undefined;
const file = program.getSourceFile(entry);
const platform = addon && program.getSourceFile(addonPlatform);
const ui = platform && checker.resolveName("UI", platform, ts.SymbolFlags.Value, false);
let uiCore;
if (addonBinding(ui) === "addonUi") {
    const path = realpathSync(resolve(sdkRoot, "src/index.ts"));
    uiCore = checker.getTypeOfSymbolAtLocation(ui, ui.valueDeclaration).getSymbol()?.declarations?.find(ts.isSourceFile);
    if (!uiCore || uiCore.isDeclarationFile || absolutePath(uiCore) !== path) {
        unsupported(ui.valueDeclaration, "The addon UI global must use @kumi/core from the selected SDK");
    }
}
const {
    exportSymbols, runtimeTarget, moduleOf, staticData, usesAddonUi, moduleIdentity, runtimeExport,
    addonTexture, nativeImageDeclaration, moduleInitializer,
} = moduleResolution(state, {
    checker, ts, addon, resolve, workspaceRoot, inRoot, relative, rootSources, program, unsupported, options,
    link, sdkRoot, createHash, sdkPath, realpathSync, assets, readFileSync, textures, textureCompression, moduleMarker, K, T,
}, {
    addonOwnsPath, collectionConstructor, rawTableConstruction, hostGlobal, valueSymbol, nativeLuaStringCall,
    standardMember, knownString, knownNumber,
});
const {
    stableReadableArgument, emitReadableHostCall, bindNativeTuple, readableHostTuple,
    emitReadableHostProperty, emitReadableTupleRead,
} = readableHost(state, {
    ts, K, checker, T, readableOverrides,
}, {
    hostGlobal, valueSymbol, sdkVariable, canonicalReveal, nativeMultiFunction, nativeMultiCall,
}, {
    callArguments, call,
});
const {
    statements, bindObject, bindTuple, referencesBinding, boundIdentifiers, localDeclaration, statement,
} = createStatementEmitter(state, {
    ts, checker, T, releaseAddon, report, K, unsupported, isDevBuild,
}, {
    structuralLuaTable, nativeMultiCall, nativeRecord, knownTuple, nativeArrayReference, denseMultiCall,
    hasNativeMultiReturn, nativeMultiFunction, valueSymbol, numericIndex, tableType, isOwnedRecord,
    collectionReference, arrayOrSetReference, nativeLuaStringCall, nativeMatchIterator, hostGlobal,
    collectionProjection, nativeRouterEntries, nativeLuaIteration, arrayMethod, denseArrayReference,
    luaArrayAbiReference, addonSource, denseValue,
}, {
    identifier, functionHasSelf, parameters, body, propertyName, expression: node => expression(node),
    booleanCondition, call, bindNativeTuple, callArguments, tableIndex, binding, assignable, returnValue,
    update, rawTableOperation, compoundOperators, compoundAssignment,
});
const expression = createExpressionEmitter(state, {
    ts, K, T, checker, program, addon, releaseAddon, moduleMarker, isDevBuild, unsupported,
}, {
    nativeBase, knownString, addonMethodUsesSelf, objectMethodHasSelf, functionHasSelf, standardMember,
    valueSymbol, rawTableMember, classMethodUsesSelf, nativeArrayReference, tableType, knownTuple,
    numericIndex, nativeMultiCall, readableHostTuple, addonSource, rawTableConstruction,
    collectionConstructor, collectionReference, denseType, denseArrayReference, luaArrayAbiReference,
    knownPresent, nativeClass, collectionSnapshot, denseMultiCall, denseValue, recordKey, arrowReceivesSelf,
    luaAlwaysTruthy, luaTruthValue, luaNullishOr, luaValueFacts, luaValueIsNotClass, knownNumber,
    stringOrNumber,
}, {
    jsx, reference, optionalChain, emitReadableHostProperty, tableIndex, emitReadableTupleRead, call,
    callArguments, spreadCollection, objectFields, propertyName, nativeSpread, objectMethod, parameters,
    referencesBinding, binding, body, parameterPrelude, returnValue, booleanCondition, assignable,
    compoundOperators, compoundAssignment, numberOperand, update,
});
const visit = createModuleVisitor(state, {
    absolutePath, compilerOwnsPath, relative, workspaceRoot, uiCore, ui, usesAddonUi, sdkPath, pathToFileURL,
    resolve, sdkRoot, ts, program, fragments, checker, moduleMarker, addon, entryPaths, modules, disk,
    replayModule, counters, report, kumiJsxFactories, jsxPragma, options, nativeLeaves, realpathSync,
    eventCallbacks, isDevBuild, batchPlans, componentTemplates, K, captureModule,
}, {
    moduleIdentity, exportSymbols, moduleOf, runtimeTarget, runtimeExport, addonTexture,
    nativeImageDeclaration, rememberForwardedRest, rememberCapturedVariables, validateForwardedRest,
    allocationDiagnostics, typeOnlyNamespace, hostGlobal, nativeMultiFunction, addonBinding, boundIdentifiers,
    functionHasSelf,
}, {
    unsupported, identifier, generatedStyle, jsx, body, returnValue, binding, moduleInitializer, expression,
    localDeclaration, propertyName, classBody, statement, parameters, emitCanonicalReveal,
});
emit("entry", await visit(file, file));
report?.write();
if (process.env.KUMI_BUILD_TIMING) {
    console.error(`Kumi TypeScript ${index ? 0 : Math.round(checkedAt - checkingAt)} ms, IR ${Math.round(performance.now() - loweringAt)} ms`);
}
return records;
}
