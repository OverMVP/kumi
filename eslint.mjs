// Kumi's project rules: the layer order inside a feature, public module APIs and the WoW boundary.
//
//   import ts from "@typescript-eslint/eslint-plugin";
//   import parser from "@typescript-eslint/parser";
//   import { kumiRules } from "<kumi package>/eslint.mjs";
//   export default kumiRules({ parser, plugin: ts });
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { lintReactiveJsx } from "./builder/no-static-ref-read.mjs";
import ts from "typescript";
import { allocationDiagnostics } from "./builder/allocation-diagnostics.mjs";
import { cssLint } from "./builder/css-lint.mjs";
import { scalarRecords } from "./builder/scalar-records.mjs";
import { storeWriteIssue } from "./builder/store-writes.mjs";
import { functionSize } from "./builder/function-size.mjs";

function diagnosticLocation(source, node) {
    const start = source.getLineAndCharacterOfPosition(node.getStart(source));
    const end = source.getLineAndCharacterOfPosition(node.getEnd());
    return {
        start: { line: start.line + 1, column: start.character },
        end: { line: end.line + 1, column: end.character },
    };
}

const allocationCache = new WeakMap();
function allocationRule(strict) {
    return {
        meta: { type: "problem", schema: [], messages: { allocation: "{{message}}" } },
        create(context) {
            const { program, esTreeNodeToTSNodeMap } = context.sourceCode.parserServices;
            if (!program) return {};
            return {
                "Program:exit"(root) {
                    const source = esTreeNodeToTSNodeMap.get(root);
                    let bySource = allocationCache.get(program);
                    if (!bySource) {
                        bySource = new WeakMap();
                        allocationCache.set(program, bySource);
                    }
                    let issues = bySource.get(source);
                    if (!issues) {
                        issues = allocationDiagnostics(ts, program, source);
                        bySource.set(source, issues);
                    }
                    for (const { node, message, strict: required } of issues) {
                        if (required !== strict) continue;
                        context.report({
                            loc: diagnosticLocation(source, node),
                            messageId: "allocation",
                            data: { message },
                        });
                    }
                },
            };
        },
    };
}

const storeWrites = {
    meta: { type: "problem", schema: [] },
    create(context) {
        const { program, esTreeNodeToTSNodeMap } = context.sourceCode.parserServices;
        if (!program) return {};
        return {
            "CallExpression[callee.property.name='assign']"(node) {
                const message = storeWriteIssue(ts, program, esTreeNodeToTSNodeMap.get(node));
                if (message) context.report({ node, message });
            },
        };
    },
};

const luaRules = { rules: { "readonly-store": storeWrites, hot: allocationRule(false), noalloc: allocationRule(true), "function-size": functionSize } };

const sdkPackage = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).name;
const reactiveDiagnostics = new WeakMap();

/** Adapt the compiler's JSX analysis to the editor without maintaining a second implementation. */
export function reactiveJsxRule(ts) {
    return {
        meta: {
            type: "problem",
            docs: { description: "Keep Kumi JSX bindings reactive and list identity stable." },
            schema: [],
            messages: { reactive: "{{message}}" },
        },
        create(context) {
            const services = context.sourceCode.parserServices;
            return {
                "Program:exit"(node) {
                    if (services.program === undefined)
                        throw new Error("Kumi JSX rules require the project's TypeScript parser services");
                    const program = services.program;
                    let bySource = reactiveDiagnostics.get(program);
                    if (bySource === undefined) {
                        bySource = new Map();
                        const root = resolve(context.settings.kumiRoot ?? context.cwd, "src");
                        const sources = program.getSourceFiles().filter((source) => {
                            const path = relative(root, source.fileName);
                            return !source.isDeclarationFile && !isAbsolute(path) && !path.startsWith(".." + sep);
                        });
                        lintReactiveJsx(ts, sources, program.getTypeChecker(), (target, message) => {
                            const source = target.getSourceFile();
                            const diagnostics = bySource.get(source) ?? [];
                            diagnostics.push({ target, message });
                            bySource.set(source, diagnostics);
                        }, program.getCompilerOptions());
                        reactiveDiagnostics.set(program, bySource);
                    }
                    const source = services.esTreeNodeToTSNodeMap.get(node);
                    for (const { target, message } of bySource.get(source) ?? []) {
                        context.report({
                            loc: diagnosticLocation(source, target),
                            messageId: "reactive",
                            data: { message },
                        });
                    }
                },
            };
        },
    };
}

