import ts from "@typescript-eslint/eslint-plugin";
import parser from "@typescript-eslint/parser";
import { kumiRules } from "__KUMI_PACKAGE__/eslint.mjs";
import { rules, recommended } from "./config/eslint/index.ts";

// Kumi's rules: feature layers (api → services → model → ui → widgets), module public APIs and the WoW boundary.
export default kumiRules({
    formatting: false,
    parser,
    plugin: ts,
    projectRules: { rules, recommended },
    root: import.meta.dirname,
});
