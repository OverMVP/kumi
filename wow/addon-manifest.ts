import type { OwnedLuaArray } from "../src/owned-collections";
import type { StyleVariables } from "../src/style-variables";
import { rawField } from "./lua-table";

// The compiler binds this to the addon's private table: the second value WoW passes to each addon file.
declare const kumiAddonTable: object | undefined;

export interface PluginManifest {
    readonly id: string;
    /** The plugin's addon folder, `<addon>_<id>`. */
    readonly addon: string;
    readonly title: string;
    readonly notes: string;
    readonly load: "startup" | "demand";
}

/** @internal What kumi build wrote to KumiAddon.lua for this addon. */
export interface AddonManifest {
    readonly name: string;
    readonly savedVariables?: string;
    readonly savedVariablesPerCharacter?: string;
    readonly styleVariables?: StyleVariables;
    readonly pluginState: "account" | "character";
    /** A Lua list written by KumiAddon.lua. Read it with an index loop. */
    readonly plugins: OwnedLuaArray<PluginManifest>;
    /** Plugin modules registered by their generated entries, by plugin ID. */
    readonly registered: Record<string, object | undefined>;
    /** Errors raised while a plugin's file ran, by plugin ID. */
    readonly failures: Record<string, string | undefined>;
    started: boolean;
    /** The demand plugin whose files WoW is loading right now. */
    loading?: string;
}

/** @internal The manifest of the running addon, or undefined when the addon was not built by kumi build. */
export function addonManifest(this: void): AddonManifest | undefined {
    return rawField<AddonManifest>(kumiAddonTable, "KumiAddon");
}
