/** Expressions emitted by the CSS compiler. Operands are numeric after token resolution. */
interface Expression {
    readonly math: "%" | "+" | "-" | "*" | "/" | "min" | "max";
    readonly a: number | Expression;
    readonly b?: number | Expression;
}

export type LayoutLength = number | `${number}%` | Expression;
export type RelativeLength = number | Expression;

function expression(value: unknown): value is Expression {
    return typeof value === "object" && value !== null && "math" in value;
}

export function layoutPercent(this: void, size: unknown, signed = false): number | undefined {
    if (typeof size !== "string" || size.length <= 1 || !size.endsWith("%")) return;
    const value = Number(size.slice(0, size.length - 1));
    return Number.isFinite(value) && (signed || value >= 0) ? value : undefined;
}

export function relativeLength(this: void, value: unknown, signed = false): RelativeLength | undefined {
    return expression(value) ? value : layoutPercent(value, signed);
}

function evaluate(node: Expression, basis?: number): number | undefined {
    const a = typeof node.a === "number" ? node.a : evaluate(node.a, basis);
    if (a === undefined) return;
    if (node.math === "%") return basis === undefined ? undefined : basis * (a / 100);
    if (node.b === undefined) return;
    const b = typeof node.b === "number" ? node.b : evaluate(node.b, basis);
    if (b === undefined) return;
    if (node.math === "min") return Math.min(a, b);
    if (node.math === "max") return Math.max(a, b);
    if (node.math === "+") return a + b;
    if (node.math === "-") return a - b;
    if (node.math === "*") return a * b;
    if (node.math === "/" && b !== 0) return a / b;
}

/** Plain percentages keep the single multiply path. */
export function resolveRelative(this: void, length: RelativeLength, basis: number): number {
    if (typeof length === "number") return basis * (length / 100);
    return Math.max(0, evaluate(length, basis) ?? 0);
}

export function resolveLayoutLength(this: void, value: unknown, basis?: number, signed = false): number | undefined {
    if (typeof value === "number") return value;
    const relative = relativeLength(value, signed);
    if (relative === undefined) return;
    const length = typeof relative === "number" ? basis === undefined ? undefined : basis * (relative / 100)
        : evaluate(relative, basis);
    if (length !== undefined && Number.isFinite(length)) return signed ? length : Math.max(0, length);
}
