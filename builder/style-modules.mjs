import { compileCssDeclarations } from "./css-v1.mjs";
import { readFrames, readMotion } from "./css-motion.mjs";
import { composeClasses } from "./css-compose.mjs";
import { assertMediaProperties, compareStyleStates, parseLocalStyleSelector, parseMediaQuery, parseStyleColor, parseTexturePath } from "./style-states.mjs";

export const decorationProperty = /^(position|inset|left|right|top|bottom|width|height|opacity|background-color|background-image)$/;

function declarations(rule) {
    return rule.nodes.filter(node => {
        if (node.type === "decl") return true;
        if (node.type === "comment") return false;
        throw node.error("Expected a style declaration");
    });
}

export function readStyleBreakpoints(root) {
    const rules = root.nodes.filter(node => node.type !== "comment");
    if (rules.length !== 1 || rules[0].type !== "rule" || rules[0].selector !== ":export") {
        throw root.error("Expected one :export rule for style breakpoints");
    }
    const names = new Set();
    const widths = new Map();
    for (const { prop, value } of declarations(rules[0])) {
        const width = Number(value);
        if (!/^[a-z][a-zA-Z0-9]*$/u.test(prop) || !/^\d+$/u.test(value) || !Number.isSafeInteger(width)) {
            throw rules[0].error("Expected a named breakpoint with a nonnegative integer width", { word: prop });
        }
        if (widths.has(width) || names.has(prop)) throw rules[0].error(`Duplicate breakpoint ${prop}`, { word: prop });
        names.add(prop);
        widths.set(width, prop);
    }
    if (widths.get(0) !== "base") throw rules[0].error("The base breakpoint must be 0");
    return widths;
}

