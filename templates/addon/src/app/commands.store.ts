import { defineStore } from "@kumi/state";
import { useSlashCommand, useWindow } from "@kumi/wow";

/** Slash commands of the addon. `/__ADDON_SLASH__` opens the window, `/__ADDON_SLASH__ settings` the settings page. */
export const useCommands = defineStore("commands", () => {
    const window = useWindow();
    useSlashCommand(["/__ADDON_SLASH__"], (input) => {
        window.toggle(input === "settings" ? "/settings" : undefined);
    });
    return {};
});
