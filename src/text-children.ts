import type { Binding } from "./elements";
import type { ReadonlyRef } from "./reactivity";
import { ok, type Result } from "./result";

type Text = string | number;
export type TextRef = ReadonlyRef<Text> | ReadonlyRef<Result<Text>>;
type TextPart = string | TextRef;

/** Defer reads to the mounted value binding so all fragments share its subscription. */
export class TextBinding implements ReadonlyRef<Result<string>> {
    constructor(private readonly parts: readonly TextPart[]) {}

    static join(values: readonly Binding<string>[]): Binding<string> {
        if (values.length === 1) return values[0];

        const parts: TextPart[] = [];
        for (const value of values) {
            if (value instanceof TextBinding) {
                for (const part of value.parts) parts.push(part);
            } else parts.push(value);
        }
        return new TextBinding(parts);
    }

    get value(): Result<string> {
        let text = "";
        for (const part of this.parts) {
            if (typeof part === "string") {
                text += part;
                continue;
            }
            const current = part.value;
            if (typeof current === "object") {
                if (!current.ok) return current;
                text += String(current.value);
            } else text += String(current);
        }
        return ok(text);
    }
}
