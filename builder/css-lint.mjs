import postcss from "postcss";
import { compileCssDeclarations, UnsupportedProperty } from "./css-v1.mjs";
import { readMotion, track } from "./css-motion.mjs";
import { decorationProperty } from "./style-modules.mjs";
import { mediaProperties, supportsStateProperty } from "./style-states.mjs";

// Ask the actual declaration dispatcher once per spelling in this file. Values can
// depend on sibling declarations, imported tokens and composes, so leave those to build.
function supported(prop, known) {
    if (known.has(prop)) return true;
    try {
        compileCssDeclarations([{ prop, value: "" }]);
    } catch (error) {
        if (error instanceof UnsupportedProperty) return false;
    }
    known.add(prop);
    return true;
}

export function cssDiagnostics(text) {
    const issues = [];
    const known = new Set(["transform", "animation", "transition", "composes"]);
    const root = postcss.parse(text);
    root.walkDecls(field => {
        const { prop, parent } = field;
        const at = parent.parent;
        function report(message) {
            const start = field.source.start.offset;
            issues.push({ start, end: start + prop.length, message });
        }
        if (parent.name === "font-face") {
            if (!["font-family", "src", "font-weight"].includes(prop)) report("Unsupported font descriptor " + prop);
            return;
        }
        if (at?.name === "keyframes") {
            try { track(field); }
            catch { report("Unsupported Kumi keyframe declaration " + prop); }
            return;
        }
        if (parent.type !== "rule") return;
        if (at?.name === "media" || at?.name === "container") {
            if (!mediaProperties.has(prop)) report("Unsupported query property " + prop);
            return;
        }
        for (const selector of parent.selectors) {
            if (/::(before|after)$/.test(selector)) {
                if (prop !== "content" && !decorationProperty.test(prop)) return report("Unsupported decoration property " + prop);
            } else if (selector.replace(/::part\([\w-]+\)/, "").includes(":")) {
                if (!supportsStateProperty(prop)) return report("Unsupported state property " + prop);
            } else if (!supported(prop, known)) return report("Unsupported Kumi property " + prop);
        }
        if (prop === "transition") {
            try { readMotion(new Map([[prop, field]]), new Map()); }
            catch { report("Unsupported Kumi transition " + field.value); }
        }
    });
    return issues;
}

// A CSS-only flat-config entry. ESLint owns source locations and editor diagnostics.
const parser = {
    meta: { name: "kumi-css" },
    parseForESLint(text) {
        let diagnostics;
        try { diagnostics = cssDiagnostics(text); }
        catch (error) {
            if (error.name !== "CssSyntaxError") throw error;
            throw Object.assign(new SyntaxError(error.reason), { lineNumber: error.line, column: error.column });
        }
        const lines = text.split(/\r\n?|\n/);
        const loc = { start: { line: 1, column: 0 }, end: { line: lines.length, column: lines.at(-1).length } };
        return {
            ast: { type: "Program", sourceType: "module", body: [], tokens: [], comments: [], range: [0, text.length], loc },
            services: { diagnostics },
        };
    },
};

const supportedProperty = {
    meta: { type: "problem", schema: [] },
    create(context) {
        const source = context.sourceCode;
        return { Program() {
            for (const { start, end, message } of source.parserServices.diagnostics) {
                context.report({ message, loc: { start: source.getLocFromIndex(start), end: source.getLocFromIndex(end) } });
            }
        } };
    },
};

export const cssLint = {
    files: ["src/**/*.module.css"],
    languageOptions: { parser },
    plugins: { "kumi-css": { rules: { "supported-property": supportedProperty } } },
    rules: { "kumi-css/supported-property": "error" },
};
