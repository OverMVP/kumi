import type { FontString } from "./frames";
import { luaString } from "./lua-string";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { protect } from "./protect";
import type { UnitCastInterrupter } from "./unit-cast";

type Translate = (this: void, key: string) => string;

/** Render the interrupting character through the native formatter, including secret names. */
export function paintCastInterruption(this: void, text: FontString, interrupter: UnitCastInterrupter | undefined,
    translate: Translate): void {
    const fallback = translate("Interrupted");
    if (!isSecret(interrupter) && (interrupter === undefined || interrupter === "")) {
        text.SetText(fallback);
        return;
    }

    const readName = protect(() => {
        const [name] = api.UnitNameFromGUID(interrupter as string);
        return name;
    });
    const name = readName.ok ? readName.value : undefined;
    if (!isSecret(name) && (typeof name !== "string" || name === "")) {
        text.SetText(fallback);
        return;
    }

    const classHex = protect(() => {
        const [, classFile] = api.UnitClassFromGUID(interrupter as string);
        const file = reveal(classFile);
        if (file === undefined) return;
        const color = reveal(api.C_ClassColor?.GetClassColor(file)) as { GenerateHexColor?(this: object): string } | undefined;
        if (color && !api.issecrettable?.(color)) return color.GenerateHexColor?.();
    });

    const localized = translate("Interrupted by %s");
    const [first, last] = luaString.find(localized, "%s", 1, true);
    const before = first === undefined ? fallback + " " : luaString.sub(localized, 1, first - 1);
    const after = last === undefined ? "" : luaString.sub(localized, last + 1);
    const [prefix] = luaString.gsub(before, "%%", "%%%%");
    const [suffix] = luaString.gsub(after, "%%", "%%%%");
    const hex = classHex.ok ? reveal(classHex.value) : undefined;
    const placeholder = hex === undefined ? "%s" : "|c" + hex + "%s|r";
    const format = text.SetFormattedText as (this: object, format: string, name: string | SecretValue<string>) => void;
    if (!protect(() => format.call(text, prefix + placeholder + suffix, name!)).ok) text.SetText(fallback);
}