const NATIVE_NAMES = [
    "api",
    "readableApi",
    "rawField",
    "setRawField",
    "createFrame",
    "reveal",
    "isSecret",
    "savedVariablesStorage",
];
const GAME_GLOBALS = [
    "_G",
    "CreateFrame",
    "UIParent",
    "GameTooltip",
    "InCombatLockdown",
    "GetTime",
    "GetMoney",
    "GetCursorInfo",
    "ClearCursor",
    "C_Container",
    "C_Item",
    "C_Spell",
    "C_SpellBook",
    "C_ToyBox",
    "C_AddOns",
    "C_Timer",
    "SlashCmdList",
    "geterrorhandler",
    "hooksecurefunc",
    "issecretvalue",
];

const method = (names) => "CallExpression[callee.type='MemberExpression'][callee.property.name=/^(" + names + ")$/]";
const member = (names) => "MemberExpression[property.name=/^(" + names + ")$/]";
const combat =
    "Use canWriteRegion(frame) before writing to a frame, isCombatLocked() for the lockdown state, " +
    "or useCombat() in stores and components. They come from @kumi/wow and treat unreadable states the same way.";

/**
 * Native calls the SDK wraps. Addon code, the api layer included, calls the wrapper, so combat, protection, scope and
 * secret handling stay in one place. A rawField lookup of the same name is reported too.
 */
const SDK_WRAPPED = [
    {
        selector: method("CreateFrame|CreateTexture|SetTexture|SetAttribute|SetVertexColor|SetPoint|SetScript"),
        message: "Declare frames, textures and scripts in JSX, or use a typed SDK helper.",
    },
    { selector: method("SetAllPoints"), message: "Use fillNativeRegion(region, target) from @kumi/wow." },
    {
        selector: method("HookScript"),
        message:
            "Use hookScript(frame, script, handler, scope) from @kumi/wow. It stops with the scope and accepts edit box scripts.",
    },
    {
        selector: method("IsProtected"),
        message:
            "Use canWriteRegion(frame) before writing to a frame, or isProtectedRegion / isUnprotectedRegion from @kumi/wow.",
    },
    { selector: member("InCombatLockdown"), message: combat },
    {
        selector: member("hooksecurefunc"),
        message: "Use hookSecureFunction or hookSecureMethod from @kumi/wow with the owning scope.",
    },
    { selector: member("issecretvalue"), message: "Use isSecret, reveal or readableApi from @kumi/wow." },
    {
        selector:
            "CallExpression[callee.name=/^(rawField|setRawField)$/] > Literal[value=/^(InCombatLockdown|hooksecurefunc|issecretvalue)$/]",
        message: "Use the SDK wrapper for this function instead of a raw lookup.",
    },
];

const messages = {
    deep: "Import Kumi through its @kumi/* paths. Deep package imports skip the project's rules.",
    native: "Call WoW in the feature's api/ layer. Other layers use the api functions, services or hooks.",
    module: "Use another feature through its <feature>.module.ts file, its public API.",
    decorators: "Declare modules with @Module and services with @Injectable.",
    shared: "Shared code is reusable: it does not import app or feature code.",
    api: "api/ wraps WoW calls. It takes plain values and returns plain values; it does not import services, stores or UI.",
    services: "services/ hold logic. They use the feature's api/ and never stores or UI.",
    model: "Stores call services, never api/ directly, and do not import UI.",
    ui: "Components read stores and render. Call services and WoW through stores.",
};

const deepImports = { group: [sdkPackage + "/*", "**/node_modules/**"], message: messages.deep };
const nativeImport = { name: "@kumi/wow", importNames: NATIVE_NAMES, message: messages.native };
const generated = { name: "@kumi/wow-generated", message: messages.native };
const legacyModule = { name: "@kumi/core", importNames: ["defineModule"], message: messages.decorators };
const compilerImports = {
    name: "@kumi/core", importNames: ["jsxList", "jsxMap"],
    message: "Use a keyed JSX .map expression. The compiler supplies the list helpers.",
};
// `../other/model/x` from a module file or `../../other/ui/x` from a layer. `shared/` and the own layers stay allowed.
const otherFeatureDeep = {
    regex: "^(?:\\.\\./)+(?!shared/|app/)[^/.][^/]*/(?:api|services|model|ui|widgets)(?:/|$)",
    message: messages.module,
};

