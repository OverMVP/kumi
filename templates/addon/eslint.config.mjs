import ts from "@typescript-eslint/eslint-plugin";
import parser from "@typescript-eslint/parser";

const decorators = "Declare modules with @Module and services with @Injectable.";
const moduleApi = [{ name: "@kumi/core", importNames: ["defineModule"], message: decorators }];
const appOrModule = "^(?:@/|(?:\\.\\./)+)(?:app|modules)(?:/|$)";
const higherLayers = "^(?:\\.\\./)+(?:api|services|ui)(?:/|$)";
const modelDependencies = "^(?:@kumi/wow(?:-generated)?(?:/|$)|@/modules/[^/]+/(?:api|services|ui)(?:/|$))";
const implementationLayers = "^(?:(?:\\.\\./)+(?:services|ui)(?:/|$)|@/modules/[^/]+/(?:services|ui)(?:/|$))";

function restrict(patterns = []) {
    return ["error", { paths: moduleApi, patterns }];
}

export default [{
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { parser },
    plugins: { "@typescript-eslint": ts },
    rules: {
        "no-debugger": "error",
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
        message: "Native adapters accept data and callbacks at their boundary." }]) },
}];
