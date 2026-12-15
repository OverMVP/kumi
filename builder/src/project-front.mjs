import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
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
const entries = [entry, ...process.argv.slice(12)];
const reportDir = process.env.KUMI_JSX_REPORT;
const sourceSites = reportDir ? new Map() : undefined;
const entryPath = realpathSync(entry);
// SDK fixtures compile like an addon. Their ambient `declare` mocks bind to Lua globals.
const testMode = mode === "test";
const addon = mode === "addon" || testMode;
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

const moduleMarkers = new Set(["Module", "ModuleType", "Injectable", "Inject"]);

function moduleMarker(symbol, name = symbol?.name) {
    const declaration = symbol?.valueDeclaration;
    const expected = moduleMarkers.has(name) ? "src/module.ts" : name === "OnEvent" ? "wow/module-events.ts" : undefined;
    return expected !== undefined && symbol?.name === name && declaration
        && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === expected;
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
        const source = transformSecureSnippets(ts, path, file.text, { program: original, isMarkerSymbol: secureSnippetMarker });
        if (source !== undefined) changes.set(canonical(path), source);
    }
    const firstSecured = changes.size ? ts.createProgram(paths, options, host) : original;
    // Inline computed bindings become getter refs while the type checker still matches the source text.
    const { transformJsxGetters } = await frontend("jsx-getters");
    let derivedBindings = false;
    for (const path of candidates) {
        const file = firstSecured.getSourceFile(path);
        if (file === undefined) continue;
        const source = transformJsxGetters(ts, path, file.text, { program: firstSecured, isComputedSymbol: computedMarker });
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
            program: secured, rejectUnknown: true, isMarkerSymbol: moduleMarker,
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

function computedMarker(symbol) {
    const declaration = symbol?.valueDeclaration;
    return symbol?.name === "computed" && declaration && ts.isFunctionDeclaration(declaration)
        && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "src/reactive-scope.ts";
}

function secureSnippetMarker(symbol) {
    const declaration = symbol?.valueDeclaration;
    return symbol?.name === "secureSnippet" && declaration && ts.isFunctionDeclaration(declaration)
        && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "wow/secure-snippet.ts";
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
const checkedAt = performance.now();
const { directRestUse, allocationDiagnostics } = await import(pathToFileURL(resolve(sdkRoot, "builder/allocation-diagnostics.mjs")).href);
const checker = program.getTypeChecker();
const { searchCompiler, emitSearchPlan } = await import(pathToFileURL(resolve(sdkRoot, "builder/search-index.mjs")).href);
const staticSearch = program.getSourceFiles().some(file => file.fileName.replaceAll("\\", "/").endsWith("/search/index.ts"))
    ? await searchCompiler(ts) : undefined;
const { SyntaxKind: K, TypeFlags: T } = ts;
const { captureModule, replayModule, incrementalIR } = await import(pathToFileURL(resolve(sdkRoot, "builder/module-ir.mjs")).href);
const entryPaths = new Set(entries.map(path => realpathSync(path)));
const modules = new Map(), textures = new Map();
let conversionMs = 0, restoredTextures = 0;
let disk, reused = 0, restored = 0, loweredCount = 0;
if (fragments && mode === "addon" && !reportDir && process.env.KUMI_BUILD_CACHE === "1") {
    try { disk = incrementalIR(ts, program, workspaceRoot, sdkRoot, releaseAddon ? "release" : "dev"); }
    catch (error) { console.warn("Kumi IR cache bypassed:", error.message); }
}
function writeEntry(records, index) {
    const started = performance.now();
    // Defer conversion until release liveness has dropped dev-only assets.
    for (let i = 0; i < records.length; i++) {
        if (!records[i].startsWith("addon-texture\t")) continue;
        const image = textures.get(records[i].split("\t")[2]);
        if (!image.dimensions) {
            const { source, hash, path, format } = image;
            const cache = checkAssets ? undefined : disk;
            image.dimensions = cache?.restoreTexture(assets, path, format);
            if (image.dimensions) restoredTextures++;
            if (!image.dimensions) {
                const args = ["image", "-", "--image-output", resolve(assets, path)];
                if (format === "tga") args.push("--image-input-tga");
                if (checkAssets) args.push("--check");
                const input = readFileSync(source);
                if (createHash("sha256").update(input).digest("hex") !== hash) throw new Error("Texture changed during compilation: " + source);
                const converted = execFileSync(pack, args, { input, encoding: "utf8", windowsHide: true });
                image.dimensions = converted.trim().split(/\s+/u).join("\t");
                cache?.storeTexture(assets, path, format, image.dimensions);
            }
        }
        records[i] += "\t" + image.dimensions;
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
    console.error(`Kumi modules lowered ${loweredCount}, reused ${reused}, restored ${restored}`);
    console.error(`Kumi textures ${Math.round(conversionMs)} ms, restored ${restoredTextures}`);
}
try { disk?.save(); } catch (error) { console.warn("Kumi IR cache write skipped:", error.message); }

async function emitEntry(entry, index) {
const loweringAt = performance.now();
const entryPath = realpathSync(entry);
const nativeCalls = new WeakMap();
const templates = new WeakMap();
const templateInputs = new WeakMap();
const liftedBatches = new WeakMap();
const subscriptionGroups = new WeakMap(), subscriptionRefs = new WeakMap();
const records = ["kumi-project-1"];
const emit = (...parts) => records.push(parts.join("\t"));
const text = value => Buffer.from(value, "utf8").toString("hex");
const ids = new Map();
const textureIds = new Map();
const pathsById = [];
const stack = [];
const bindings = new Map();
const forwardedRest = new WeakSet();
const packedRest = new WeakSet();
const delayedReferences = new WeakSet();
const capturedVariables = new WeakSet();
const patternParameters = new WeakMap();
const addonSourceFiles = new WeakMap();
let unique = 0;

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
    if (!bindings.has(key)) bindings.set(key, `b${++unique}`);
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
    ["rawget", ["wow/lua-table.ts", "wow/frames.ts", "wow/native-hooks.ts", "wow/secure-transaction.ts", "wow/aura-container.ts"]],
    ["rawset", ["wow/lua-table.ts", "wow/frames.ts", "wow/native-hooks.ts", "wow/secure-transaction.ts", "wow/aura-container.ts"]],
    ["getmetatable", ["wow/native-placement.ts", "wow/structural-equals.ts"]],
    ["collectgarbage", ["wow/profiler.ts"]],
    ["setmetatable", ["wow/lua-table.ts", "wow/native-hooks.ts", "wow/readable-api.ts"]],
    ["error", ["wow/readable-api.ts"]],
    ["string", ["wow/lua-string.ts"]],
    ["CreateFrame", ["wow/frames.ts"]],
    ["GameFontNormal", ["wow/view.ts"]],
    ["rawequal", ["wow/view.ts"]],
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
        const path = realpathSync(declaration.getSourceFile().fileName);
        if (sources?.includes(relative(sdkRoot, path).replaceAll("\\", "/"))) return true;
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
    const path = realpathSync(declaration.getSourceFile().fileName);
    if (symbol.name === "kumiAddonTable" && relative(sdkRoot, path).replaceAll("\\", "/") === "wow/addon-manifest.ts") {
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
        && relative(sdkRoot, realpathSync(file.fileName)).replaceAll("\\", "/")
        === "builder/native-lua.d.ts";
}

function nativeMultiFunction(symbol) {
    const declaration = symbol?.valueDeclaration;
    if (symbol?.name !== "$multi" || !declaration || !ts.isVariableDeclaration(declaration)
        || !(ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient)) return false;
    if (nativeLuaDeclaration(declaration)) return true;
    const file = relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/");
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
    if (addon && symbol?.name === "$vararg" && nativeLuaDeclaration(symbol.valueDeclaration) && realpathSync(node.getSourceFile().fileName) === entryPath) {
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
    if (relative(sdkRoot, realpathSync(file.fileName)).replaceAll("\\", "/") !== "wow/native.ts"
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
    if (!patternParameters.has(param)) patternParameters.set(param, `b${++unique}`);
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
        && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === path
        && (declaration.parent.flags & ts.NodeFlags.Const) !== 0 ? declaration : undefined;
}

// Match the SDK declaration, including aliased imports. Never fold an addon's own devBuild variable.
function isDevBuild(node) {
    return ts.isIdentifier(node) && sdkVariable(valueSymbol(node), "devBuild", "src/dev-build.ts") !== undefined;
}

function readableMetatable(init, fieldCount) {
    if (!init || !ts.isCallExpression(init) || init.arguments.length !== 2
        || !ts.isIdentifier(init.expression) || init.expression.text !== "setmetatable"
        || !hostGlobal(valueSymbol(init.expression))) return;
    const [table, meta] = init.arguments;
    if (!ts.isObjectLiteralExpression(table) || !ts.isObjectLiteralExpression(meta)
        || meta.properties.length !== fieldCount
        || !meta.properties.every(field => ts.isPropertyAssignment(field) && ts.isIdentifier(field.name))) return;
    const fields = new Map(meta.properties.map(field => [field.name.text, field.initializer]));
    return { table, fields };
}

function readOnlyApiMetatable(initializer) {
    const view = readableMetatable(initializer, 3);
    if (!view || view.table.properties.length !== 0) return;
    const index = view.fields.get("__index");
    const write = view.fields.get("__newindex");
    if (!index || !ts.isIdentifier(index) || !write || !ts.isIdentifier(write)
        || view.fields.get("__metatable")?.kind !== K.FalseKeyword) return;
    return { index, reject: valueSymbol(write)?.valueDeclaration };
}

function readReadableNamespace(initializer, name, host, reject) {
    if (!ts.isIdentifier(initializer)) return;
    const symbol = valueSymbol(initializer);
    const declaration = sdkVariable(symbol, symbol?.name, "wow/readable-api.ts");
    const view = readOnlyApiMetatable(declaration?.initializer);
    if (!view || view.reject !== reject) return;
    const lookup = valueSymbol(view.index)?.valueDeclaration;
    if (!lookup || !ts.isFunctionDeclaration(lookup) || lookup.getSourceFile() !== declaration.getSourceFile()
        || !lookup.body || lookup.parameters.length !== 3) return;
    const [receiver, , key] = lookup.parameters;
    if (!ts.isIdentifier(receiver.name) || receiver.name.text !== "this"
        || !(checker.getTypeAtLocation(receiver).flags & T.Void) || !ts.isIdentifier(key.name)) return;

    const keySymbol = valueSymbol(key.name);
    const statements = lookup.body.statements;
    const exit = statements.at(-1);
    if (!exit || !ts.isReturnStatement(exit) || !exit.expression || !ts.isElementAccessExpression(exit.expression)) return;
    const nativeLookup = exit.expression;
    const target = nativeLookup.expression;
    if (!ts.isPropertyAccessExpression(target) || target.name.text !== name || !ts.isIdentifier(target.expression)
        || valueSymbol(target.expression) !== host || !ts.isIdentifier(nativeLookup.argumentExpression)
        || valueSymbol(nativeLookup.argumentExpression) !== keySymbol) return;

    const keys = new Set();
    for (const statement of statements.slice(0, -1)) {
        if (!ts.isIfStatement(statement) || statement.elseStatement || !ts.isReturnStatement(statement.thenStatement)
            || !statement.thenStatement.expression || !ts.isBinaryExpression(statement.expression)) return;
        const { left, operatorToken, right } = statement.expression;
        if (operatorToken.kind !== K.EqualsEqualsEqualsToken || !ts.isIdentifier(left)
            || valueSymbol(left) !== keySymbol || !ts.isStringLiteralLike(right)) return;
        keys.add(right.text);
    }
    return keys;
}

function readReadableOverrides(symbol) {
    const declaration = sdkVariable(symbol, "readableApi", "wow/readable-api.ts");
    const view = readOnlyApiMetatable(declaration?.initializer);
    if (!view) return;
    const { index, reject } = view;
    if (!reject || !ts.isFunctionDeclaration(reject) || reject.getSourceFile() !== declaration.getSourceFile()
        || reject.body?.statements.length !== 1) return;
    const [exit] = reject.body.statements;
    if (!ts.isReturnStatement(exit) || !exit.expression || !ts.isCallExpression(exit.expression)
        || !ts.isIdentifier(exit.expression.expression) || exit.expression.expression.text !== "error"
        || !hostGlobal(valueSymbol(exit.expression.expression))) return;
    const methods = sdkVariable(valueSymbol(index), "readableMethods", "wow/readable-api.ts");
    const lookup = readableMetatable(methods?.initializer, 1);
    const raw = lookup?.fields.get("__index");
    if (!raw || !ts.isIdentifier(raw)) return;
    const hostSymbol = valueSymbol(raw);
    const host = sdkVariable(hostSymbol, "api", "wow/native.ts")?.initializer;
    if (!host || !ts.isIdentifier(host) || host.text !== "_G" || !hostGlobal(valueSymbol(host))) return;
    const keys = new Set();
    const guardedReads = new Map();
    const guardedTuples = new Map();
    const namespaces = new Map();
    for (const field of lookup.table.properties) {
        if ((!ts.isMethodDeclaration(field) && !ts.isPropertyAssignment(field)) || !ts.isIdentifier(field.name)) return;
        const name = field.name.text;
        keys.add(name);
        if (ts.isMethodDeclaration(field)) {
            const forwarding = readableHostForwarding(field, hostSymbol, name);
            if (forwarding) guardedReads.set(name, forwarding);
            else {
                const tuple = readableHostTupleForwarding(field, hostSymbol, name);
                if (tuple) guardedTuples.set(name, tuple);
            }
        }
        if (ts.isPropertyAssignment(field)) {
            const nested = readReadableNamespace(field.initializer, name, hostSymbol, reject);
            if (nested) namespaces.set(name, nested);
        }
    }
    return { keys, guardedReads, guardedTuples, namespaces };
}

function readableHostForwarding(field, host, name) {
    if (field.parameters.length !== 2 || field.body?.statements.length !== 1) return false;
    const [receiver, rest] = field.parameters;
    if (!ts.isIdentifier(receiver.name) || receiver.name.text !== "this"
        || !(checker.getTypeAtLocation(receiver).flags & T.Void)
        || !rest.dotDotDotToken || !ts.isIdentifier(rest.name)) return false;
    const [exit] = field.body.statements;
    if (!ts.isReturnStatement(exit) || !exit.expression || !ts.isCallExpression(exit.expression)
        || exit.expression.arguments.length !== 1 || !ts.isIdentifier(exit.expression.expression)) return false;
    if (!canonicalRevealCall(exit.expression)) return false;

    const [raw] = exit.expression.arguments;
    if (!ts.isCallExpression(raw) || !ts.isPropertyAccessExpression(raw.expression)
        || raw.expression.name.text !== name || !ts.isIdentifier(raw.expression.expression)
        || valueSymbol(raw.expression.expression) !== host || raw.arguments.length !== 1) return false;
    const [arg] = raw.arguments;
    if (!ts.isSpreadElement(arg) || !ts.isIdentifier(arg.expression)
        || valueSymbol(arg.expression)?.valueDeclaration !== rest || raw.expression.questionDotToken) return false;
    return raw.questionDotToken ? "optional" : "required";
}

function canonicalRevealCall(node) {
    if (!ts.isCallExpression(node) || node.flags & ts.NodeFlags.OptionalChain || node.arguments.length !== 1
        || !ts.isIdentifier(node.expression)) return false;
    const reveal = valueSymbol(node.expression)?.valueDeclaration;
    const guard = reveal && checker.resolveName("isSecret", reveal, ts.SymbolFlags.Value, false)?.valueDeclaration;
    return canonicalReveal(reveal, guard);
}

function readableHostTupleForwarding(field, host, name) {
    if (field.parameters.length < 1 || field.parameters.length > 2 || field.body?.statements.length !== 2) return;
    const [receiver, input] = field.parameters;
    if (!ts.isIdentifier(receiver.name) || receiver.name.text !== "this"
        || !(checker.getTypeAtLocation(receiver).flags & T.Void)
        || input && (!ts.isIdentifier(input.name) || input.dotDotDotToken || input.initializer)) return;
    const [assignment, exit] = field.body.statements;
    if (!ts.isVariableStatement(assignment) || !(assignment.declarationList.flags & ts.NodeFlags.Const)
        || assignment.declarationList.declarations.length !== 1
        || !ts.isReturnStatement(exit) || !exit.expression || !ts.isCallExpression(exit.expression)
        || !ts.isIdentifier(exit.expression.expression) || !nativeMultiFunction(valueSymbol(exit.expression.expression))) return;
    const { name: pattern, initializer: raw } = assignment.declarationList.declarations[0];
    if (!ts.isArrayBindingPattern(pattern) || !raw || !nativeMultiCall(raw) || !ts.isPropertyAccessExpression(raw.expression)
        || raw.expression.name.text !== name || valueSymbol(raw.expression.expression) !== host
        || raw.arguments.length !== field.parameters.length - 1
        || input && (!ts.isIdentifier(raw.arguments[0]) || valueSymbol(raw.arguments[0])?.valueDeclaration !== input)) return;

    const guards = exit.expression.arguments;
    if (pattern.elements.length === 0 || guards.length !== pattern.elements.length) return;
    for (const [index, slot] of pattern.elements.entries()) {
        const guard = guards[index];
        if (!ts.isBindingElement(slot) || slot.initializer || slot.dotDotDotToken || !ts.isIdentifier(slot.name)
            || !canonicalRevealCall(guard) || !ts.isIdentifier(guard.arguments[0])
            || valueSymbol(guard.arguments[0])?.valueDeclaration !== slot) return;
    }
    return { count: guards.length, arity: raw.arguments.length };
}

function readableHostOverrides(source) {
    const symbol = valueSymbol(ts.isPropertyAccessExpression(source) ? source.name : source);
    if (symbol?.name !== "readableApi") return;
    let overrides = readableOverrides.get(symbol);
    if (overrides === undefined) {
        overrides = readReadableOverrides(symbol) ?? false;
        readableOverrides.set(symbol, overrides);
    }
    return overrides || undefined;
}

function staticMemberName(node) {
    if (node.flags & ts.NodeFlags.OptionalChain) return;
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
        return node.argumentExpression.text;
    }
}

function emitReadableHostProperty(source, name) {
    const overrides = readableHostOverrides(source);
    if (overrides && !overrides.keys.has(name)) {
        emit("property", text(name));
        emit("host-global", "_G");
        return true;
    }

    const namespace = staticMemberName(source);
    if (namespace === undefined) return false;
    const nested = readableHostOverrides(source.expression)?.namespaces.get(namespace);
    if (!nested || nested.has(name)) return false;

    // Keep an escaping namespace as the facade. A direct unguarded lookup has
    // the same host receiver and key as the proven __index fallback.
    emit("property", text(name));
    emit("property", text(namespace));
    emit("host-global", "_G");
    return true;
}

function stableReadableArgument(node) {
    return ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)
        || node.kind === K.TrueKeyword || node.kind === K.FalseKeyword || node.kind === K.NullKeyword;
}

function emitReadableHostCall(node) {
    const callee = node.expression;
    const name = staticMemberName(callee);
    if (name === undefined) return false;
    const forwarding = readableHostOverrides(callee.expression)?.guardedReads.get(name);
    if (!forwarding || !node.arguments.every(stableReadableArgument)) return false;

    // The facade reads the host member after evaluating the caller's arguments.
    // Use the ordinary dispatch for arguments that can change that member.
    if (forwarding === "optional") {
        emit("call", node.arguments.length + 1);
        emit("global", "wowOptionalReadable");
    } else {
        emit("call", 1);
        emit("global", "wowReadable");
        emit("call", node.arguments.length);
    }
    emit("property", text(name));
    emit("host-global", "_G");
    callArguments(node.arguments);
    return true;
}

function readableHostTuple(node) {
    const callee = node.expression;
    const name = staticMemberName(callee);
    if (name === undefined || !node.arguments.every(stableReadableArgument)) return;
    const read = readableHostOverrides(callee.expression)?.guardedTuples.get(name);
    if (read && node.arguments.length === read.arity) return { name, count: read.count };
}

function emitReadableTupleRead(node, name) {
    emit("call", node.arguments.length);
    emit("property", text(name));
    emit("host-global", "_G");
    callArguments(node.arguments);
}

function bindNativeTuple(names, node, predeclared) {
    const readable = readableHostTuple(node);
    if (readable && names.length <= readable.count) {
        emit(predeclared ? "readable-multi-binding" : "readable-multi-local", ...names);
        return emitReadableTupleRead(node, readable.name);
    }
    emit(predeclared ? "multi-binding" : "multi-local", ...names);
    return call(node, "multi");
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
        && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "wow/lua-string.ts";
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
    const constructorParameters = base && !constructor ? [`forwarded-rest:b${++unique}`] : parameters(params);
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
        relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "wow/lua-string.ts");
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
        relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "src/owned-collections.ts")) {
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
        relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "src/owned-collections.ts")) {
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
        relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "src/owned-collections.ts");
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
        && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "router/index.ts";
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
    const path = relative(sdkRoot, node.getSourceFile().fileName).replaceAll("\\", "/");
    return addonSource(node) || path === "form/index.ts" || addon && (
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
        nativeLuaDeclaration(declaration) || generatedPath && realpathSync(declaration.getSourceFile().fileName) === generatedPath)) {
        unsupported(node, "Lua multiple returns require the SDK generated ABI declaration");
    }
    return true;
}

