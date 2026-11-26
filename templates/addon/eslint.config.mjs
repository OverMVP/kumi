import ts from "@typescript-eslint/eslint-plugin";
import parser from "@typescript-eslint/parser";

const decorators = "Declare modules with @Module and services with @Injectable.";
const moduleApi = [{ name: "@kumi/core", importNames: ["defineModule"], message: decorators }];
const secretGuards = { name: "@kumi/wow",
    importNames: ["reveal", "isSecret"],
    message: "Use a readable SDK operation. Secret-value checks belong in the SDK." };
const nativeApi = { name: "@kumi/wow",
    importNames: ["api", "readableApi", "createFrame", "rawField", "setRawField"],
    message: "Keep WoW host access in an api/ adapter." };
const gameGlobals = ["_G", "CreateFrame", "UIParent", "GameTooltip", "InCombatLockdown", "GetPhysicalScreenSize",
    "GetCursorInfo", "GetCursorPosition", "ClearCursor", "C_Container", "C_Item", "C_Spell", "C_SpellBook", "C_ToyBox",
    "geterrorhandler"].map(name => ({ name, message: "Access native WoW through @kumi/wow in an api/ adapter." }));
const appOrModule = "^(?:@/|(?:\\.\\./)+)(?:app|modules)(?:/|$)";
const higherLayers = "^(?:\\.\\./)+(?:api|services|ui)(?:/|$)";
const modelDependencies = "^(?:@kumi/wow(?:-generated)?(?:/|$)|@/modules/[^/]+/(?:api|services|ui)(?:/|$))";
const implementationLayers = "^(?:(?:\\.\\./)+(?:services|ui)(?:/|$)|@/modules/[^/]+/(?:services|ui)(?:/|$))";

function restrict(patterns = [], native = false) {
    const paths = [...moduleApi, secretGuards];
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
        }],
        "@typescript-eslint/consistent-type-imports": "error",
    },
}, {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: appOrModule, message: "Shared code is reusable across modules." }]) },
}, {
    files: ["src/modules/*/model/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: higherLayers + "|" + modelDependencies,
        message: "Keep domain models independent of native APIs, UI and services." }]) },
}, {
    files: ["src/modules/*/api/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: implementationLayers,
        message: "Native adapters accept data and callbacks at their boundary." }], true) },
}, {
    files: ["src/shared/api/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": restrict([{ regex: appOrModule, message: "Shared code is reusable across modules." }], true) },
}];
