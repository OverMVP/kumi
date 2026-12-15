import type { KumiConfig } from "__KUMI_PACKAGE__/config";

export default {
    devEntry: "src/app/main.dev.ts",
    addon: {
        name: "__ADDON_NAME__",
        title: "__ADDON_NAME__",
        notes: "A Kumi addon",
        savedVariables: "__ADDON_DB__",
    },
    plugins: {
        playtime: {
            module: "src/modules/playtime/playtime.module.ts",
            title: "Playtime",
            notes: "Shows how long you have played this session",
        },
    },
} satisfies KumiConfig;