function returnValue(node, owner) {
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
    const brand = hasNativeMultiReturn(node, checker.getReturnTypeOfSignature(signature));
    if (mode === "multi" && !brand) unsupported(node, "Array assignment requires a declared Lua multiple return");
    if (mode === "scalar" && brand) unsupported(node, "Destructure a Lua multiple return in a single declaration");
    const receiver = signature.thisParameter;
    const declaration = signature.getDeclaration();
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
    if (standardMember(node.expression, "Object", "defineProperties") && node.arguments.length === 2
        && relative(sdkRoot, realpathSync(node.getSourceFile().fileName)).replaceAll("\\", "/") === "state/setup-store-view.ts") {
        emit("call", 2);
        emit("global", "setupStoreView");
        return callArguments(node.arguments);
    }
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
        relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "src/owned-collections.ts");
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
    emit("object", attributes.length + (style ? 1 : 0));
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
            emit("object", style.fields.length);
            for (const { field, value } of style.fields) {
                emit("field", text(field.name.text));
                if (ts.isArrayLiteralExpression(field.initializer) || ts.isObjectLiteralExpression(field.initializer)) {
                    if (field.name.text === "stateStyles" || field.name.text === "mediaStyles") emit("array-copy");
                    emit("property", text(field.name.text));
                    expression(value);
                } else expression(field.initializer);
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

function expression(node) {
    if (subscriptionRefs.has(node)) return emit("ref", subscriptionRefs.get(node));
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return jsx(node);
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)
        || ts.isSatisfiesExpression(node)) return expression(node.expression);
    if (node.kind === K.TrueKeyword || node.kind === K.FalseKeyword) {
        if (releaseAddon && ts.isVariableDeclaration(node.parent) && isDevBuild(node.parent.name)) return emit("literal", "false");
        return emit("literal", node.kind === K.TrueKeyword ? "true" : "false");
    }
    if (node.kind === K.NullKeyword) return emit("literal", "nil");
    if (ts.isNumericLiteral(node)) return emit("number", Number(node.text));
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return emit("string", text(node.text));
    if (ts.isTemplateExpression(node)) {
        emit("template", node.templateSpans.length, text(node.head.text));
        for (const span of node.templateSpans) {
            const type = nativeBase(checker.getTypeAtLocation(span.expression));
            const alternatives = type.isUnion() ? type.types : [type];
            if (!alternatives.every(value => value.flags & (T.StringLike | T.NumberLike | T.BooleanLike))) {
                unsupported(span.expression, "Template substitutions require a known string, number or boolean");
            }
            emit("template-part", knownString(type) ? "string" : "scalar", text(span.literal.text));
            expression(span.expression);
        }
        return;
    }
    if (node.kind === K.ThisKeyword) {
        let parent = node.parent;
        while (parent && !ts.isSourceFile(parent)) {
            if (ts.isClassElement(parent) && ts.isClassDeclaration(parent.parent)) {
                const receiver = parent.parameters?.[0];
                const explicit = receiver && ts.isIdentifier(receiver.name) && receiver.name.text === "this";
                if (explicit ? receiver.type?.kind === K.VoidKeyword : addonMethodUsesSelf(parent, parent) === false) {
                    return emit("literal", "nil");
                }
                return emit("self");
            }
            if (ts.isMethodDeclaration(parent) && ts.isObjectLiteralExpression(parent.parent) && objectMethodHasSelf(parent)) {
                return emit("self");
            }
            if ((ts.isFunctionExpression(parent) || ts.isFunctionDeclaration(parent)) && functionHasSelf(parent)) return emit("self");
            if (ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent) || ts.isMethodDeclaration(parent)) break;
            parent = parent.parent;
        }
        unsupported(node, "This expression requires a native receiver");
    }
    if (ts.isIdentifier(node)) {
        const symbol = checker.getSymbolAtLocation(node);
        if (node.text === "undefined" && !symbol?.declarations?.length) return emit("literal", "nil");
        return reference(symbol, node);
    }
    if (ts.isPropertyAccessExpression(node)) {
        if (standardMember(node, "Math", "PI")) return emit("global", "math.pi");
        if (standardMember(node, "Number", "NaN")) return emit("literal", "nan");
        if (standardMember(node, "Number", "POSITIVE_INFINITY")) return emit("global", "math.huge");
        if (standardMember(node, "Number", "NEGATIVE_INFINITY")) return emit("literal", "-inf");
        for (const name of ["MAX_SAFE_INTEGER", "MIN_SAFE_INTEGER", "EPSILON", "MAX_VALUE", "MIN_VALUE"]) {
            if (standardMember(node, "Number", name)) return emit("number", String(Number[name]));
        }
        if (node.flags & ts.NodeFlags.OptionalChain && (!node.questionDotToken || node.expression.flags & ts.NodeFlags.OptionalChain)) {
            return optionalChain(node);
        }
        const symbol = valueSymbol(node.name);
        if (moduleMarker(symbol)) unsupported(node, "Kumi module declaration must be lowered before linking");
        const member = symbol?.valueDeclaration;
        if (rawTableMember(member)) unsupported(node, "A Lua table operation requires its receiver at the call site");
        if (classMethodUsesSelf(member)) {
            unsupported(node, "A class method requires its receiver at the call site");
        }
        if (node.name.text === "length") {
            const type = checker.getTypeAtLocation(node.expression);
            if (knownString(type) && !(node.flags & ts.NodeFlags.OptionalChain)) {
                emit("string-length");
                return expression(node.expression);
            }
            if (nativeArrayReference(node.expression)) {
                if (node.flags & ts.NodeFlags.OptionalChain && !node.questionDotToken) unsupported(node);
                emit(node.questionDotToken ? "optional-length" : "array-length");
                return expression(node.expression);
            }
            if (checker.isArrayType(type) || checker.isTupleType(type)) unsupported(node, "Array length requires a proven dense representation");
        }
        if (node.flags & ts.NodeFlags.OptionalChain) {
            const type = checker.getNonNullableType(checker.getTypeAtLocation(node.expression));
            if (!node.questionDotToken || !tableType(type)) {
                unsupported(node, "Optional access requires a table or undefined");
            }
            emit("optional-property", text(node.name.text));
        } else {
            if (emitReadableHostProperty(node.expression, node.name.text)) return;
            emit("property", text(node.name.text));
        }
        return expression(node.expression);
    }
    if (ts.isElementAccessExpression(node) && node.flags & ts.NodeFlags.OptionalChain
        && (!node.questionDotToken || node.expression.flags & ts.NodeFlags.OptionalChain)) return optionalChain(node);
    if (ts.isElementAccessExpression(node) && node.questionDotToken) {
        if (nativeArrayReference(node.expression) || knownTuple(checker.getNonNullableType(checker.getTypeAtLocation(node.expression)))) {
            emit("optional-array-index");
            expression(node.expression);
            return numericIndex(node.argumentExpression);
        }
        emit("optional-index");
        return tableIndex(node, true);
    }
    if (ts.isElementAccessExpression(node) && !(node.flags & ts.NodeFlags.OptionalChain)) {
        const source = node.expression;
        if (ts.isStringLiteralLike(node.argumentExpression) && emitReadableHostProperty(source, node.argumentExpression.text)) return;
        if (knownString(checker.getTypeAtLocation(source))) {
            emit("call", 2);
            emit("global", "byteAt");
            expression(source);
            return numericIndex(node.argumentExpression);
        }
        if (nativeMultiCall(source)) {
            const index = node.argumentExpression;
            if (ts.isNumericLiteral(index) && Number.isSafeInteger(Number(index.text)) && Number(index.text) < 1000) {
                const offset = Number(index.text) + 1;
                const readable = readableHostTuple(source);
                const guard = ["wowReadable", "wowReadableSecond", "wowReadableThird"][offset - 1];
                if (readable && offset <= readable.count && guard !== undefined) {
                    emit("call", 1);
                    emit("global", guard);
                    emit("spread-native");
                    return emitReadableTupleRead(source, readable.name);
                }
                emit("multi-slot", offset);
                return call(source, "multi");
            }
            emit("array-index");
            emit("multi-array");
            call(source, "multi");
            return numericIndex(index);
        }
        if (nativeArrayReference(node.expression) || knownTuple(checker.getTypeAtLocation(node.expression))) {
            emit("array-index");
            expression(node.expression);
            return numericIndex(node.argumentExpression);
        }
        emit("table-index");
        return tableIndex(node);
    }
    if (ts.isCallExpression(node)) {
        if (addonSource(node) && nativeMultiCall(node)) {
            emit("multi-array");
            return call(node, "multi");
        }
        return call(node);
    }
    if (ts.isNewExpression(node)) {
        if (ts.isIdentifier(node.expression)) {
            const symbol = valueSymbol(node.expression);
            if (symbol?.name === "Error" && symbol.declarations?.some(declaration => program.isSourceFileDefaultLibrary(declaration.getSourceFile()))) {
                const args = node.arguments ?? [];
                if (args.length > 1 || args.some(ts.isSpreadElement)) unsupported(node, "Error construction accepts one message");
                emit("error-value");
                if (args.length) expression(args[0]);
                else emit("literal", "nil");
                return;
            }
        }
        if (rawTableConstruction(node)) {
            if (node.arguments?.length) unsupported(node, "Lua tables only support empty construction");
            return emit("object", 0);
        }
        const collection = collectionConstructor(node);
        if (collection && !node.arguments?.length) return emit("collection", collection);
        if (collection && node.arguments?.length === 1) {
            const [source] = node.arguments;
            const type = checker.getTypeAtLocation(source);
            if ((collection === "map" || collection === "set") && collectionReference(source) === collection) {
                emit("collection-init", collection === "map" ? "copyMap" : "copySet");
                return expression(source);
            }
            if (collection === "map" && nativeArrayReference(source)) {
                const item = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
                if (!item || !knownTuple(item)) unsupported(source, "A native Map initializer requires key and value tuples");
                denseType(source, item);
                emit("collection-init", "mapFromArray");
                return expression(source);
            }
            if (collection === "set" && (denseArrayReference(source) || luaArrayAbiReference(source) || knownTuple(type))) {
                const item = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
                if (!item) unsupported(source, "A native Set initializer requires a known element type");
                if (!knownPresent(item) && addonSource(node) && luaArrayAbiReference(source)) {
                    emit("collection-init", "setFromLuaArray");
                    return expression(source);
                }
                if (!ts.isCallExpression(source) || !standardMember(source.expression, "Object", "values")) denseType(source, item);
                emit("collection-init", "setFromArray");
                return expression(source);
            }
            unsupported(source, "Collection initialization requires a proven native collection or dense sequence");
        }
        if (nativeClass(node.expression)) {
            emit("call", node.arguments?.length ?? 0);
            expression(node.expression);
            callArguments(node.arguments ?? []);
            return;
        }
        const declaration = checker.getResolvedSignature(node)?.getDeclaration();
        if (!collection && declaration && !declaration.getSourceFile().isDeclarationFile
            && checker.getSignaturesOfType(checker.getTypeAtLocation(node.expression), ts.SignatureKind.Construct).length) {
            emit("call", 1 + (node.arguments?.length ?? 0));
            emit("global", "constructClass");
            expression(node.expression);
            callArguments(node.arguments ?? []);
            return;
        }
        unsupported(node, "Construction requires a declared class or an empty native collection");
    }
    if (ts.isArrayLiteralExpression(node)) {
        const snapshot = collectionSnapshot(node);
        if (snapshot) {
            const element = checker.getIndexTypeOfType(checker.getTypeAtLocation(node), ts.IndexKind.Number);
            if (!element) unsupported(node, "A collection snapshot requires a known element type");
            denseType(node, element);
            emit("collection-snapshot", snapshot.field);
            return expression(snapshot.source);
        }
        if (node.elements.length === 1 && ts.isSpreadElement(node.elements[0])) {
            const source = node.elements[0].expression;
            if (ts.isArrayLiteralExpression(source) && source.elements.every(item => !ts.isOmittedExpression(item)
                && !ts.isSpreadElement(item) && knownPresent(checker.getTypeAtLocation(item)))) return expression(source);
            if (nativeMultiCall(source)) {
                emit("multi-array");
                return call(source, "multi");
            }
            if (nativeArrayReference(source) || knownTuple(checker.getTypeAtLocation(source))) {
                emit("array-copy");
                return expression(source);
            }
        }
        const contextual = checker.getContextualType(node);
        const tuple = knownTuple(checker.getTypeAtLocation(node)) || contextual && knownTuple(contextual);
        const luaSlots = tuple || luaArrayAbiReference(node);
        emit("array", node.elements.length);
        for (const element of node.elements) {
            if (ts.isSpreadElement(element)) {
                const source = element.expression;
                const collection = spreadCollection(source);
                if (collection) {
                    emit("spread-array");
                    emit("collection-snapshot", collection.field);
                    expression(collection.source);
                    continue;
                }
                if (denseMultiCall(source)) {
                    emit("spread-array");
                    emit("multi-array");
                    call(source, "multi");
                    continue;
                }
                const type = checker.getTypeAtLocation(source);
                const item = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
                const luaSequence = luaArrayAbiReference(source);
                if (!item || !(denseArrayReference(source) || knownTuple(type) || luaSequence)) unsupported(element, "Array spread requires a proven sequence");
                if (!luaSequence) denseType(element, item);
                emit("spread-array");
                expression(source);
                continue;
            }
            if (!luaSlots) denseValue(element);
            if (luaSlots && ts.isOmittedExpression(element)) emit("literal", "nil");
            else expression(element);
        }
        return;
    }
    if (ts.isObjectLiteralExpression(node)) {
        const properties = objectFields(node);
        emit("object", properties.length);
        for (const property of properties) {
            if (ts.isShorthandPropertyAssignment(property) && !property.objectAssignmentInitializer) {
                emit("field", text(property.name.text));
                reference(checker.getShorthandAssignmentValueSymbol(property), property.name);
            } else if (ts.isPropertyAssignment(property)) {
                if (ts.isNumericLiteral(property.name) || ts.isComputedPropertyName(property.name)) {
                    const key = ts.isNumericLiteral(property.name) ? property.name : property.name.expression;
                    if (!ts.isNumericLiteral(key) && !recordKey(checker.getTypeAtLocation(key))) {
                        unsupported(property.name, "Computed record fields require string or numeric keys");
                    }
                    emit("computed-field");
                    expression(key);
                } else emit("field", text(propertyName(property.name)));
                expression(property.initializer);
            } else if (ts.isSpreadAssignment(property)) {
                emit("spread-fields", nativeSpread(property.expression));
                expression(property.expression);
            } else if (ts.isMethodDeclaration(property)) objectMethod(property);
            else unsupported(property);
        }
        return;
    }
    if (ts.isFunctionExpression(node) && !node.asteriskToken && !node.modifiers?.length) {
        const usesSelf = functionHasSelf(node);
        const opcode = usesSelf ? "object-method" : "arrow";
        const params = parameters(node.parameters, usesSelf);
        const symbol = node.name && checker.getSymbolAtLocation(node.name);
        if (symbol && (referencesBinding(node.body, symbol) || node.parameters.some(param => referencesBinding(param, symbol)))) {
            emit(`named-${opcode}`, binding(symbol, node.name), ...params);
        } else emit(opcode, ...params);
        return body(node.body, node.parameters);
    }
    if (ts.isArrowFunction(node) && !node.modifiers?.length) {
        emit(arrowReceivesSelf(node) ? "arrow-receiver" : "arrow", ...parameters(node.parameters));
        if (ts.isBlock(node.body)) body(node.body, node.parameters);
        else {
            const prelude = parameterPrelude(node.parameters);
            emit("block", 1 + prelude.length);
            for (const step of prelude) step();
            returnValue(node.body, node);
        }
        return;
    }
    if (ts.isTypeOfExpression(node)) {
        emit("type-of");
        return expression(node.expression);
    }
    if (ts.isConditionalExpression(node)) {
        emit(luaAlwaysTruthy(checker.getTypeAtLocation(node.whenTrue)) ? "select-truthy"
            : luaAlwaysTruthy(checker.getTypeAtLocation(node.whenFalse)) ? "select-else-truthy" : "select");
        booleanCondition(node.condition);
        expression(node.whenTrue);
        expression(node.whenFalse);
        return;
    }
    if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        if (op === K.InstanceOfKeyword) {
            if (!nativeClass(node.right)) unsupported(node.right, "Instance tests require a declared native class");
            emit("instance-of");
            expression(node.left);
            return expression(node.right);
        }
        if (op === K.InKeyword) {
            if (!recordKey(checker.getTypeAtLocation(node.left)) || !tableType(checker.getTypeAtLocation(node.right))
                || nativeArrayReference(node.right) || collectionReference(node.right)) {
                unsupported(node, "Membership tests require a string or number key and a record");
            }
            if (ts.isStringLiteral(node.left)) {
                emit("has-property", text(node.left.text));
                return expression(node.right);
            }
            emit("call", 2);
            emit("global", "tableHas");
            expression(node.left);
            return expression(node.right);
        }
        if (op === K.EqualsToken) {
            emit("assignment");
            assignable(node.left);
            return expression(node.right);
        }
        if (op === K.QuestionQuestionEqualsToken) {
            emit("nullish-assignment");
            assignable(node.left);
            return expression(node.right);
        }
        if (op === K.BarBarEqualsToken || op === K.AmpersandAmpersandEqualsToken) {
            if (!addonSource(node) && !luaTruthValue(checker.getTypeAtLocation(node.left))) {
                unsupported(node.left, "Logical assignment requires a Lua-compatible condition");
            }
            emit("logical-assignment", op === K.BarBarEqualsToken ? "or" : "and");
            assignable(node.left);
            return expression(node.right);
        }
        if (compoundOperators.has(op)) return compoundAssignment(node);
        if (op === K.EqualsEqualsToken || op === K.ExclamationEqualsToken) {
            if (node.left.kind !== K.NullKeyword && node.right.kind !== K.NullKeyword) {
                unsupported(node, "Loose equality is only supported for testing null or undefined together");
            }
            const value = node.right.kind === K.NullKeyword ? node.left : node.right;
            emit("binary", op === K.EqualsEqualsToken ? "==" : "~=");
            if (value.kind === K.NullKeyword) emit("literal", "nil");
            else expression(value);
            return emit("literal", "nil");
        }
        if (op === K.QuestionQuestionToken) {
            emit(luaNullishOr(checker.getTypeAtLocation(node.left)) ? "nullish-or" : "nullish");
            expression(node.left);
            return expression(node.right);
        }
        if (op === K.AmpersandAmpersandToken || op === K.BarBarToken) {
            emit("binary", op === K.AmpersandAmpersandToken ? "and" : "or");
            booleanCondition(node.left);
            return expression(node.right);
        }
        if (op === K.EqualsEqualsEqualsToken || op === K.ExclamationEqualsEqualsToken) {
            const comparison = op === K.EqualsEqualsEqualsToken ? "==" : "~=";
            const typeOf = ts.isTypeOfExpression(node.left) ? node.left : node.right;
            const name = typeOf === node.left ? node.right : node.left;
            if (ts.isTypeOfExpression(typeOf) && ts.isStringLiteralLike(name)) {
                const operand = typeOf.expression;
                if (["boolean", "number", "string", "undefined"].includes(name.text)) {
                    emit("primitive-type-test", comparison, name.text === "undefined" ? "nil" : name.text);
                    return expression(operand);
                }
                // Structural annotations can also describe the static members of a compiled class table.
                if (name.text === "object" && (luaValueFacts(operand) & luaValueIsNotClass)) {
                    emit("primitive-type-test", comparison, "table");
                    return expression(operand);
                }
            }
            emit("binary", comparison);
        } else if ([K.MinusToken, K.AsteriskToken, K.AsteriskAsteriskToken, K.SlashToken, K.PercentToken, K.LessThanToken,
            K.LessThanEqualsToken, K.GreaterThanToken, K.GreaterThanEqualsToken].includes(op)) {
            const comparison = [K.LessThanToken, K.LessThanEqualsToken, K.GreaterThanToken, K.GreaterThanEqualsToken].includes(op);
            if (!comparison || !knownString(checker.getTypeAtLocation(node.left)) || !knownString(checker.getTypeAtLocation(node.right))) {
                numberOperand(node.left, "Numeric operator requires a number on the left");
                numberOperand(node.right, "Numeric operator requires a number on the right");
            }
            if (op === K.PercentToken && addon) emit("lua-modulo");
            else emit("binary", op === K.AsteriskAsteriskToken ? "^" : node.operatorToken.getText());
        } else if (op === K.PlusToken) {
            const left = checker.getTypeAtLocation(node.left);
            const right = checker.getTypeAtLocation(node.right);
            if (knownNumber(left) && knownNumber(right)) emit("binary", "+");
            else if (knownString(left) && stringOrNumber(right)
                || stringOrNumber(left) && knownString(right)) emit("binary", "..");
            else if (addonSource(node) && (knownString(left) || knownString(right))) {
                emit("binary", "..");
                if (!stringOrNumber(left)) { emit("call", 1); emit("global", "tostring"); }
                expression(node.left);
                if (!stringOrNumber(right)) { emit("call", 1); emit("global", "tostring"); }
                return expression(node.right);
            }
            else unsupported(node, "Plus requires numeric addition or known string concatenation");
        } else unsupported(node.operatorToken);
        expression(node.left);
        expression(node.right);
        return;
    }
    if (ts.isPrefixUnaryExpression(node) && node.operator === K.ExclamationToken) {
        emit("not");
        return booleanCondition(node.operand);
    }
    if (ts.isPrefixUnaryExpression(node) && node.operator === K.MinusToken) {
        numberOperand(node.operand, "Negation requires a known number");
        emit("negate");
        return expression(node.operand);
    }
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node))
        && (node.operator === K.PlusPlusToken || node.operator === K.MinusMinusToken)) return update(node);
    unsupported(node);
}

