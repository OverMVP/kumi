import { realpathSync } from "node:fs";
import { relative } from "node:path";

const moduleMarkers = new Set(["Module", "ModuleType", "Injectable", "Inject"]);

// Each Program owns its cache. Never retain declarations across rewritten source trees.
export function sdkIdentity(ts, sdkRoot) {
    const paths = new WeakMap();
    function sourcePath(node) {
        const file = node.getSourceFile();
        let path = paths.get(file);
        if (path === undefined) {
            const absolute = realpathSync(file.fileName);
            path = { absolute, sdk: relative(sdkRoot, absolute).replaceAll("\\", "/") };
            paths.set(file, path);
        }
        return path;
    }
    const sdkPath = node => sourcePath(node).sdk;
    const absolutePath = node => sourcePath(node).absolute;

    function moduleMarker(symbol, name = symbol?.name) {
        const declaration = symbol?.valueDeclaration;
        const expected = moduleMarkers.has(name) ? "src/module.ts" : name === "OnEvent" ? "wow/module-events.ts" : undefined;
        return expected !== undefined && symbol?.name === name && declaration
            && sdkPath(declaration) === expected;
    }

    function computedMarker(symbol) {
        const declaration = symbol?.valueDeclaration;
        return symbol?.name === "computed" && declaration && ts.isFunctionDeclaration(declaration)
            && sdkPath(declaration) === "src/reactive-scope.ts";
    }

    function secureSnippetMarker(symbol) {
        const declaration = symbol?.valueDeclaration;
        return symbol?.name === "secureSnippet" && declaration && ts.isFunctionDeclaration(declaration)
            && sdkPath(declaration) === "wow/secure-snippet.ts";
    }

    return { sdkPath, absolutePath, moduleMarker, computedMarker, secureSnippetMarker };
}
