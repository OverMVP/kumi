import type { TSESLint } from "@typescript-eslint/utils";
import ts from "typescript";
// The SDK ships this analyzer as runnable JavaScript. The rule's source and severity stay local.
// @ts-expect-error The package's existing ESLint entry is JavaScript.
import { reactiveJsxRule } from "__KUMI_PACKAGE__/eslint.mjs";

export default reactiveJsxRule(ts) as TSESLint.RuleModule<"reactive", []>;