function statements(nodes, prelude = []) {
    const executable = nodes.filter(node => !ts.isTypeAliasDeclaration(node) && !ts.isInterfaceDeclaration(node)
        && !(ts.isFunctionDeclaration(node) && !node.body));
    const functions = executable.filter(node => ts.isFunctionDeclaration(node) && node.name && node.body && !node.asteriskToken && !node.modifiers?.length);
    const variables = executable.filter(ts.isVariableStatement).flatMap(node =>
        [...node.declarationList.declarations].filter(declaration => functions.length || capturedVariables.has(declaration)));
    const hoisted = functions.length > 0 || variables.length > 0;
    const count = executable.reduce((total, node) => total + (ts.isVariableStatement(node) ? node.declarationList.declarations.length : 1),
        prelude.length + (hoisted ? 1 : 0));
    emit("block", count);
    for (const step of prelude) step();
    if (hoisted) {
        emit("predeclare-locals", ...functions.map(node => identifier(node.name)), ...variables.flatMap(declaration => bindingNames(declaration.name)));
        for (const node of functions) {
            const usesSelf = functionHasSelf(node);
            emit(usesSelf ? "local-function-self" : "local-function", identifier(node.name), ...parameters(node.parameters, usesSelf));
            body(node.body, node.parameters);
        }
    }
    for (const node of executable) if (!functions.includes(node)) statement(node, variables);
}

