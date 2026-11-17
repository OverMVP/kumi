const localClass = /^\.([a-z][a-zA-Z0-9]*)$/;
const styleStates = new Set(["hover", "active", "focus", "disabled", "checked"]);
const hexColor = /^#[0-9a-f]{6}$/i;
const opacity = /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/;
const tokenReference = /^var\((--[a-z][\w-]*)\)$/;
const textureUrl = /^url\(\s*(["'])([^"']+)\1\s*\)$/;
const textureAtlas = /^atlas\(\s*(?:([\w-]+)|(["'])([\w-]+)\2)\s*\)$/;
const pathSegment = /^[\w-](?:[\w. -]*[\w-])?$/;

export function parseLocalStyleSelector(selector) {
    const [base, ...when] = selector.split(":");
    const match = localClass.exec(base);
    if (!match) throw new Error("Expected a single local class in camelCase");

    const seen = new Set();
    for (const state of when) {
        if (!styleStates.has(state)) throw new Error(`Unsupported style state :${state}`);
        if (seen.has(state)) throw new Error(`Duplicate style state :${state}`);
        seen.add(state);
    }
    return { name: match[1], when };
}

function parseBackgroundImage(value) {
    const atlas = textureAtlas.exec(value);
    if (atlas) return { atlas: atlas[1] ?? atlas[3] };

    const path = textureUrl.exec(value)?.[2];
    if (path === undefined) return;
    const relative = path.startsWith("./") ? path.slice(2) : path;
    if (relative.split("/").every(segment => pathSegment.test(segment))) return { path };
}

function stateColor(value) {
    if (hexColor.test(value)) return value;
}

function stateOpacity(value) {
    if (opacity.test(value)) return Number(value);
}

const stateProperties = {
    color: ["color", stateColor],
    "background-color": ["backgroundColor", stateColor],
    "border-color": ["borderColor", stateColor],
    opacity: ["opacity", stateOpacity],
    "background-image": ["backgroundImage", parseBackgroundImage],
};

export function parseStateDeclaration(property, input, tokens) {
    if (!Object.hasOwn(stateProperties, property)) {
        throw new Error(`Unsupported property ${property} in a style state`);
    }
    const [key, parse] = stateProperties[property];
    const token = tokenReference.exec(input)?.[1];
    if (token && !tokens?.has(token)) throw new Error(`Unknown token ${token}`);

    const value = parse(token ? tokens.get(token) : input);
    if (value === undefined) throw new Error(`Invalid value for ${property}: ${input}`);
    return [key, token && parse === stateColor ? `var(${token}, ${value})` : value];
}

// A stable sort preserves declaration order when specificity and disabled match.
export function compareStyleStates(left, right) {
    return left.when.length - right.when.length
        || Number(left.when.includes("disabled")) - Number(right.when.includes("disabled"));
}