function restrict(patterns, native) {
    const paths = [legacyModule, compilerImports];
    if (!native) paths.push(nativeImport, generated);
    return ["error", { paths, patterns: [deepImports, ...patterns] }];
}

/** Flat ESLint config for a Kumi project. Pass the project's TypeScript ESLint parser and plugin. */
export function kumiRules({
    parser,
    plugin,
    files = ["src/**/*.{ts,tsx}"],
    projectRules,
    functionLimits,
    root = process.cwd(),
    formatting = true,
}) {
    const layer = (folder, patterns, native = false) => ({
        files: ["src/modules/*/" + folder + "/**/*.{ts,tsx}"],
        rules: { "no-restricted-imports": restrict(patterns, native) },
    });
    const base = {
        files,
        settings: { kumiRoot: root, kumiFunctionLimits: functionLimits },
        languageOptions: { parser },
        plugins: { "@typescript-eslint": plugin, "kumi-lua": luaRules },
        rules: {
            ...(formatting
                ? {
                      indent: ["error", 4, { SwitchCase: 1 }],
                      "brace-style": ["error", "1tbs"],
                      semi: ["error", "always"],
                      quotes: ["error", "double", { avoidEscape: true, allowTemplateLiterals: true }],
                      "object-curly-spacing": ["error", "always"],
                      "array-bracket-spacing": ["error", "never"],
                      "comma-spacing": "error",
                      "keyword-spacing": "error",
                      "space-before-blocks": "error",
                      "space-infix-ops": "error",
                      "no-trailing-spaces": "error",
                      "eol-last": "error",
                  }
                : {}),
            "no-debugger": "error",
            "kumi-lua/readonly-store": "error",
            "kumi-lua/hot": "warn",
            "kumi-lua/noalloc": "error",
            "kumi-lua/function-size": "error",
            "no-restricted-globals": ["error", ...GAME_GLOBALS.map((name) => ({ name, message: messages.native }))],
            "no-restricted-imports": restrict([otherFeatureDeep], false),
            "no-restricted-syntax": ["error", ...SDK_WRAPPED],
            "@typescript-eslint/consistent-type-imports": "error",
        },
    };
    if (projectRules !== undefined) {
        delete base.rules["no-restricted-syntax"];
        base.rules["no-restricted-imports"] = ["error", { paths: [legacyModule, compilerImports] }];
        return [
            base,
            cssLint,
            {
                files,
                settings: {
                    kumiRoot: root,
                    kumiScalarRecord: (checker, node) => scalarRecords(ts, checker, node.getSourceFile()).objects.has(node),
                },
                languageOptions: { parserOptions: { project: "./tsconfig.json", tsconfigRootDir: root } },
                plugins: { kumi: { rules: projectRules.rules } },
                rules: projectRules.recommended,
            },
            {
                files: ["config/eslint/**/*.ts"],
                languageOptions: { parser },
                plugins: { "@typescript-eslint": plugin },
                rules: { "@typescript-eslint/consistent-type-imports": "error", "no-debugger": "error" },
            },
        ];
    }
    return [
        base,
        cssLint,
        layer(
            "api",
            [{ regex: "^(?:\\.\\./)+(?:services|model|ui|widgets)(?:/|$)", message: messages.api }, otherFeatureDeep],
            true,
        ),
        layer("services", [
            { regex: "^(?:\\.\\./)+(?:model|ui|widgets)(?:/|$)", message: messages.services },
            otherFeatureDeep,
        ]),
        layer("model", [
            { regex: "^(?:\\.\\./)+(?:api|ui|widgets)(?:/|$)", message: messages.model },
            otherFeatureDeep,
        ]),
        layer("ui", [
            { regex: "^(?:\\.\\./)+(?:api|services|widgets)(?:/|$)", message: messages.ui },
            otherFeatureDeep,
        ]),
        layer("widgets", [{ regex: "^(?:\\.\\./)+(?:api|services)(?:/|$)", message: messages.ui }, otherFeatureDeep]),
        {
            files: ["src/shared/**/*.{ts,tsx}"],
            rules: {
                "no-restricted-imports": restrict(
                    [{ regex: "^(?:\\.\\./)+(?:app|modules)(?:/|$)", message: messages.shared }],
                    false,
                ),
            },
        },
        {
            files: ["src/shared/api/**/*.{ts,tsx}"],
            rules: {
                "no-restricted-imports": restrict(
                    [{ regex: "^(?:\\.\\./)+(?:app|modules)(?:/|$)", message: messages.shared }],
                    true,
                ),
            },
        },
    ];
}
