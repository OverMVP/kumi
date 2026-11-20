export interface SelectorError {
    readonly kind: "invalid-selector";
    readonly position: number;
    readonly message: string;
}

export type NodeQuery<Value> =
    | { readonly ok: true; readonly value: Value }
    | { readonly ok: false; readonly reason: SelectorError };

export interface SelectorNode {
    readonly kind?: string;
    readonly id?: string;
    readonly part?: string;
    readonly className?: string;
    readonly data?: Readonly<Record<string, string>>;
    readonly parent?: SelectorNode;
}

type Matcher = (this: void, node: SelectorNode) => boolean;

function isSpace(code: number): boolean {
    return code === 32 || (code >= 9 && code <= 13);
}

function isName(code: number): boolean {
    return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
        || code === 45 || code === 95 || code >= 128;
}

function hasClass(text: string | undefined, name: string): boolean {
    if (text === undefined) return false;
    let search = 0;
    while (search < text.length) {
        const found = text.indexOf(name, search);
        if (found < 0) return false;
        const end = found + name.length;
        if ((found === 0 || isSpace(text.charCodeAt(found - 1))) && (end === text.length || isSpace(text.charCodeAt(end)))) return true;
        search = found + 1;
    }
    return false;
}

export function compileNodeSelector(this: void, selector: string): NodeQuery<Matcher> {
    let position = 0;

    function invalid(message: string, at = position): NodeQuery<never> {
        return { ok: false, reason: { kind: "invalid-selector", position: at, message } };
    }

    function skipSpace() {
        while (position < selector.length && isSpace(selector.charCodeAt(position))) position++;
    }

    function name() {
        const start = position;
        while (position < selector.length && isName(selector.charCodeAt(position))) position++;
        return position === start ? undefined : selector.slice(start, position);
    }

    function attribute(): NodeQuery<Matcher> {
        const start = ++position;
        const attribute = name();
        if (attribute === undefined) return invalid("Expected a selector attribute");
        if (attribute !== "part" && !attribute.startsWith("data-")) return invalid("Expected part or a data attribute", start);
        if (attribute === "data-") return invalid("Expected a data attribute name");
        if (selector.charAt(position) !== "=") return invalid("Expected '=' after the attribute name");
        position++;
        const value = name();
        if (value === undefined) return invalid("Expected an unquoted attribute value");
        if (selector.charAt(position) !== "]") return invalid("Expected ']' after the attribute value");
        position++;
        if (attribute === "part") return { ok: true, value: node => node.part === value };
        const key = attribute.slice(5);
        return { ok: true, value: node => node.data?.[key] === value };
    }

    function term(): NodeQuery<Matcher> {
        const prefix = selector.charAt(position);
        if (prefix === "[") return attribute();
        if (prefix === "#" || prefix === ".") position++;
        const value = name();
        if (value === undefined) return invalid("Expected a selector name");
        if (prefix === "#") return { ok: true, value: node => node.id === value };
        if (prefix === ".") return { ok: true, value: node => hasClass(node.className, value) };
        return { ok: true, value: node => node.kind === value };
    }

    skipSpace();
    const first = term();
    if (!first.ok || position === selector.length) return first;

    if (!isSpace(selector.charCodeAt(position))) return invalid("Expected whitespace between selector terms");
    skipSpace();
    if (position === selector.length) return first;

    const second = term();
    if (!second.ok) return second;
    skipSpace();
    if (position !== selector.length) return invalid("Expected the end of the selector after its second term");

    const ancestor = first.value;
    const child = second.value;
    return {
        ok: true,
        value: node => {
            if (!child(node)) return false;
            for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
                if (ancestor(parent)) return true;
            }
            return false;
        },
    };
}
