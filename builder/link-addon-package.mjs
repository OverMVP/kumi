import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { writeGeneratedText } from "./generated-output.mjs";

const magic = Buffer.from("kumi-addon-fragments-1\n");

function readFragment(path, packet) {
    let offset = magic.length;
    function field() {
        if (offset + 4 > packet.length) throw new Error(`Truncated native fragment: ${path}`);
        const size = packet.readUInt32LE(offset);
        offset += 4;
        const end = offset + size;
        if (end > packet.length) throw new Error(`Truncated native fragment: ${path}`);
        const value = packet.subarray(offset, end);
        offset = end;
        return value;
    }
    if (!packet.subarray(0, offset).equals(magic)) throw new Error(`Unknown native fragment version: ${path}`);
    const header = field();
    const prelude = field();
    const footer = field();
    const modules = [];
    while (offset < packet.length) {
        const key = field().toString();
        const fingerprint = field().toString();
        modules.push({ key, fingerprint, prefix: field(), factory: field(), suffix: field() });
    }
    if (!modules.length) throw new Error(`Empty native fragment: ${path}`);
    return { header, prelude, footer, modules };
}

async function publish(path, parts, check) {
    const source = Buffer.concat(parts.map(part => typeof part === "string" ? Buffer.from(part) : part));
    if (check) {
        if (!source.equals(await readFile(path))) throw new Error(`${path} is stale; link the native package again`);
    } else await writeGeneratedText(path, source.toString());
    return source.length;
}

/** Link opaque Rust codegen fragments. The entry order is fixed by the package manifest. */
export async function linkAddonPackage(entries, output, check = false) {
    if (!entries.length) throw new Error("A native package requires at least one entry");
    const chunks = [];
    const candidates = new Map();
    let prelude;
    for (const { fragment, lua } of entries) {
        const chunk = readFragment(fragment, await readFile(fragment));
        prelude ??= chunk.prelude;
        if (!prelude.equals(chunk.prelude)) throw new Error(`Mixed native package build stamps: ${fragment}`);
        for (const module of chunk.modules) {
            const hash = createHash("sha256").update(module.factory).digest("hex");
            const id = `${module.key}\0${module.fingerprint}\0${hash}`;
            let other = candidates.get(id);
            if (other) {
                if (!other.factory.equals(module.factory)) throw new Error(`Native factory hash collision for ${module.key}`);
                other.count++;
            } else {
                other = { factory: module.factory, count: 1 };
                candidates.set(id, other);
            }
            module.shared = other;
        }
        chunks.push({ lua, ...chunk });
    }
    let shared = 0;
    let duplicateBytes = 0;
    const pool = [prelude];
    for (const candidate of candidates.values()) {
        if (candidate.count < 2) continue;
        candidate.slot = ++shared;
        duplicateBytes += (candidate.count - 1) * candidate.factory.length;
        pool.push(`definitions[${candidate.slot}] = `, candidate.factory, "\n");
    }
    pool.push("nativeRegistry.definitions = definitions\n");
    let bytes = await publish(output, pool, check);
    for (const chunk of chunks) {
        const parts = [chunk.header];
        for (const { prefix, shared, factory, suffix } of chunk.modules) {
            parts.push(prefix, shared.slot ? `nativeDefinitions[${shared.slot}]` : factory, suffix);
        }
        parts.push(chunk.footer);
        bytes += await publish(chunk.lua, parts, check);
    }
    return { shared, duplicateBytes, bytes };
}