export function readStyleTokens(root) {
    const tokens = new Map();
    for (const rule of root.nodes) {
        if (rule.type === "comment") continue;
        if (rule.type !== "rule" || rule.selector !== ":root") {
            throw rule.error("Expected a :root rule for CSS tokens");
        }
        for (const declaration of declarations(rule)) {
            const { prop, value, important } = declaration;
            if (!/^--[\w-]+$/u.test(prop) || !value.trim() || important) {
                throw declaration.error("Expected a CSS custom property with a value");
            }
            const text = value.trim();
            tokens.set(prop, /^(hsla?|oklch)\(/i.test(text) ? parseStyleColor(text) ?? text : text);
        }
    }
    return tokens;
}

export function compileLocalStyleModule(root, breakpoints, tokens, load) {
    root = composeClasses(root, load);
    const classes = Object.create(null);
    const rules = new Map();
    const states = new Map();
    const media = new Map();
    const families = new Map();
    const keyframes = new Map();

    function classFor(name) {
        return classes[name] ??= { className: name };
    }

    function targetFor(name, part) {
        const owner = classFor(name);
        if (!part) return owner;
        const parts = owner.parts ??= Object.create(null);
        return parts[part] ??= { className: name + "::part(" + part + ")" };
    }

    function compileRule(node, query) {
        if (node.type === "comment") return;
        if (node.type !== "rule") throw node.error("Expected a local style rule");
        const contents = declarations(node);
        for (const selector of node.selectors) {
            let selected;
            const suffix = /::(before|after|part\(([a-z][\w-]*)\))((?::[^:]+)*)$/.exec(selector);
            const part = suffix?.[2];
            const decoration = part ? undefined : suffix?.[1];
            try { selected = parseLocalStyleSelector(suffix ? selector.slice(0, suffix.index) + suffix[3] : selector); }
            catch (error) { throw node.error(error.message, { word: selector }); }
            const { name, when } = selected;
            if (suffix && (query || selector.slice(0, suffix.index).includes(":") || (decoration && when.length))) {
                throw node.error("Use a plain owner and put states on the part");
            }
            if (query !== undefined) {
                if (when.length !== 0) throw node.error("Media queries require a plain local class");
                assertMediaProperties(contents);
                if (!media.has(name)) media.set(name, []);
                media.get(name).push({ when: query, style: compileCssDeclarations(contents, { tokens }) });
                continue;
            }

            const key = [name, part, decoration, ...when].join(":");
            if (!rules.has(key)) rules.set(key, { name, part, decoration, when, contents: new Map() });
            const merged = rules.get(key).contents;
            for (const declaration of contents) {
                // Preserve the last declaration's position relative to shorthands.
                merged.delete(declaration.prop);
                merged.set(declaration.prop, declaration);
            }
        }
    }

    for (const node of root.nodes) {
        if (node.type === "atrule" && node.name === "keyframes") {
            if (keyframes.has(node.params)) throw node.error("Duplicate local animation");
            keyframes.set(node.params, readFrames(node));
            continue;
        }
        if (node.type === "atrule" && node.name === "font-face") {
            const fields = Object.fromEntries(declarations(node).map(d => [d.prop, d.value]));
            const family = fields["font-family"]?.replace(/^["']|["']$/g, "");
            const file = parseTexturePath(fields.src ?? "")?.path.replace(/^\.\//, "");
            const weight = fields["font-weight"] ?? "400";
            if (!family || !file?.match(/^Assets\/.+\.(ttf|otf)$/i) || !["400", "600", "700"].includes(weight)) {
                throw node.error("Expected a font family, local TTF or OTF under Assets and weight 400, 600 or 700");
            }
            if (!families.has(family)) families.set(family, {});
            const faces = families.get(family);
            if (faces[weight]) throw node.error("Duplicate font face for " + family + " " + weight);
            faces[weight] = file;
            continue;
        }
        if (node.type !== "atrule") {
            compileRule(node);
            continue;
        }
        if ((node.name !== "media" && node.name !== "container") || node.nodes === undefined) {
            throw node.error("Expected a local style rule, media or container block");
        }
        let query;
        if (node.name === "container") {
            const match = /^(?:([a-zA-Z_][\w-]*)\s+)?\(\s*(min|max)-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)$/.exec(node.params.trim());
            if (!match) throw node.error("Expected @container [name] (min-width or max-width in px)");
            query = { container: match[1] ?? "", [match[2] + "Pixels"]: Number(match[3]) };
        } else {
            try { query = parseMediaQuery(node.params, breakpoints); }
            catch (error) { throw node.error(error.message); }
        }
        for (const child of node.nodes) compileRule(child, query);
    }

    for (const { name, part, decoration, when, contents } of rules.values()) {
        const target = targetFor(name, part);
        if (decoration) {
            const content = contents.get("content");
            if (content && !["''", '""'].includes(content.value)) throw content.error("Decorations have no text");
            contents.delete("content");
            for (const field of contents.values()) {
                if (!decorationProperty.test(field.prop)
                    || (field.prop === "position" && field.value !== "absolute")) throw field.error("Unsupported decoration property");
            }
        }
        const motion = when.length === 0 ? readMotion(contents, keyframes) : undefined;
        const style = Object.assign(compileCssDeclarations([...contents.values()], { tokens, state: when.length !== 0 }), motion);
        if (decoration) {
            if (style.backgroundLayers || (style.backgroundColor === undefined) === (style.backgroundImage === undefined)) {
                throw root.error("Use one background color or image per decoration");
            }
            target[decoration] = { ...style, position: "absolute" };
            continue;
        }
        if (style.fontFamily !== undefined) {
            const faces = families.get(style.fontFamily);
            if (!faces) throw root.error("No local @font-face for " + style.fontFamily);
            style.fontFamily = { ...faces };
        }
        if (when.length === 0) Object.assign(target, style);
        else {
            if (!states.has(target)) states.set(target, []);
            states.get(target).push({ when, paint: style });
        }
    }
    for (const [target, variants] of states) target.stateStyles = variants.sort(compareStyleStates);
    for (const [name, variants] of media) classFor(name).mediaStyles = variants;
    return classes;
}
