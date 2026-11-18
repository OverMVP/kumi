import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const imageExtension = /\.(?:png|jpe?g|webp|tga)$/;
const textureDirectory = "KumiGenerated/Assets";

export async function prepareLuaImages({ ts, program, workspace, output, module, texturePath, pack, check, writeOutput }) {
    if (typeof texturePath !== "string" || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(texturePath)) {
        throw new Error("Expected a Lua texture path resolver name");
    }
    const root = realpathSync(workspace);
    const paths = new Map();
    const imports = new Map();
    const files = new Set();
    const key = (specifier, owner) => resolve(owner) + "\0" + specifier;

    async function prepare(path) {
        const data = await readFile(path);
        const hash = createHash("sha256").update(data).digest("hex");
        const texture = `${textureDirectory}/${hash}.tga`;
        const filename = join(output, "asset-modules", module, hash + ".lua");
        const target = join(output, "lua", texture);
        const conversion = run(pack, ["image", "-", "--image-output", target,
            ...(path.endsWith(".tga") ? ["--image-input-tga"] : []), ...(check ? ["--check"] : [])],
            { windowsHide: true });
        conversion.child.stdin.on("error", () => {});
        conversion.child.stdin.end(data);
        const { stdout } = await conversion;
        const [width, height, textureWidth, textureHeight] = stdout.trim().split(/\s+/).map(Number);
        if (![width, height, textureWidth, textureHeight].every(value => Number.isInteger(value) && value > 0)) {
            throw new Error("kumi-pack returned invalid texture dimensions");
        }
        const relativePath = JSON.stringify(texture.replaceAll("/", "\\"));
        const descriptor = `{path=${texturePath}(${relativePath}),width=${width},height=${height},uMax=${width / textureWidth},vMax=${height / textureHeight}}`;
        await writeOutput(filename, `return {default=${descriptor}}\n`);
        files.add(texture);
        return filename;
    }

    for (const source of program.getSourceFiles()) {
        if (source.isDeclarationFile) continue;
        for (const statement of source.statements) {
            if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
            const name = statement.moduleSpecifier;
            if (!name || !ts.isStringLiteral(name) || !imageExtension.test(name.text)) continue;
            if ((ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly)
                || (ts.isExportDeclaration(statement) && statement.isTypeOnly)) continue;
            try {
                if (!name.text.startsWith("./") && !name.text.startsWith("../")) {
                    throw new Error("Image imports must use a path relative to their source file");
                }
                const path = realpathSync(resolve(dirname(source.fileName), name.text));
                const local = relative(root, path);
                if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep)) {
                    throw new Error("Image imports must stay inside the project workspace");
                }
                if (!paths.has(path)) paths.set(path, await prepare(path));
                imports.set(key(name.text, source.fileName), paths.get(path));
            } catch (error) {
                const { line, character } = source.getLineAndCharacterOfPosition(name.getStart(source));
                throw new Error(`${source.fileName}:${line + 1}:${character + 1}: ${name.text}: ${error.message}`, { cause: error });
            }
        }
    }
    return {
        plugin: { moduleResolution: (name, owner) => imports.get(key(name, owner)) },
        writeManifest: () => writeOutput(join(output, "assets", module + ".json"), JSON.stringify([...files].sort()) + "\n"),
    };
}
