import ts from "@typescript-eslint/eslint-plugin";
import parser from "@typescript-eslint/parser";

const decorators = "Declare modules with @Module and services with @Injectable.";
const moduleApi = [{ name: "@kumi/core", importNames: ["defineModule"], message: decorators }];
const secretGuards = { name: "@kumi/wow",
    importNames: ["reveal", "isSecret"],
    message: "Use a readable SDK operation. Secret-value checks belong in the SDK." };
const viewFactory = { name: "@kumi/wow",
    importNames: ["createFrame"], message: "Create feature widgets with JSX primitives." };
const nativeApi = { name: "@kumi/wow",
    importNames: ["api", "readableApi", "rawField", "setRawField"],
    message: "Keep WoW host access in an api/ adapter." };
const gameGlobals = ["_G", "CreateFrame", "UIParent", "GameTooltip", "InCombatLockdown", "GetPhysicalScreenSize",
    "GetCursorInfo", "GetCursorPosition", "ClearCursor", "C_Container", "C_Item", "C_Spell", "C_SpellBook", "C_ToyBox",
    "geterrorhandler"].map(name => ({ name, message: "Access native WoW through @kumi/wow in an api/ adapter." }));
const appOrModule = "^(?:@/|(?:\\.\\./)+)(?:app|modules)(?:/|$)";
const higherLayers = "^(?:\\.\\./)+(?:services|ui|widgets)(?:/|$)";
const modelDependencies = "^(?:@kumi/wow(?:-generated)?(?:/|$)|@/modules/[^/]+/(?:services|ui|widgets)(?:/|$))";
const implementationLayers = "^(?:(?:\\.\\./)+(?:domain|model|services|ui|widgets)(?:/|$)|@/modules/[^/]+/(?:domain|model|services|ui|widgets)(?:/|$))";

const domainDependencies = "^(?:@kumi(?:/|$)|@/|(?:\\.\\./)+(?:api|app|model|modules|services|shared|ui|widgets)(?:/|$))";

function restrict(patterns = [], native = false) {
    const paths = [...moduleApi, secretGuards, viewFactory];
    if (!native) paths.push(nativeApi);
    return ["error", { paths, patterns }];
}

export default [{
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parser },
    plugins: { "@typescript-eslint": ts },
    rules: {
        "no-debugger": "error",
        "no-restricted-globals": ["error", ...gameGlobals],
        "no-restricted-imports": restrict(),
        "no-restricted-syntax": ["error", {
            selector: "MemberExpression[property.name='defineModule'], MemberExpression[computed=true][property.value='defineModule']",
            message: decorators,
        }, {
            selector: "CallExpression[callee.type='MemberExpression'][callee.property.name=/^(CreateFrame|CreateTexture|SetTexture|SetAttribute|SetVertexColor|SetPoint|SetScript)$/]",
            message: "Use a JSX primitive or typed SDK helper for native widget work.",
        }],
        "@typescript-eslint/consistent-type-imports": "error",
    },
}, {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: appOrModule, message: "Shared code is reusable across modules." }]) },
}, {
    files: ["src/modules/*/domain/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: domainDependencies,
        message: "Domain rules use plain data and stay independent of framework and application layers." }]) },
}, {
    files: ["src/modules/*/model/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: higherLayers + "|" + modelDependencies,
        message: "Use feature api/ adapters from models. Keep direct WoW APIs, UI and services out of model/." }]) },
}, {
    files: ["src/modules/*/api/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: implementationLayers,
        message: "Native adapters wrap SDK APIs and accept data or callbacks without importing feature implementation." }], true) },
}, {
    files: ["src/shared/api/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: appOrModule, message: "Shared code is reusable across modules." }], true) },
}];
