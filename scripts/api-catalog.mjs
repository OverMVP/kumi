import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { relative } from "node:path";
import ts from "typescript";
import { renderCatalog } from "./api-page.mjs";

const starter = "tests/wow-mock/starter-guides.lua";
const course = "tests/wow-mock/course.lua";
// Each entry names one assertion. An import alone never establishes behavioral coverage.
const cases = [
    ["@kumi/core", "useFrameJob", "tests/lua/bag-containers.ts", "Two refreshes in one frame read and paint the backpack once"],
    ["@kumi/wow", "readBagContainerDelta", "tests/lua/bag-containers.ts", "An unchanged backpack is checked again without repainting"],
    ["@kumi/wow", "useAuraPreparation AuraPreparationGroup AuraPreparationOptions", "tests/lua/aura-preparation.ts", "One wake-up per preparation group"],
    ["kumi/ui", "useAuraList useAuraListProfile", "tests/lua/aura-preparation.ts", "All raid lists share the profile reads and finish"],
    ["@kumi/state", "defineStore computed ref", starter, "Hide the list"],
    ["@kumi/form", "useForm", starter, "Blank name must stay a draft"],
    ["@kumi/search", "createSearchIndex useSearch", starter, "Enter should flush the pending alias query"],
    ["@kumi/router", "onDeactivated", starter, "Leaving Find must clear the query"],
    ["@kumi/animation", "presets", "tests/lua/animation.ts", "shake keeps its duration"],
    ["@kumi/devtools", "createHitchDetector", "tests/lua/devtools-session-trace.ts", "A loading screen is not a hitch"],
    ["@kumi/utils", "formatCount CountForms", "tests/lua/format-count.ts", "Russian counts ending in 12 use the many form"],
    ["@kumi/translate", "configureTranslation useT", "tests/lua/opacity.ts", "An existing translator must use the installed locale"],
    ["@kumi/validate", "v", "tests/lua/opacity.ts", "A missing or invalid saved value must use the fallback label"],
    ["kumi/ui", "Minimap", starter, "Right-click should open Plugins"],
    ["kumi/ui", "useUnit UnitHealth", course, "Same slot, different occupant"],
    ["@kumi/wow", "nameplateHost useAttachedView", course, "Only the fixed HUD should remain"],
];

function moduleGuides() {
    const guides = new Map();
    for (const line of readFileSync("docs/reference.md", "utf8").split(/\r?\n/)) {
        if (!line.startsWith("| `")) continue;
        const [name, task, inputs, combat, example] = line.split("|").slice(1, -1).map(cell => cell.trim().replaceAll("`", ""));
        const link = /^\[(.+)\]\((.+)\)$/.exec(example);
        if (!task || !inputs || !combat || !link || guides.has(name)) throw new Error("Invalid SDK reference row " + line);
        guides.set(name, { task, inputs, combat, example: link[1], href: link[2] });
    }
    return guides;
}

const localPath = file => relative(process.cwd(), file.fileName).replaceAll("\\", "/");
const keyOf = (module, name) => module + ":" + name;

function exampleImports(program, byExport) {
    for (const file of program.getSourceFiles()) {
        const path = localPath(file);
        if (!path.startsWith("examples/")) continue;
        for (const statement of file.statements) {
            if (!ts.isImportDeclaration(statement)) continue;
            const names = statement.importClause?.namedBindings;
            if (!names || !ts.isNamedImports(names)) continue;
            const specifier = statement.moduleSpecifier.text;
            const module = specifier === "@kumi/ui" ? "kumi/ui" : specifier;
            for (const item of names.elements) {
                const card = byExport.get(keyOf(module, (item.propertyName ?? item.name).text));
                if (card && !card.examples.includes(path)) card.examples.push(path);
            }
        }
    }
}

function scenarioLinks(byExport) {
    for (const [module, names, path, assertion] of cases) {
        const lines = readFileSync(path, "utf8").split("\n");
        const line = lines.findIndex(text => text.includes('"' + assertion + '"')) + 1;
        if (!line) throw new Error("Missing documented assertion in " + path + " for " + names);
        for (const name of names.split(" ")) {
            const card = byExport.get(keyOf(module, name));
            if (!card) throw new Error("Unknown scenario export " + module + "." + name);
            card.scenarios.push({ path, line, assertion });
        }
    }
}

