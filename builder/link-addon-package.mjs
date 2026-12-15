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
    const identities = new Map();
    let prelude;
    const digest = autoStamp === undefined ? undefined : createHash("sha256");
    for (const { fragment, lua, lazyModule, ownedFolder, name, pluginId } of entries) {
        const packet = await readFile(fragment);
        digest?.update(packet);
        const chunk = readFragment(fragment, packet);
        prelude ??= chunk.prelude;
        if (!prelude.equals(chunk.prelude)) throw new Error(`Mixed native package build stamps: ${fragment}`);
        for (const module of chunk.modules) {
            const previous = identities.get(module.key);
            const entry = name ?? fragment;
            if (previous === undefined) identities.set(module.key, { fingerprint: module.fingerprint, entry });
            else if (previous.fingerprint !== module.fingerprint) {
                throw new Error(`Native Kumi module mismatch for ${module.key} between ${previous.entry} and ${entry}. Sources may have changed during compilation. Run kumi build again.`);
            }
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
        chunks.push({ lua, lazyModule, ownedFolder, name, pluginId, ...chunk });
    }
    for (const owner of chunks) {
        if (owner.lazyModule === undefined) continue;
        const key = moduleKeyLiteral(owner.lazyModule);
        if (!owner.modules.some(module => module.key === key)) {
            throw new Error("Missing plugin module " + owner.lazyModule + " in " + (owner.name ?? owner.lua));
        }
        // Every file in a plugin's folder belongs to that plugin. Another chunk must not bundle any of them.
        const folder = owner.ownedFolder === undefined ? undefined : moduleKeyLiteral(owner.ownedFolder).slice(0, -1);
        for (const other of chunks) {
            if (other === owner) continue;
            const leaked = other.modules.find(module => module.key === key || folder !== undefined && module.key.startsWith(folder));
            if (leaked === undefined) continue;
            const file = leaked.key.slice(1, -1).replace(/^addon\//u, "");
            const plugin = owner.pluginId === undefined ? owner.lazyModule : "plugin " + owner.pluginId;
            throw new Error(file + " belongs to " + plugin + ", but " + (other.name ?? other.lua) + " imports it. "
                + "Use `import type` for the plugin's types, or move shared code into a core module.");
        }
    }
    const stamp = digest?.update("core-slots-v2").digest("hex");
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
    // The dependency manifest loads the host first. Only substitute the exact factory
    // shared with that host. Plugin-only exports retain lazy, order-independent init.
    const host = chunks[0];
    const slots = new Map();
    if (stamp && chunks.length > 1) {
        host.modules.forEach(({ shared }, index) => {
            if (shared.slot && index < host.modules.length - 1) slots.set(shared, index + 1);
        });
    }
    for (const chunk of chunks) {
        const parts = [stampHeader(chunk.header)];
        let bound = false;
        for (const [index, { key, fingerprint, prefix, shared, factory, suffix }] of chunk.modules.entries()) {
            if (chunk === host && slots.size && index === host.modules.length - 1) {
                // A demand plugin can be requested synchronously by the startup module.
                parts.push("nativeRegistry.coreModules = modules\n");
            }
            const slot = chunk !== host && chunk.lazyModule !== undefined && slots.get(shared);
            if (slot) {
                const id = index + 1;
                // Both fields already contain Lua string literals from the Rust emitter.
                const args = key + ", " + fingerprint;
                const tail = Buffer.from(`modules[${id}] = cachedNativeModule(${args})\nif modules[${id}] == nil then\n    modules[${id}] = initializeNativeModule(${args}, `);
                // Preserve preceding context writes, especially nativeContext.addonUi.
                if (prefix.subarray(-tail.length).equals(tail) && suffix.toString().endsWith(", nativeContext)\nend\n")) {
                    if (!bound) parts.push("local core = assert(nativeRegistry.coreModules, 'Kumi host modules unavailable')\n");
                    bound = true;
                    parts.push(prefix.subarray(0, -tail.length), `modules[${id}] = core[${slot}]\n`);
                    continue;
                }
            }
            parts.push(prefix, shared.slot ? `nativeDefinitions[${shared.slot}]` : factory, suffix);
        }
        parts.push(chunk.footer);
        bytes += await publish(chunk.lua, parts, check);
    }
    return { shared, duplicateBytes, bytes };
}
