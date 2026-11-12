import { resolve } from "node:path";

export function viteProjectAliases({ root, source = "src" } = {}) {
    return {
        name: "kumi-project-aliases",
        config(config) {
            return { resolve: { alias: { "@": resolve(root ?? config.root ?? process.cwd(), source) } } };
        },
    };
}
