const imageExtension = /\.(?:png|jpe?g|webp)$/;
const prefix = "\0kumi-image:";

export function viteImageAssets() {
    return {
        name: "kumi-image-assets",
        enforce: "pre",
        async resolveId(source, importer) {
            if (!importer || !imageExtension.test(source) || !/^\.\.?\//.test(source)) return;
            const resolved = await this.resolve(source + "?url", importer, { skipSelf: true });
            if (resolved) return prefix + resolved.id;
        },
        load(id) {
            if (!id.startsWith(prefix)) return;
            return `import path from ${JSON.stringify(id.slice(prefix.length))}; export default { path };`;
        },
    };
}
