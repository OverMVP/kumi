import type { Binding } from "./elements";
import { ownedSet, type OwnedSet } from "./owned-collections";
import { ok, type Result } from "./result";

export type StyleVariable = `--${string}`;
export type StyleVariables = Readonly<Partial<Record<StyleVariable, Binding<string>>>>;
export type StyleEnvironment = (this: void, name: StyleVariable) => Result<string | undefined>;

type RestrictedValue = (this: void, value: unknown) => boolean;

export function styleValue(value: Binding<string>, restricted: RestrictedValue): Result<string | undefined> {
    if (restricted(value)) return ok(undefined);
    if (typeof value === "string") return ok(value);
    const next = value.value;
    if (restricted(next)) return ok(undefined);
    if (typeof next === "string") return ok(next);
    return next.ok && restricted(next.value) ? ok(undefined) : next;
}

/** Resolve a color literal or a CSS variable with an optional fallback. */
export function resolveStyleValue(value: string, lookup?: StyleEnvironment): Result<string | undefined> {
    if (!value.startsWith("var(") || !value.endsWith(")")) return ok(value);
    const argument = value.slice(4, -1);
    const comma = argument.indexOf(",");
    const name = (comma < 0 ? argument : argument.slice(0, comma)).trim();
    if (!name.startsWith("--")) return ok(undefined);
    const resolved = lookup?.(name as StyleVariable);
    if (resolved && (!resolved.ok || resolved.value !== undefined)) return resolved;
    return comma < 0 ? ok(undefined) : resolveStyleValue(argument.slice(comma + 1).trim(), lookup);
}

function readStyleVariable(parent: StyleEnvironment | undefined, variables: StyleVariables, restricted: RestrictedValue,
    name: StyleVariable, resolving?: OwnedSet<StyleVariable>): Result<string | undefined> {
    const binding = variables[name];
    if (restricted(binding)) return ok(undefined);
    if (binding === undefined) return parent?.(name) ?? ok(undefined);
    if (resolving !== undefined && resolving.has(name)) return ok(undefined);
    const value = styleValue(binding, restricted);
    if (!value.ok || value.value === undefined) return value;
    if (!value.value.startsWith("var(") || !value.value.endsWith(")")) return value;
    const chain = resolving ?? ownedSet<StyleVariable>();
    chain.add(name);
    const result = resolveStyleValue(value.value, next => readStyleVariable(parent, variables, restricted, next, chain));
    chain.delete(name);
    return result;
}

/** Extend the inherited variable lookup for a single element and its descendants. */
export function extendStyleEnvironment(parent: StyleEnvironment | undefined, variables: StyleVariables | undefined,
    restricted: RestrictedValue): StyleEnvironment | undefined {
    if (variables === undefined) return parent;
    return name => readStyleVariable(parent, variables, restricted, name);
}