function boundIdentifiers(name) {
    if (ts.isIdentifier(name)) return [name];
    return name.elements.flatMap(element => ts.isBindingElement(element) ? boundIdentifiers(element.name) : []);
}

function bindingNames(name) {
    return boundIdentifiers(name).map(identifier);
}

function emitBindingPattern(pattern) {
    const tuple = ts.isArrayBindingPattern(pattern);
    emit("pattern-fields", pattern.elements.filter(ts.isBindingElement).length);
    for (const [index, element] of pattern.elements.entries()) {
        if (!ts.isBindingElement(element)) continue;
        if (element.dotDotDotToken) {
            if (!tuple || !ts.isIdentifier(element.name)) unsupported(element, "Nested rest requires a named array binding");
            emit("tuple-rest", index, identifier(element.name));
            continue;
        }
        const key = tuple ? index + 1 : text(propertyName(element.propertyName ?? element.name));
        const nested = !ts.isIdentifier(element.name);
        emit(tuple ? "tuple-field" : "object-field", key, nested ? "-" : identifier(element.name), element.initializer ? 1 : 0);
        if (element.initializer) expression(element.initializer);
        if (nested) emitBindingPattern(element.name);
    }
}

function bindObject(pattern, read, own, predeclared = false) {
    if (!pattern.elements.length) unsupported(pattern, "Expected at least one object binding");
    if (pattern.elements.some(element => !ts.isIdentifier(element.name))) {
        const locals = bindingNames(pattern);
        if (!locals.length) unsupported(pattern, "Expected an object result binding");
        emit(predeclared ? "pattern-binding" : "pattern-local", ...locals);
        read();
        emitBindingPattern(pattern);
        return;
    }
    let rest = "-";
    const bindings = pattern.elements.flatMap(element => {
        if (element.dotDotDotToken) {
            const proven = own();
            if (!proven && !structuralLuaTable(pattern)) unsupported(element, "Object rest requires a proven native record");
            rest = identifier(element.name) + (proven ? "" : ":structural");
            return [];
        }
        const name = identifier(element.name);
        return [element.initializer ? `${name}:default` : name, text(propertyName(element.propertyName ?? element.name))];
    });
    emit(predeclared ? "object-binding" : "object-local", rest, ...bindings);
    read();
    for (const element of pattern.elements) if (element.initializer) expression(element.initializer);
}

