/**
 * Types for `kumi.config.ts`. Write the config as a plain object:
 *
 * ```ts
 * import type { KumiConfig } from "@overmvp/kumi/config";
 *
 * export default {
 *     addon: { name: "MyAddon", title: "My Addon", savedVariables: "MyAddonDB" },
 * } satisfies KumiConfig;
 * ```
 */
export interface KumiConfig {
    /** The main addon. Kumi writes its TOC from these fields. */
    readonly addon: AddonConfig;
    /** Entry file under src for `kumi build --mode dev`. Release uses src/app/main.ts. */
    readonly devEntry?: string;
    /**
     * Project-relative globs for imported PNG artwork (at least 65,536 pixels).
     * Forever keeps up to 256 RGB colors in lossless TGA. Retail can use indexed BLP2.
     * Larger palettes use lossy BC1 or BC3 in dev and release. Omit for lossless TGA.
     */
    readonly textureCompression?: readonly string[];
    /**
     * Optional parts that players turn on or off in the addon list, keyed by plugin ID
     * (lowercase letters, digits and dashes). Each plugin is built as its own addon folder, `<name>_<id>`.
     */
    readonly plugins?: Readonly<Record<string, PluginConfig>>;
    /** Whether turning a plugin on or off applies to the current character or to every character. Defaults to `"account"`. */
    readonly pluginState?: "account" | "character";
}

export interface AddonConfig {
    /** Folder and TOC name: a letter followed by letters, digits, `_` or `-`. */
    readonly name: string;
    /** The title shown in the addon list. */
    readonly title: string;
    readonly notes?: string;
    readonly author?: string;
    readonly version?: string;
    /** A texture inside the addon folder, such as `Assets/Art/Icon.tga`. Plugins reuse it. */
    readonly icon?: string;
    /** Interface numbers per client. `kumi build --target` picks one. Kumi has defaults for both clients. */
    readonly interface?: { readonly retail?: number | readonly number[]; readonly forever?: number | readonly number[] };
    /** Account-wide SavedVariables global. Persisted stores save under their ID here unless they pass a storage. */
    readonly savedVariables?: string;
    /** Per-character SavedVariables global. */
    readonly savedVariablesPerCharacter?: string;
    /** Addons that load before this one when they are installed. */
    readonly optionalDependencies?: readonly string[];
}

export interface PluginConfig {
    /** The plugin's module file under `src`, for example `src/modules/history/history.module.ts`. */
    readonly module: string;
    /** The name of the exported `@Module` class. Needed only when the file exports more than one module. */
    readonly export?: string;
    /** The plugin's name in the addon list and in `usePlugins()`. */
    readonly title: string;
    readonly notes?: string;
    /**
     * `"startup"` (default): WoW loads the plugin with the addon while it is enabled.
     * `"demand"`: the plugin loads the first time the addon calls `load()` for it.
     */
    readonly load?: "startup" | "demand";
    /** Whether the plugin starts enabled on a fresh install. Defaults to `true`. */
    readonly enabled?: boolean;
}
