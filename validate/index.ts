export interface ValidationIssue {
    readonly path: readonly PropertyKey[];
    readonly message: string;
}

export type ValidationResult<Value> =
    | { readonly success: true; readonly data: Value }
    | { readonly success: false; readonly error: { readonly issues: readonly ValidationIssue[] } };

type Path = readonly PropertyKey[];
type Read<Value> = (this: void, input: unknown, path: Path, issues: ValidationIssue[]) => Value | undefined;
type Check<Value> = (this: void, value: Value) => boolean;

export class Schema<Value> {
    constructor(readonly read: Read<Value>) {}

    safeParse(input: unknown): ValidationResult<Value> {
        const issues: ValidationIssue[] = [];
        const data = this.read(input, [], issues);
        if (issues.length > 0) return { success: false, error: { issues } };
        return { success: true, data: data as Value };
    }

    refine(check: Check<Value>, message: string): Schema<Value> {
        const read = this.read;
        return new Schema((input, path, issues) => {
            const before = issues.length;
            const value = read(input, path, issues);
            if (issues.length === before && !check(value as Value)) issues.push({ path, message });
            return value;
        });
    }
}

export type Infer<Input> = Input extends Schema<infer Value> ? Value : never;

function readType<Value>(guard: (this: void, input: unknown) => input is Value, message: string): Read<Value> {
    return (input, path, issues) => {
        if (guard(input)) return input;
        issues.push({ path, message });
    };
}

// Kumi byte strings use UTF-8. JavaScript strings use UTF-16.
const utf8 = "Я".charCodeAt(0) === 208;
function hasCharacters(value: string, minimum: number) {
    if (value.length < minimum) return false;
    let count = 0;
    for (let i = 0; i < value.length && count < minimum; i++) {
        const unit = value.charCodeAt(i);
        if (utf8) {
            if (unit >= 128 && unit < 192) continue;
        } else if (unit >= 55296 && unit <= 56319 && i + 1 < value.length) {
            const low = value.charCodeAt(i + 1);
            if (low >= 56320 && low <= 57343) i++;
        }
        count++;
    }
    return count >= minimum;
}

class StringSchema extends Schema<string> {
    constructor(read: Read<string> = readType((value): value is string => typeof value === "string", "Expected a string")) {
        super(read);
    }

    /** Count Unicode code points in the input. */
    min(length: number, message = `Enter at least ${length} characters.`): StringSchema {
        return new StringSchema(this.refine(value => hasCharacters(value, length), message).read);
    }

    trim(): StringSchema {
        const read = this.read;
        return new StringSchema((input, path, issues) => read(input, path, issues)?.trim());
    }
}

class NumberSchema extends Schema<number> {
    constructor(read: Read<number> = readType((value): value is number => typeof value === "number" && Number.isFinite(value),
        "Expected a finite number")) {
        super(read);
    }

    min(limit: number, message = `Must be at least ${limit}.`): NumberSchema {
        return new NumberSchema(this.refine(value => value >= limit, message).read);
    }

    max(limit: number, message = `Must be at most ${limit}.`): NumberSchema {
        return new NumberSchema(this.refine(value => value <= limit, message).read);
    }

    int(message = "Expected an integer"): NumberSchema {
        return new NumberSchema(this.refine(value => Math.floor(value) === value, message).read);
    }
}

function choices<const Values extends readonly [string, ...string[]]>(values: Values, message = "Invalid option"): Schema<Values[number]> {
    return new Schema(readType((input): input is Values[number] => values.some(value => value === input), message));
}

function tuple<const Items extends readonly Schema<unknown>[]>(items: Items): Schema<{ [K in keyof Items]: Infer<Items[K]> }> {
    type Output = { [K in keyof Items]: Infer<Items[K]> };
    return new Schema((input, path, issues) => {
        if (!Array.isArray(input) || input.length !== items.length) {
            issues.push({ path, message: `Expected ${items.length} items` });
            return;
        }
        return items.map((schema, index) => schema.read(input[index], [...path, index], issues)) as Output;
    });
}

function object<Shape extends Record<string, Schema<unknown>>>(shape: Shape): Schema<{ [K in keyof Shape]: Infer<Shape[K]> }> {
    type Output = { [K in keyof Shape]: Infer<Shape[K]> };
    return new Schema((input, path, issues) => {
        if (input === null || typeof input !== "object" || (Array.isArray(input) && input.length > 0)) {
            issues.push({ path, message: "Expected an object" });
            return;
        }
        const output: Record<string, unknown> = {};
        for (const [key, schema] of Object.entries(shape)) {
            output[key] = schema.read((input as Record<string, unknown>)[key], [...path, key], issues);
        }
        return output as Output;
    });
}

const channel = new NumberSchema().min(0).max(1);

export const v = {
    string: () => new StringSchema(),
    number: () => new NumberSchema(),
    boolean: () => new Schema(readType((input): input is boolean => typeof input === "boolean", "Expected a boolean")),
    enum: choices,
    tuple,
    rgb: () => tuple([channel, channel, channel]),
    rgba: () => tuple([channel, channel, channel, channel]),
    object,
};