function tupleLocals(pattern) {
    const locals = pattern.elements.map(element => {
        if (ts.isOmittedExpression(element)) return "-";
        if (!ts.isBindingElement(element) || element.dotDotDotToken) unsupported(element);
        return identifier(element.name);
    });
    if (!locals.some(name => name !== "-")) unsupported(pattern, "Expected at least one result binding");
    return locals;
}

function compoundTuple(pattern) {
    return pattern.elements.some(element => ts.isBindingElement(element) && (element.dotDotDotToken || !ts.isIdentifier(element.name)));
}

function bindTuple(pattern, read, predeclared = false) {
    if (compoundTuple(pattern)) {
        const locals = bindingNames(pattern);
        if (!locals.length) unsupported(pattern, "Expected a tuple result binding");
        emit(predeclared ? "pattern-binding" : "pattern-local", ...locals);
        read();
        emitBindingPattern(pattern);
        return;
    }
    const locals = tupleLocals(pattern);
    const bindings = pattern.elements;
    emit(predeclared ? "tuple-binding" : "tuple-local", ...locals.map((name, index) => bindings[index].initializer ? `${name}:default` : name));
    read();
    for (const element of bindings) if (element.initializer) expression(element.initializer);
}

function referencesBinding(node, symbol) {
    if (ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node)) {
        const found = ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
            ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
        if (found === symbol) return node;
    }
    return ts.forEachChild(node, child => referencesBinding(child, symbol));
}

function multiArrayValue(node) {
    while (ts.isParenthesizedExpression(node)) node = node.expression;
    if (ts.isConditionalExpression(node)) {
        emit("select");
        booleanCondition(node.condition);
        multiArrayValue(node.whenTrue);
        return multiArrayValue(node.whenFalse);
    }
    if (!nativeMultiCall(node)) unsupported(node, "Destructure native multiple results from calls");
    emit("multi-array");
    return call(node, "multi");
}

function localDeclaration(declaration, predeclared) {
    const initializer = declaration.initializer;
    if (ts.isObjectBindingPattern(declaration.name)) {
        if (!initializer) unsupported(declaration, "Expected an initialized object binding");
        return bindObject(declaration.name, () => expression(initializer), () => nativeRecord(initializer), predeclared);
    }
    if (ts.isArrayBindingPattern(declaration.name)) {
        if (!initializer) unsupported(declaration, "Array destructuring requires an initializer");
        const bindings = declaration.name.elements;
        const type = checker.getTypeAtLocation(initializer);
        if (type.getProperty("__tstlMultiReturn")) {
            if (!nativeMultiCall(initializer) || compoundTuple(declaration.name) || bindings.some(element => element.initializer)) {
                return bindTuple(declaration.name, () => multiArrayValue(initializer), predeclared);
            }
            return bindNativeTuple(tupleLocals(declaration.name), initializer, predeclared);
        }
        if (!knownTuple(type) && !nativeArrayReference(initializer)) unsupported(declaration, "Array destructuring requires a native tuple or sequence");
        return bindTuple(declaration.name, () => expression(initializer), predeclared);
    }
    const name = identifier(declaration.name);
    const capturesSelf = !predeclared && initializer && referencesBinding(initializer, checker.getSymbolAtLocation(declaration.name));
    emit(predeclared ? "assign" : capturesSelf ? "local-initializer" : "local", name);
    if (initializer && declaration.parent.flags & ts.NodeFlags.Const && denseMultiCall(initializer)) {
        emit("multi-array");
        return call(initializer, "multi");
    }
    if (initializer) return expression(initializer);
    emit("literal", "nil");
}

