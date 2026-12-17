import type { FontString, Texture } from "./frames";
import { luaString } from "./lua-string";
import { api, isSecret, reveal, type SecretValue } from "./native";
import { protect, protectNative } from "./protect";
import type { UnitCast, UnitCastInterrupter } from "./unit-cast";

type Translate = (this: void, key: string) => string;

export interface CastSpellDisplay {
    name?: UnitCast["name"];
    icon?: number | string | SecretValue<number | string>;
    spellID?: UnitCast["spellID"];
}

function setName(text: FontString, value: CastSpellDisplay["name"]) { text.SetText(value); }
function setIcon(icon: Texture, value: CastSpellDisplay["icon"]) { icon.SetTexture(value as string | number); }
function spellName(text: FontString, spell: number) { text.SetText(api.C_Spell.GetSpellName(spell)); }
function spellIcon(icon: Texture, spell: number) {
    const [asset] = api.C_Spell.GetSpellTexture(spell);
    icon.SetTexture(asset);
}

export function paintCastName(this: void, name: FontString, display: CastSpellDisplay) {
    if (isSecret(display.name) || display.name !== undefined) {
        const [ok] = protectNative(setName, name, display.name);
        if (ok) return "name true";
    }
    if ((isSecret(display.spellID) || display.spellID !== undefined) && typeof api.C_Spell?.GetSpellName === "function") {
        const [ok] = protectNative(spellName, name, display.spellID as number);
        if (ok) return "name via spellID true";
        name.SetText("");
        return "name via spellID false";
    }
    name.SetText("");
    return "name false";
}

export function paintCastIcon(this: void, icon: Texture, display: CastSpellDisplay) {
    if (isSecret(display.icon) || display.icon !== undefined) {
        const [ok] = protectNative(setIcon, icon, display.icon);
        if (ok) return true;
    }
    if ((isSecret(display.spellID) || display.spellID !== undefined) && typeof api.C_Spell?.GetSpellTexture === "function") {
        const [ok] = protectNative(spellIcon, icon, display.spellID as number);
        if (ok) return true;
    }
    icon.SetTexture(134400);
    return false;
}

/** Render a cast name and icon through protected native setters and report the fallback used. */
export function paintCastSpell(this: void, name: FontString, icon: Texture | undefined, display: CastSpellDisplay): string {
    const report = paintCastName(name, display);
    return icon === undefined ? report : report + ", icon " + String(paintCastIcon(icon, display));
}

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
