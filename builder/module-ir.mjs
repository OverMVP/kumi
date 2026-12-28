import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fingerprint } from "./build-cache.mjs";

const digest = value => createHash("sha256").update(value).digest("hex");

// Graph-local module numbers never cross a cache boundary. Local bN slots are
// already relative to the factory when the compiler is emitting fragments.
export function captureModule(records, start, paths) {
    const body = records.slice(start + 1);
    const imports = [];
    for (let i = 0; i < body.length; i++) {
        if (!/^(import|import-module|re-export)\t/u.test(body[i])) continue;
        const fields = body[i].split("\t");
        const path = paths[fields[2]];
        if (!path) throw new Error("Missing IR dependency " + fields[2]);
        imports.push([i, path]);
    }
    return { body, imports };
}

export function replayModule(tape, records, id, resolve) {
    const ids = tape.imports.map(([, path]) => resolve(path));
    if (ids.includes(undefined)) return false;
    records.push("module\t" + id);
    let cursor = 0;
    for (let i = 0; i < tape.body.length; i++) {
        let line = tape.body[i];
        if (tape.imports[cursor]?.[0] === i) {
            const fields = line.split("\t");
            fields[2] = ids[cursor++];
            line = fields.join("\t");
        }
        records.push(line);
    }
    return true;
}

// The entire program is still checked. Include type-only edges, ambient
// declarations and transformed sources, since all can change lowering.
export function moduleKeys(ts, program, seed) {
    const checker = program.getTypeChecker();
    const nodes = new Map(), ambient = [];
    for (const file of program.getSourceFiles()) {
        const hash = digest(file.fileName + "\0" + file.text);
        if (file.isDeclarationFile || !ts.isExternalModule(file) || file.moduleAugmentations?.length) ambient.push(hash);
        const deps = [];
        for (const specifier of file.imports ?? []) {
            const target = checker.getSymbolAtLocation(specifier)?.declarations?.find(ts.isSourceFile);
            if (target) deps.push(target);
        }
        nodes.set(file, { hash, deps });
    }
    const base = digest(JSON.stringify([seed, ts.version, program.getCompilerOptions(), ambient.sort()]));
    const keys = new Map();
    return file => {
        if (!keys.has(file)) {
            const reachable = new Set([file]);
            const hash = createHash("sha256").update(base);
            for (const source of reachable) {
                const node = nodes.get(source);
                hash.update(node.hash);
                for (const dep of node.deps) reachable.add(dep);
            }
            keys.set(file, hash.digest("hex"));
        }
        return keys.get(file);
    };
}

export function incrementalIR(ts, program, workspace, sdk, mode) {
    const directory = join(workspace, "build", "kumi");
    const path = join(directory, "module-ir-" + mode + ".json");
    const compiler = fingerprint(sdk, ["builder/src", "package.json",
        "builder/Cargo.toml", "builder/Cargo.lock",
        ...readdirSync(join(sdk, "builder")).filter(name => name.endsWith(".mjs") && !name.endsWith(".test.mjs")).map(name => "builder/" + name)],
        JSON.stringify([process.version, workspace, sdk, mode, process.env.KUMI_ADDON_TARGET, process.env.KUMI_TEXTURE_COMPRESSION]));
    const key = moduleKeys(ts, program, compiler);
    let previous = new Map();
    try {
        const [checksum, payload] = JSON.parse(readFileSync(path, "utf8"));
        if (digest(payload) === checksum) previous = new Map(JSON.parse(payload));
    } catch { /* Missing or interrupted cache writes are cold builds. */ }
    const next = new Map();
    return {
        read(file) {
            const tape = previous.get(key(file));
            if (tape) next.set(key(file), tape);
            return tape;
        },
        store(file, tape) { next.set(key(file), tape); },
        // Keep only a digest and dimensions. Reuse a verified previous output
        // without duplicating the project's entire set of converted images.
        restoreTexture(directory, path, format) {
            const key = compiler + ":" + format + ":" + path;
            const cached = previous.get(key);
            if (!cached) return;
            try {
                const old = join(workspace, "build", "addons", basename(resolve(directory)), path);
                const data = readFileSync(old);
                if (digest(data) !== cached.hash) return;
                const output = resolve(directory, path);
                mkdirSync(dirname(output), { recursive: true });
                writeFileSync(output, data);
                next.set(key, cached);
                return cached.dimensions;
            } catch { return undefined; }
        },
        storeTexture(directory, path, format, dimensions) {
            const hash = digest(readFileSync(resolve(directory, path)));
            next.set(compiler + ":" + format + ":" + path, { hash, dimensions });
        },
        save() {
            const payload = JSON.stringify([...next]);
            mkdirSync(directory, { recursive: true });
            const tmp = path + "." + process.pid;
            writeFileSync(tmp, JSON.stringify([digest(payload), payload]));
            renameSync(tmp, path);
        },
    };
}