function assignTuple(node) {
    const source = node.right;
    const type = checker.getTypeAtLocation(source);
    const nativeCall = ts.isCallExpression(source) && !(source.flags & ts.NodeFlags.OptionalChain)
        && hasNativeMultiReturn(source, type);
    const targets = node.left.elements;
    const marker = nativeCall && ts.isIdentifier(source.expression) && nativeMultiFunction(valueSymbol(source.expression));
    if (targets.some(element => !ts.isOmittedExpression(element) && !ts.isIdentifier(element))) {
        const values = targets.map(target => ts.isOmittedExpression(target) ? "-" : `b${++unique}`);
        emit("scoped-block");
        emit("block", 1 + values.filter(name => name !== "-").length);
        const tuple = nativeCall ? undefined : `b${++unique}`;
        if (nativeCall) {
            emit("multi-local", ...values);
            if (marker) {
                emit("multi-list", source.arguments.length);
                callArguments(source.arguments);
            } else call(source, "multi");
        } else {
            if (!knownTuple(type) && !nativeArrayReference(source)) unsupported(source, "Tuple assignment requires a native tuple or sequence");
            emit("local", tuple);
            expression(source);
        }
        for (const [index, target] of targets.entries()) {
            if (ts.isOmittedExpression(target)) continue;
            if (ts.isIdentifier(target)) emit("assign", identifier(target));
            else if (ts.isPropertyAccessExpression(target) && !(target.flags & ts.NodeFlags.OptionalChain)) {
                emit("write", text(target.name.text));
                expression(target.expression);
            } else if (ts.isElementAccessExpression(target) && !(target.flags & ts.NodeFlags.OptionalChain)) {
                if (nativeArrayReference(target.expression)) {
                    emit("lua-array-write");
                    expression(target.expression);
                    numericIndex(target.argumentExpression);
                } else {
                    emit("table-write");
                    tableIndex(target);
                }
            } else unsupported(target, "Expected a local or table field in a tuple assignment");
            if (nativeCall) emit("ref", values[index]);
            else {
                emit("array-index");
                emit("ref", tuple);
                emit("number", index);
            }
        }
        return;
    }
    const names = targets.map(element => ts.isOmittedExpression(element) ? "-" : identifier(element));
    const locals = names.filter(name => name !== "-");
    if (!locals.length || new Set(locals).size !== locals.length) {
        unsupported(node.left, "Tuple assignment requires distinct local targets");
    }
    if (nativeCall && !marker) {
        return bindNativeTuple(names, source, true);
    }
    if (nativeCall || ts.isArrayLiteralExpression(source) && source.elements.every(element => !ts.isSpreadElement(element))) {
        const values = nativeCall ? source.arguments : source.elements;
        emit("multi-binding", ...names);
        emit("multi-list", values.length);
        for (const value of values) {
            if (ts.isOmittedExpression(value)) emit("literal", "nil");
            else expression(value);
        }
        return;
    }
    if (!knownTuple(type) && !nativeArrayReference(source)) unsupported(source, "Tuple assignment requires a native tuple or sequence");
    emit("tuple-binding", ...names);
    return expression(source);
}

function assignObject(node) {
    if (!tableType(checker.getTypeAtLocation(node.right))) unsupported(node.right, "Object assignment requires a table");
    const source = `b${++unique}`;
    emit("scoped-block");
    emit("block", node.left.properties.length + 1);
    emit("local", source);
    expression(node.right);
    for (const property of node.left.properties) {
        const target = ts.isPropertyAssignment(property) ? property.initializer
            : ts.isShorthandPropertyAssignment(property) && !property.objectAssignmentInitializer ? property.name : undefined;
        if (!target) unsupported(property, "Object assignment requires a named field and an assignable target");
        emit("effect-value");
        emit("assignment");
        if (ts.isShorthandPropertyAssignment(property)) {
            emit("target-local", binding(checker.getShorthandAssignmentValueSymbol(property), target));
        } else assignable(target);
        emit("property", text(propertyName(property.name)));
        emit("ref", source);
    }
}

function protectedAncestor(node) {
    for (let child = node, parent = node.parent; parent && !ts.isFunctionLike(parent); child = parent, parent = parent.parent) {
        if (ts.isTryStatement(parent) && (child === parent.tryBlock || child === parent.catchClause)) return parent;
    }
}

function protectedBlockControl(block) {
    let returns = 0;
    function inspect(node) {
        if (ts.isFunctionLike(node)) return;
        if (ts.isReturnStatement(node)) {
            returns = Math.max(returns, node.expression ? 2 : 1);
            return;
        }
        if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
            if (node.label) return node;
            for (let parent = node.parent; parent !== block; parent = parent.parent) {
                if (ts.isIterationStatement(parent, false) || ts.isBreakStatement(node) && ts.isSwitchStatement(parent)) return;
            }
            return node;
        }
        return ts.forEachChild(node, inspect);
    }
    const invalid = inspect(block);
    return { returns, invalid };
}

function nativeIteratorBindings(pattern, prelude) {
    return pattern.elements.map(element => {
        if (ts.isOmittedExpression(element)) return "-";
        if (element.dotDotDotToken || element.initializer) unsupported(element, "Native iterator bindings require fixed slots");
        const { name } = element;
        if (ts.isIdentifier(name)) return identifier(name);
        const type = checker.getTypeAtLocation(name);
        const temporary = `b${++unique}`;
        const read = () => emit("ref", temporary);
        if (ts.isArrayBindingPattern(name) && (knownTuple(type) || nativeArrayReference(name))) prelude.push(() => bindTuple(name, read));
        else if (ts.isObjectBindingPattern(name) && tableType(type)) prelude.push(() => bindObject(name, read, () => isOwnedRecord(type)));
        else unsupported(name, "A nested iterator binding requires a native tuple or table");
        return temporary;
    });
}

function forOf(node) {
    const kind = collectionReference(node.expression);
    const multiItems = denseMultiCall(node.expression);
    const array = multiItems || nativeArrayReference(node.expression) || knownTuple(checker.getTypeAtLocation(node.expression));
    const arrayOrSet = arrayOrSetReference(node.expression);
    const iterator = nativeLuaStringCall(node.expression, "gmatch") || nativeMatchIterator(node.expression);
    const rawPairs = ts.isCallExpression(node.expression) && ts.isIdentifier(node.expression.expression)
        && node.expression.expression.text === "pairs" && hostGlobal(valueSymbol(node.expression.expression));
    const projection = collectionProjection(node.expression);
    const routerEntries = nativeRouterEntries(node.expression);
    const rawIteration = nativeLuaIteration(node.expression);
    const arrayEntries = ts.isCallExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression)
        && !node.expression.arguments.length && !(node.expression.flags & ts.NodeFlags.OptionalChain)
        && arrayMethod(checker.getResolvedSignature(node.expression)?.getDeclaration()) === "entries"
        && (denseArrayReference(node.expression.expression.expression) || luaArrayAbiReference(node.expression.expression.expression))
        ? node.expression.expression.expression : undefined;
    if ((!kind && !array && !arrayOrSet && !iterator && !rawPairs && !projection && !rawIteration && !arrayEntries && !routerEntries)
        || kind === "weakmap"
        || node.awaitModifier || !ts.isVariableDeclarationList(node.initializer)
        || !(node.initializer.flags & ts.NodeFlags.Const) || node.initializer.declarations.length !== 1) {
        unsupported(node, "Iteration currently requires a native collection and a const binding");
    }
    const [{ name }] = node.initializer.declarations;
    const continued = hasContinue(node.statement) ? 1 : 0;
    let prelude = [];
    if (iterator) {
        if (ts.isIdentifier(name)) emit("for-native-values", continued, identifier(name));
        else if (ts.isArrayBindingPattern(name) && name.elements.length && hasNativeMultiReturn(name, checker.getTypeAtLocation(name))) {
            emit("for-native-values", continued, ...nativeIteratorBindings(name, prelude));
        } else unsupported(name, "String captures require a direct iterator binding");
    } else if (rawPairs) {
        if (!ts.isArrayBindingPattern(name) || name.elements.length > 2 || name.elements.some(element => element.initializer)) {
            unsupported(name, "Native pairs require direct key and value bindings");
        }
        const bindings = nativeIteratorBindings(name, prelude);
        emit("for-native-values", continued, ...(bindings.length ? bindings : ["-"]));
    } else if (rawIteration === "iterator") {
        if (ts.isArrayBindingPattern(name)) {
            if (!name.elements.length || name.elements.some(element => element.initializer)
                || !hasNativeMultiReturn(name, checker.getTypeAtLocation(name))) {
                unsupported(name, "A Lua iterator requires direct multiple-result bindings");
            }
            emit("for-native-values", continued, ...nativeIteratorBindings(name, prelude));
        } else if (ts.isIdentifier(name) && !hasNativeMultiReturn(name, checker.getTypeAtLocation(name))) {
            emit("for-native-values", continued, identifier(name));
        } else unsupported(name, "Bind the native iterator result directly");
    } else if (rawIteration === "pairs" || rawIteration === "keys") {
        if (rawIteration === "keys" && ts.isIdentifier(name)) emit("for-raw-table", continued, identifier(name));
        else if (rawIteration === "pairs" && ts.isArrayBindingPattern(name) && name.elements.length > 0 && name.elements.length <= 2
            && !name.elements.some(element => element.initializer)) {
            emit("for-raw-table", continued, ...nativeIteratorBindings(name, prelude));
        }
        else unsupported(name, "Lua table iteration requires direct key and value bindings");
    } else if (routerEntries) {
        if (ts.isIdentifier(name)) emit("for-map-entry-record", continued, identifier(name));
        else if (ts.isArrayBindingPattern(name) && name.elements.length > 0 && name.elements.length <= 2) {
            emit("for-map-entries", continued, ...nativeIteratorBindings(name, prelude));
        } else unsupported(name, "Router entry iteration requires a tuple or named binding");
    } else if (projection) {
        if (ts.isIdentifier(name)) {
            if (projection.field === "key") emit("for-collection", continued, identifier(name));
            else emit("for-collection", continued, "-", identifier(name));
        } else if (ts.isObjectBindingPattern(name) && tableType(checker.getTypeAtLocation(name))) {
            const item = `b${++unique}`;
            if (projection.field === "key") emit("for-collection", continued, item);
            else emit("for-collection", continued, "-", item);
            prelude = [() => bindObject(name, () => emit("ref", item), () => isOwnedRecord(checker.getTypeAtLocation(name)))];
        } else unsupported(name, "Expected an identifier or object binding for a Map key or value");
    } else if (arrayEntries) {
        if (!ts.isArrayBindingPattern(name) || !name.elements.length || name.elements.length > 2 || name.elements.some(element => element.initializer)) {
            unsupported(name, "Array entries require direct index and item bindings");
        }
        const [index, item = "-"] = nativeIteratorBindings(name, prelude);
        emit("for-array-entries", continued, index, item);
    } else if (arrayOrSet) {
        emit("for-array-or-set", continued, identifier(name));
    } else if (array) {
        if (ts.isIdentifier(name)) emit("for-array", continued, identifier(name));
        else if (ts.isObjectBindingPattern(name)) {
            const element = checker.getIndexTypeOfType(checker.getTypeAtLocation(node.expression), ts.IndexKind.Number);
            if (!element || !tableType(element)) unsupported(name, "Array object bindings require table items");
            const item = `b${++unique}`;
            emit("for-array", continued, item);
            prelude = [() => bindObject(name, () => emit("ref", item), () => isOwnedRecord(element))];
        }
        else if ((denseArrayReference(node.expression) || luaArrayAbiReference(node.expression)) && ts.isArrayBindingPattern(name)) {
            const element = checker.getIndexTypeOfType(checker.getTypeAtLocation(node.expression), ts.IndexKind.Number);
            if (!element || !knownTuple(element)) unsupported(name, "Array loop destructuring requires tuple items");
            if (compoundTuple(name) || name.elements.some(binding => binding.initializer)) {
                const item = `b${++unique}`;
                emit("for-array", continued, item);
                prelude = [() => bindTuple(name, () => emit("ref", item))];
            } else emit("for-array-tuple", continued, ...tupleLocals(name));
        } else unsupported(name);
    } else if (kind === "set") emit("for-collection", continued, identifier(name));
    else {
        if (!ts.isArrayBindingPattern(name) || !name.elements.length || name.elements.length > 2) {
            unsupported(name, "A Map loop requires a key binding or key and value bindings");
        }
        emit("for-collection", continued, ...nativeIteratorBindings(name, prelude));
    }
    if (rawPairs || rawIteration === "iterator" && ts.isCallExpression(node.expression)) {
        emit("iterator-call");
        call(node.expression, "iterator");
    } else if (multiItems) {
        emit("multi-array");
        call(node.expression, "multi");
    } else expression(projection?.source ?? arrayEntries ?? node.expression);
    const block = node.statement;
    statements(ts.isBlock(block) ? block.statements : [block], prelude);
}

