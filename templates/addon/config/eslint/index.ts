import type { TSESLint } from "@typescript-eslint/utils";
import moduleBoundaries from "./architecture/module-boundaries.rule.ts";
import moduleDeclaration from "./architecture/module-declaration.rule.ts";
import nativeApi from "./architecture/native-api.rule.ts";
import cssLayout from "./ui/css-layout.rule.ts";
import refShapeTest from "./reactivity/ref-shape-test.rule.ts";
import retainedJobKey from "./performance/retained-job-key.rule.ts";
import unusedSource from "./performance/unused-source.rule.ts";
import truthiness from "./lua/truthiness.rule.ts";
import booleanConversion from "./lua/boolean-conversion.rule.ts";
import reactiveJsx from "./reactivity/reactive-jsx.rule.ts";
import nativeButtonView from "./ui/native-button-view.rule.ts";
import stableList from "./performance/stable-list.rule.ts";
import hotPathWork from "./performance/hot-path-work.rule.ts";
import releaseDevtools from "./architecture/release-devtools.rule.ts";

export const rules = {
    "module-boundaries": moduleBoundaries,
    "module-declaration": moduleDeclaration,
    "native-api": nativeApi,
    "css-layout": cssLayout,
    "ref-shape-test": refShapeTest,
    "retained-job-key": retainedJobKey,
    "unused-source": unusedSource,
    "truthiness": truthiness,
    "boolean-conversion": booleanConversion,
    "reactive-jsx": reactiveJsx,
    "native-button-view": nativeButtonView,
    "stable-list": stableList,
    "hot-path-work": hotPathWork,
    "release-devtools": releaseDevtools,
} satisfies NonNullable<TSESLint.FlatConfig.Plugin["rules"]>;

export const recommended = {
    "kumi/module-boundaries": "error",
    "kumi/module-declaration": "error",
    "kumi/native-api": "error",
    "kumi/css-layout": "error",
    "kumi/ref-shape-test": "error",
    "kumi/retained-job-key": "error",
    "kumi/unused-source": "error",
    "kumi/truthiness": "error",
    "kumi/boolean-conversion": "error",
    "kumi/reactive-jsx": "error",
    "kumi/native-button-view": "error",
    "kumi/stable-list": "warn",
    "kumi/hot-path-work": "warn",
    "kumi/release-devtools": "error",
} as const;
