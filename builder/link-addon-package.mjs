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

// Fragment keys use the Rust backend's Lua string encoding.
function moduleKeyLiteral(key) {
    let literal = '"';
    for (const character of key) {
        const code = character.codePointAt(0);
        if (code < 32 || code === 127) literal += "\\" + String(code).padStart(3, "0");
        else if (character === '"' || character === "\\") literal += "\\" + character;
        else literal += character;
    }
    return literal + '"';
}

async function publish(path, parts, check) {
    const source = Buffer.concat(parts.map(part => typeof part === "string" ? Buffer.from(part) : part));
    if (check) {
        if (!source.equals(await readFile(path))) throw new Error(`${path} is stale; link the native package again`);
    } else await writeGeneratedText(path, source.toString());
    return source.length;
}

/** Link opaque Rust codegen fragments. The entry order is fixed by the package manifest. */
export async function linkAddonPackage(entries, output, check = false, autoStamp) {
    if (!entries.length) throw new Error("A native package requires at least one entry");
    const chunks = [];
    const candidates = new Map();
    let prelude;
    const digest = autoStamp === undefined ? undefined : createHash("sha256");
    for (const { fragment, lua, lazyModule } of entries) {
        const packet = await readFile(fragment);
        digest?.update(packet);
        const chunk = readFragment(fragment, packet);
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
        chunks.push({ lua, lazyModule, ...chunk });
    }
    for (const owner of chunks) {
        if (owner.lazyModule === undefined) continue;
        const key = moduleKeyLiteral(owner.lazyModule);
        if (!owner.modules.some(module => module.key === key)) {
            throw new Error("Missing lazy module " + owner.lazyModule + " in " + owner.lua);
        }
        for (const other of chunks) {
            if (other !== owner && other.modules.some(module => module.key === key)) {
                throw new Error(owner.lazyModule + " is imported eagerly by " + other.lua + ". Use an import type and the lazy-module loader.");
            }
        }
    }
    const stamp = digest?.digest("hex");
    function stampHeader(header) {
        if (stamp === undefined) return header;
        const source = header.toString();
        const before = "local nativeBuild = " + JSON.stringify(autoStamp) + "\n";
        if (!source.includes(before)) throw new Error("The native linked header is missing its build stamp");
        return source.replace(before, "local nativeBuild = " + JSON.stringify(stamp) + "\n");
    }
    let shared = 0;
    let duplicateBytes = 0;
    const pool = [stampHeader(prelude)];
    for (const candidate of candidates.values()) {
        if (candidate.count < 2) continue;
        candidate.slot = ++shared;
        duplicateBytes += (candidate.count - 1) * candidate.factory.length;
        pool.push(`definitions[${candidate.slot}] = `, candidate.factory, "\n");
    }
    pool.push("nativeRegistry.definitions = definitions\n");
    let bytes = await publish(output, pool, check);
    for (const chunk of chunks) {
        const parts = [stampHeader(chunk.header)];
        for (const { prefix, shared, factory, suffix } of chunk.modules) {
            parts.push(prefix, shared.slot ? `nativeDefinitions[${shared.slot}]` : factory, suffix);
        }
        parts.push(chunk.footer);
        bytes += await publish(chunk.lua, parts, check);
    }
    return { shared, duplicateBytes, bytes };
}