function hasContinue(node) {
    if (ts.isContinueStatement(node)) return !node.label;
    if (ts.isFunctionLike(node) || ts.isIterationStatement(node, false)) return false;
    return ts.forEachChild(node, child => hasContinue(child) || undefined) === true;
}

function forIn(node) {
    const [binding] = ts.isVariableDeclarationList(node.initializer) ? node.initializer.declarations : [];
    if (!binding || node.initializer.declarations.length !== 1 || !(node.initializer.flags & ts.NodeFlags.BlockScoped)
        || !ts.isIdentifier(binding.name) || !structuralLuaTable(node.expression) || collectionReference(node.expression)) {
        unsupported(node, "Key iteration requires a Lua table and a local identifier");
    }
    emit("for-raw-table", hasContinue(node.statement) ? 1 : 0, identifier(binding.name));
    expression(node.expression);
    body(node.statement);
}

function nativeSwitch(node) {
    function breaksSwitch(child) {
        if (ts.isBreakStatement(child)) return child.label === undefined;
        if (ts.isFunctionLike(child) || ts.isIterationStatement(child, false) || ts.isSwitchStatement(child)) return false;
        return ts.forEachChild(child, nested => breaksSwitch(nested) || undefined) === true;
    }
    function switchArm(arm) {
        if (arm.breakable) {
            emit("block", 1);
            emit("breakable-block");
        }
        statements(arm.body);
    }
    const arms = node.caseBlock.clauses;
    let fallback;
    const cases = [];
    let labels = [];
    for (const arm of arms) {
        if (ts.isCaseClause(arm)) {
            labels.push(arm.expression);
            if (arm.statements.length === 0) continue;
        } else if (labels.length) {
            unsupported(arm, "A grouped native switch case cannot fall through to default");
        }
        const last = arm.statements.at(-1);
        const terminal = last && (ts.isBlock(last) ? last.statements.at(-1) : last);
        const endsInBreak = last && ts.isBreakStatement(last) && !last.label;
        const body = endsInBreak ? arm.statements.slice(0, -1) : arm.statements;
        const terminates = terminal && (ts.isReturnStatement(terminal) || ts.isBreakStatement(terminal) && !terminal.label);
        const breakable = body.some(breaksSwitch);
        if ((!terminates && arm !== arms.at(-1)) || breakable && body.some(hasContinue)
            || body.some(child => ts.isVariableStatement(child) || ts.isFunctionDeclaration(child) || ts.isClassDeclaration(child))) {
            unsupported(arm, "Native switch requires terminal arms with block-scoped declarations");
        }
        if (ts.isCaseClause(arm)) {
            cases.push({ labels, body, breakable });
            labels = [];
        } else fallback = { body, breakable };
    }
    if (labels.length) cases.push({ labels, body: [] });
    emit("switch", cases.length, fallback === undefined ? 0 : 1);
    expression(node.expression);
    for (const arm of cases) {
        emit("case", ...arm.labels.map(label => {
            const type = checker.getTypeAtLocation(label);
            const alternatives = type.isUnion() ? type.types : [type];
            const scalars = T.StringLike | T.NumberLike | T.BooleanLike | T.Undefined | T.Null;
            return alternatives.every(value => value.flags & scalars) ? "value" : "identity";
        }));
        for (const label of arm.labels) expression(label);
        switchArm(arm);
    }
    if (fallback) switchArm(fallback);
}

function forClassic(node) {
    const declarations = node.initializer;
    const continued = hasContinue(node.statement) ? 1 : 0;
    if (!declarations) {
        emit(node.incrementor ? "for-existing" : "while", continued);
    } else {
        if (!ts.isVariableDeclarationList(declarations) || !(declarations.flags & ts.NodeFlags.Let)
            || declarations.declarations.length !== 1 || !declarations.declarations[0].initializer) {
            unsupported(node, "A classic for loop requires one initialized let binding");
        }
        const [{ name, initializer }] = declarations.declarations;
        emit("for-classic", continued, identifier(name));
        expression(initializer);
    }
    if (node.condition) booleanCondition(node.condition);
    else emit("literal", "true");
    body(node.statement);
    if (!declarations && !node.incrementor) return;
    emit("block", node.incrementor ? 1 : 0);
    if (node.incrementor) {
        emit("effect-value");
        expression(node.incrementor);
    }
}

