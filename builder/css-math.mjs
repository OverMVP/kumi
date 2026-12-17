// Typed arithmetic for dimensions. Fold constants and keep only numeric operations,
// percentage leaves and typed token paths for bindings that can change after build.
const scalar = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(px|%)?/;
const opValue = {
    "+": (a, b) => a + b,
    "-": (a, b) => a - b,
    "*": (a, b) => a * b,
    "/": (a, b) => a / b,
    min: Math.min,
    max: Math.max,
};

function literal(raw, variable) {
    const m = scalar.exec(raw);
    if (!m || m[0] !== raw) throw new Error("Expected a numeric CSS operand");
    const unit = m[1];
    const value = Number.parseFloat(raw);
    if (!Number.isFinite(value)) throw new Error("Nonfinite CSS operand");
    const leaf = variable ? { ...variable, kind: unit === "px" ? "signedLength" : unit === "%" ? "mathPercent" : "mathNumber" } : undefined;
    return { unit: unit ? "length" : "scalar", value: unit === "%" ? { math: "%", a: value } : value, leaf };
}

function binary(op, l, r) {
    if (op === "*" ? l.unit === "length" && r.unit === "length"
        : op === "/" ? r.unit !== "scalar" || r.value === 0 || r.leaf
        : l.unit !== r.unit) throw new Error("Incompatible units or invalid divisor in CSS math");
    const unit = op === "*" && r.unit === "length" ? "length" : l.unit;
    if (typeof l.value === "number" && typeof r.value === "number" && !l.leaf && !r.leaf) {
        const value = opValue[op](l.value, r.value);
        if (!Number.isFinite(value)) throw new Error("Nonfinite CSS math result");
        return { unit, value };
    }
    return { unit, value: { math: op, a: l.value, b: r.value }, l, r };
}

function collect(node, path, recipes) {
    if (node.leaf) {
        const pct = node.leaf.kind === "mathPercent";
        recipes.push({ ...node.leaf, path: pct ? [...path, "a"] : path, fallback: pct ? node.value.a : node.value });
    }
    if (node.l) collect(node.l, [...path, "a"], recipes);
    if (node.r) collect(node.r, [...path, "b"], recipes);
}

export function lengthMath(input, readVariable) {
    let at = 0;
    function space() { while (/\s/.test(input[at] ?? "")) at++; }
    function take(c) {
        if (input[at] !== c) return false;
        at++;
        return true;
    }
    function term() {
        space();
        const raw = input.slice(at);
        const number = scalar.exec(raw);
        if (number) {
            at += number[0].length;
            return literal(number[0]);
        }
        const variable = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^()]+))?\)/.exec(raw);
        if (variable) {
            at += variable[0].length;
            const token = variable[1], fallbackExpression = variable[2]?.trim();
            const source = readVariable(token, fallbackExpression);
            if (source === undefined) throw new Error("Unknown token " + token);
            return literal(source, { token, source, ...(fallbackExpression ? { fallbackExpression } : {}) });
        }
        const fn = /^(calc|min|max|clamp)?\(/.exec(raw);
        if (!fn) throw new Error("Expected a length or CSS math function");
        at += fn[0].length;
        const args = [expression()];
        while (take(",")) args.push(expression());
        if (!take(")")) throw new Error("Expected closing parenthesis");
        if (fn[1] === "min" || fn[1] === "max") return args.reduce((l, r) => binary(fn[1], l, r));
        if (fn[1] === "clamp" && args.length === 3) return binary("max", args[0], binary("min", args[1], args[2]));
        if (fn[1] === "clamp" || args.length !== 1) throw new Error("Invalid CSS math argument count");
        return args[0];
    }
    function product() {
        let left = term();
        space();
        while (input[at] === "*" || input[at] === "/") {
            left = binary(input[at++], left, term());
            space();
        }
        return left;
    }
    function expression() {
        let left = product();
        while (input[at] === "+" || input[at] === "-") {
            if (!/\s/.test(input[at - 1]) || !/\s/.test(input[at + 1])) throw new Error("Separate + and - with spaces");
            left = binary(input[at++], left, product());
        }
        return left;
    }
    const root = term();
    if (root.unit !== "length" || at !== input.length) return;
    const operands = [];
    collect(root, [], operands);
    return { value: root.value, operands };
}
