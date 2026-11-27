import { savedVariablesStorage } from "@kumi/wow";

export function createQuickBarStorage<State extends Record<string, string | number | boolean>>(defaults: State) {
    return savedVariablesStorage({
        global: "__ADDON_DB__", key: "bar", defaults, isReady: () => true,
    });
}