function statement(node, predeclared = []) {
    if (ts.isBlock(node)) {
        emit("scoped-block");
        return body(node);
    }
    if (ts.isReturnStatement(node)) {
        let parent = node.parent;
        while (parent && !ts.isFunctionLike(parent)) parent = parent.parent;
        if (protectedAncestor(node)) {
            if (parent && ts.isConstructorDeclaration(parent)) unsupported(node, "Protected constructor returns are unsupported");
            if (!node.expression) return emit("try-exit");
            if (hasNativeMultiReturn(node.expression, checker.getTypeAtLocation(node.expression))) {
                unsupported(node, "Protected multiple-result returns are unsupported");
            }
            emit("try-return");
            return expression(node.expression);
        }
        if (parent && ts.isConstructorDeclaration(parent)) {
            if (node.expression) unsupported(node, "Constructors returning a replacement instance are unsupported");
            emit("return");
            return emit("self");
        }
        return returnValue(node.expression, parent);
    }
    if (ts.isThrowStatement(node)) {
        emit("raise");
        return expression(node.expression);
    }
    if (ts.isTryStatement(node)) {
        const { tryBlock, catchClause, finallyBlock } = node;
        const attempted = protectedBlockControl(tryBlock);
        const caught = catchClause && protectedBlockControl(catchClause.block);
        const invalid = attempted.invalid ?? caught?.invalid;
        if (invalid) unsupported(invalid, "Protected blocks require local loop control");
        const catchName = catchClause?.variableDeclaration?.name;
        emit("try", catchClause ? 1 : 0, catchName ? identifier(catchName) : "-", finallyBlock ? 1 : 0,
            Math.max(attempted.returns, caught?.returns ?? 0), protectedAncestor(node) ? 1 : 0);
        body(tryBlock);
        if (catchClause) body(catchClause.block);
        if (finallyBlock) body(finallyBlock);
        return;
    }
    if (ts.isIfStatement(node)) {
        if (isDevBuild(node.expression)) {
            const branch = releaseAddon ? node.elseStatement : node.thenStatement;
            emit("scoped-block");
            return branch ? body(branch) : statements([]);
        }
        emit("if", node.elseStatement ? 1 : 0);
        booleanCondition(node.expression);
        body(node.thenStatement);
        if (node.elseStatement) body(node.elseStatement);
        return;
    }
    if (ts.isVariableStatement(node) && !node.modifiers?.length && node.declarationList.flags & ts.NodeFlags.BlockScoped) {
        for (const declaration of node.declarationList.declarations) localDeclaration(declaration, predeclared.includes(declaration));
        return;
    }
    if (ts.isForOfStatement(node)) return forOf(node);
    if (ts.isForInStatement(node)) return forIn(node);
    if (ts.isForStatement(node)) return forClassic(node);
    if (ts.isWhileStatement(node)) {
        emit("while", hasContinue(node.statement) ? 1 : 0);
        booleanCondition(node.expression);
        return body(node.statement);
    }
    if (ts.isDoStatement(node)) {
        emit("do-while", hasContinue(node.statement) ? 1 : 0);
        body(node.statement);
        return booleanCondition(node.expression);
    }
    if (ts.isBreakStatement(node) && !node.label) return emit("break");
    if (ts.isContinueStatement(node) && !node.label) return emit("continue");
    if (ts.isSwitchStatement(node)) return nativeSwitch(node);
    if (ts.isExpressionStatement(node)) {
        const group = subscriptionGroups.get(node);
        if (group) {
            emit("scoped-block");
            emit("block", group.length + 1);
            for (const arrow of group) {
                const name = `b${++unique}`;
                emit("local", name);
                expression(arrow);
                subscriptionRefs.set(arrow, name);
                report?.batch(arrow, 0, "event");
                report?.resolved(arrow, "subscription");
            }
        }
        let value = node.expression;
        while (ts.isParenthesizedExpression(value)) value = value.expression;
        if (ts.isVoidExpression(value) || ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) {
            emit("effect-value");
            return expression(ts.isVoidExpression(value) ? value.expression : value);
        }
        if (ts.isDeleteExpression(value)) {
            const target = value.expression;
            if (ts.isPropertyAccessExpression(target) && !(target.flags & ts.NodeFlags.OptionalChain)
                && tableType(checker.getTypeAtLocation(target.expression)) && !collectionReference(target.expression)
                && !nativeArrayReference(target.expression)) {
                emit("write", text(target.name.text));
                expression(target.expression);
                return emit("literal", "nil");
            }
            if (!ts.isElementAccessExpression(target) || target.flags & ts.NodeFlags.OptionalChain) {
                unsupported(value, "Delete requires a direct Lua table or array slot");
            }
            if (nativeArrayReference(target.expression)) {
                emit("lua-array-write");
                expression(target.expression);
                numericIndex(target.argumentExpression);
            } else {
                emit("table-write");
                tableIndex(target);
            }
            return emit("literal", "nil");
        }
        if ((ts.isPrefixUnaryExpression(value) || ts.isPostfixUnaryExpression(value))
            && (value.operator === K.PlusPlusToken || value.operator === K.MinusMinusToken)) {
            emit("effect-value");
            return update(value);
        }
        if (ts.isCallExpression(value)) {
            if (rawTableOperation(value, checker.getResolvedSignature(value)?.getDeclaration(), true)) return;
            emit("effect");
            return call(value, "discard");
        }
        if (ts.isBinaryExpression(value) && compoundOperators.has(value.operatorToken.kind)) {
            emit("effect-value");
            return compoundAssignment(value);
        }
        if (ts.isBinaryExpression(value) && value.operatorToken.kind === K.QuestionQuestionEqualsToken && ts.isIdentifier(value.left)) {
            emit("nil-assign", identifier(value.left));
            return expression(value.right);
        }
        if (ts.isBinaryExpression(value) && [K.QuestionQuestionEqualsToken, K.BarBarEqualsToken, K.AmpersandAmpersandEqualsToken]
            .includes(value.operatorToken.kind)) {
            emit("effect-value");
            return expression(value);
        }
        if (ts.isBinaryExpression(value) && value.operatorToken.kind === K.EqualsToken) {
            if (ts.isArrayLiteralExpression(value.left)) return assignTuple(value);
            if (ts.isObjectLiteralExpression(value.left)) return assignObject(value);
            if (ts.isPropertyAccessExpression(value.left) && value.left.name.text === "length"
                && !(value.left.flags & ts.NodeFlags.OptionalChain)
                && (denseArrayReference(value.left.expression) || addonSource(node) && ts.isNumericLiteral(value.right)
                    && Number(value.right.text) === 0 && luaArrayAbiReference(value.left.expression))) {
                emit("array-trim");
                expression(value.left.expression);
                return numericIndex(value.right);
            }
            if (ts.isElementAccessExpression(value.left) && !(value.left.flags & ts.NodeFlags.OptionalChain)
                && denseArrayReference(value.left.expression)) {
                denseValue(value.right);
                emit("array-write");
                expression(value.left.expression);
                numericIndex(value.left.argumentExpression);
                return expression(value.right);
            }
            if (ts.isElementAccessExpression(value.left) && !(value.left.flags & ts.NodeFlags.OptionalChain)
                && (nativeArrayReference(value.left.expression) || knownTuple(checker.getTypeAtLocation(value.left.expression)))) {
                emit("lua-array-write");
                expression(value.left.expression);
                numericIndex(value.left.argumentExpression);
                return expression(value.right);
            }
            if (ts.isElementAccessExpression(value.left) && !(value.left.flags & ts.NodeFlags.OptionalChain)) {
                emit("table-write");
                tableIndex(value.left);
                return expression(value.right);
            }
            if (ts.isIdentifier(value.left)) emit("assign", identifier(value.left));
            else if (ts.isPropertyAccessExpression(value.left) && !(value.left.flags & ts.NodeFlags.OptionalChain)) {
                if (collectionReference(value.left.expression)) unsupported(value.left, "Native collections do not accept property writes");
                if (value.left.name.text === "length" && nativeArrayReference(value.left.expression)) unsupported(value.left, "Only dense arrays can change length");
                emit("write", text(value.left.name.text));
                expression(value.left.expression);
            } else unsupported(value.left, "Assignment requires a local variable or a named property");
            return expression(value.right);
        }
    }
    unsupported(node);
}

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
    return declaration && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "src/image-imports.d.ts";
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
    const path = direct ? relative(workspaceRoot, requested).replaceAll("\\", "/") : `KumiGenerated/Assets/${hash}.tga`;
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
    ["rawField", ["wow/lua-table.ts", 2]],
    ["createFrameDriver", ["src/frame-scheduler.ts", 2]],
]);

function initializedFactory(node) {
    const declaration = checker.getResolvedSignature(node)?.getDeclaration();
    const factory = declaration && ts.isFunctionDeclaration(declaration) && startupFactories.get(declaration.name?.text);
    if (!factory) return false;
    const [expected, argumentsRule] = factory;
    const source = relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/");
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
                && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "src/module.ts") {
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
                    && property.name.text === "providers")) return moduleInitializer(node.arguments[0]);
            }
            if (target.name === "defineStore" && declaration && (node.arguments.length === 2 || node.arguments.length === 3)
                && relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "state/setup-store.ts") {
                for (const argument of node.arguments) moduleInitializer(argument);
                return;
            }
            if (target.name === "createSignalFactory" && declaration &&
                relative(sdkRoot, realpathSync(declaration.getSourceFile().fileName)).replaceAll("\\", "/") === "src/signal-kernel.ts"
                && node.arguments.every(arg => ts.isIdentifier(arg) || ts.isArrowFunction(arg))) return;
        }
    }
    unsupported(node, "Module initialization requires static data or an initialized import with safe arguments");
}

async function visit(file, origin) {
    const path = realpathSync(file.fileName);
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

    if (relative(sdkRoot, path).replaceAll("\\", "/") === "src/signal-kernel.ts") {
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
            if (cached) reused++;
            else restored++;
            report?.replay(cached.report);
            modules.set(path, cached || { tape });
            stack.pop();
            pathsById[id] = path;
            ids.set(path, id);
            return id;
        }
        loweredCount++;
        const start = records.length;
        const checkpoint = report?.checkpoint();
        rememberForwardedRest(file);
        rememberCapturedVariables(file);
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
            bindings.clear();
            unique = 0;
        }
        for (const [operation, name, ...operands] of imports) {
            emit(operation, fragments ? identifier(name) : name, ...operands);
        }
        const factory = kumiJsxFactories.get(file.fileName)?.factory ?? jsxPragma(file, "jsx", "factory") ?? options.jsxFactory;
        const sdkPaths = new Map();
        function sdkPath(declaration) {
            const source = declaration.getSourceFile().fileName;
            if (!sdkPaths.has(source)) sdkPaths.set(source, relative(sdkRoot, realpathSync(source)).replaceAll("\\", "/"));
            return sdkPaths.get(source);
        }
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
                const name = `b${++unique}`;
                emit("import", name, id, text(spec.helper));
                helpers.set(spec, name);
            }
            if (dynamic && !helpers.has(dynamic)) {
                const name = `b${++unique}`;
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
                const helper = `b${++unique}`;
                batchHelpers.set(kind, helper);
                emit("import", helper, id, text(kind + "Inputs"));
            }
        }
        for (const [name, forward] of forwarded) emit("re-export", text(name), ...forward);
        for (const sites of componentTemplates(ts, checker, leaves)) {
            const first = sites[0];
            const name = `b${++unique}`;
            const params = first.args.map(() => `b${++unique}`);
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
            const name = `b${++unique}`;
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
        for (const node of file.statements) {
            if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node)) continue;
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
                emit("binding", text("default"), `b${++unique}`);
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
            const name = node.name ? identifier(node.name) : `b${++unique}`;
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

const report = reportDir
    ? (await import(pathToFileURL(resolve(sdkRoot, "builder/jsx-report.mjs")).href)).jsxReport(ts, checker, workspaceRoot, entryPath, reportDir, sourceSites)
    : undefined;
const file = program.getSourceFile(entry);
const platform = addon && program.getSourceFile(addonPlatform);
const ui = platform && checker.resolveName("UI", platform, ts.SymbolFlags.Value, false);
let uiCore;
let uiLinked = false;
if (addonBinding(ui) === "addonUi") {
    const path = realpathSync(resolve(sdkRoot, "src/index.ts"));
    uiCore = checker.getTypeOfSymbolAtLocation(ui, ui.valueDeclaration).getSymbol()?.declarations?.find(ts.isSourceFile);
    if (!uiCore || uiCore.isDeclarationFile || realpathSync(uiCore.fileName) !== path) {
        unsupported(ui.valueDeclaration, "The addon UI global must use @kumi/core from the selected SDK");
    }
}
emit("entry", await visit(file, file));
report?.write();
if (process.env.KUMI_BUILD_TIMING) {
    console.error(`Kumi TypeScript ${index ? 0 : Math.round(checkedAt - checkingAt)} ms, IR ${Math.round(performance.now() - loweringAt)} ms`);
}
return records;
}