const flags = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.WriteArrowStyleSignature;
function classSignature(checker, symbol, node) {
    const type = checker.getTypeOfSymbolAtLocation(symbol, node);
    const signatures = type.getConstructSignatures().map(call => "new " + checker.signatureToString(call, node, flags));
    for (const member of checker.getDeclaredTypeOfSymbol(symbol).getProperties()) {
        const declaration = member.valueDeclaration ?? member.declarations?.[0];
        if (!declaration || !declaration.name || ts.isPrivateIdentifier(declaration.name)) continue;
        if (ts.getCombinedModifierFlags(declaration) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) continue;
        const value = checker.getTypeOfSymbolAtLocation(member, declaration);
        signatures.push(declaration.name.getText() + ": " + checker.typeToString(value, declaration, flags));
    }
    return signatures.join("\n");
}

function describe(checker, symbol) {
    const node = symbol.valueDeclaration ?? symbol.declarations?.[0];
    const file = node.getSourceFile();
    let signature;
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)
        || (ts.isClassDeclaration(node) && ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Ambient)) {
        signature = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed }).printNode(ts.EmitHint.Unspecified, node, file);
    } else if (ts.isClassDeclaration(node)) {
        signature = classSignature(checker, symbol, node);
    } else if (ts.isSourceFile(node)) {
        signature = checker.getExportsOfModule(symbol).filter(member => member.flags & ts.SymbolFlags.Value)
            .map(member => member.name + ": " + checker.typeToString(checker.getTypeOfSymbolAtLocation(member, node), node, flags))
            .sort().join("\n");
    } else {
        const type = checker.getTypeOfSymbolAtLocation(symbol, node);
        const calls = type.getCallSignatures();
        signature = calls.length && !type.getProperties().length
            ? calls.map(call => checker.signatureToString(call, node, flags)).join("\n")
            : checker.typeToString(type, node, flags);
    }
    return {
        source: localPath(file),
        line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        summary: ts.displayPartsToString(symbol.getDocumentationComment(checker)),
        signature,
    };
}

export function groupExports(symbols, guides) {
    const groups = new Map();
    const modules = new Set();
    const keys = new Set();
    for (const { module, name, target } of symbols) {
        const key = keyOf(module, name);
        if (keys.has(key)) throw new Error("Duplicate API entry " + key);
        if (!guides.has(module)) throw new Error("Missing SDK reference row for " + module);
        keys.add(key);
        modules.add(module);
        if (!groups.has(target)) groups.set(target, []);
        const entries = groups.get(target);
        // State is the preferred entry point for reactive primitives re-exported by core.
        const entry = { module, name, key };
        if (module === "@kumi/state") entries.unshift(entry);
        else entries.push(entry);
    }
    for (const name of guides.keys()) if (!modules.has(name)) throw new Error("Obsolete SDK reference row for " + name);
    return groups;
}

export function checkCatalog(program, symbols, emit) {
    const guides = moduleGuides();
    const checker = program.getTypeChecker();
    const cards = [];
    const byExport = new Map();
    for (const [symbol, [primary, ...aliases]] of groupExports(symbols, guides)) {
        const card = { ...primary, aliases, ...describe(checker, symbol), examples: [], scenarios: [] };
        if (!card.signature || !card.source) throw new Error("Missing declaration for " + primary.key);
        cards.push(card);
        for (const entry of [primary, ...aliases]) byExport.set(entry.key, card);
    }
    exampleImports(program, byExport);
    scenarioLinks(byExport);
    const imports = cards.filter(card => card.examples.length).length;
    const scenarios = cards.filter(card => card.scenarios.length).length;
    console.log("API cards", cards.length, "with example imports", imports, "with Lua scenarios", scenarios);
    if (!emit) return;
    const catalog = { modules: Object.fromEntries(guides), cards };
    mkdirSync("build/reference", { recursive: true });
    writeFileSync("build/reference/api.json", JSON.stringify(catalog, null, 2) + "\n");
    writeFileSync("build/reference/index.html", renderCatalog(catalog));
    console.log("Open build/reference/index.html");
}
