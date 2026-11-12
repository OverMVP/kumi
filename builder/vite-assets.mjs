import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

const imageExtension = /\.(?:png|jpe?g|webp|tga)$/;
const prefix = "\0kumi-image:";
const tgaQuery = "?kumi-tga";
const run = promisify(execFile);

export function viteImageAssets({ pack, cacheDir } = {}) {
    return {
        name: "kumi-image-assets",
        enforce: "pre",
        async resolveId(source, importer) {
            if (!importer || !imageExtension.test(source) || !/^\.\.?\//.test(source)) return;
            if (source.endsWith(".tga")) {
                const resolved = await this.resolve(source, importer, { skipSelf: true });
                if (resolved) return resolved.id + tgaQuery;
                return;
            }
            const resolved = await this.resolve(source + "?url", importer, { skipSelf: true });
            if (resolved) return prefix + resolved.id;
        },
        async load(id) {
            if (id.endsWith(tgaQuery)) {
                if (!pack || !cacheDir) throw new Error("Set pack and cacheDir in viteImageAssets to preview TGA images");
                const file = id.slice(0, -tgaQuery.length);
                this.addWatchFile(file);
                const source = await readFile(file);
                const hash = createHash("sha256").update(source).digest("hex");
                const png = resolve(cacheDir, hash + ".png");
                let data;
                try {
                    data = await readFile(png);
                } catch (error) {
                    if (error.code !== "ENOENT") throw error;
                    const conversion = run(pack, ["image", "-", "--image-input-tga", "--image-output", png], { windowsHide: true });
                    conversion.child.stdin.on("error", () => {});
                    conversion.child.stdin.end(source);
                    await conversion;
                    data = await readFile(png);
                }
                const image = { path: "data:image/png;base64," + data.toString("base64"),
                    width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
                return `export default ${JSON.stringify(image)};`;
            }
            if (!id.startsWith(prefix)) return;
            return `import path from ${JSON.stringify(id.slice(prefix.length))}; export default { path };`;
        },
    };
}
