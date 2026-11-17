import { api } from "./native";

/** Find the registered handler for a localized slash command or alias. */
export function findSlashCommand(command: string): ((this: void, input: string) => void) | undefined {
    if (!api.SlashCmdList) return undefined;
    const name = command.toLowerCase();
    const globals = api as unknown as Record<string, unknown>;
    for (const [key, handler] of Object.entries(api.SlashCmdList)) {
        if (typeof handler !== "function") continue;
        for (let index = 1; index <= 9; index++) {
            const alias = globals[`SLASH_${key}${index}`];
            if (alias === undefined) break;
            if (typeof alias === "string" && alias.toLowerCase() === name) return handler;
        }
    }
    return undefined;
}
