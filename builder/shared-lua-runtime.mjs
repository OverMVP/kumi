import { createHash } from "node:crypto";

export const sharedLuaKey = "lualib_bundle";
export const sharedLuaPath = "KumiGenerated/SharedRuntime.lua";
const expectedCompiler = "1.37.1";
const schema = 1;
const standardGlobals = new Set([
    "_G", "_VERSION", "coroutine", "debug", "error", "getmetatable", "ipairs", "math", "next", "pairs",
    "rawget", "rawset", "select", "setmetatable", "string", "table", "tonumber", "tostring", "type", "unpack", "xpcall",
]);
const globalMembers = new Set([
    "pcall", "coroutine", "getmetatable", "rawget", "rawset", "__TS__sourcemap", "__TS__originalTraceback",
]);

function parseChunk(parse, text) {
    return parse(text, { luaVersion: "5.1", scope: true, ranges: true, comments: false });
}

function visit(node, callback, parent, depth = 0) {
    callback(node, parent, depth);
    const nested = depth + (node.type === "FunctionDeclaration" ? 1 : 0);
    for (const [property, value] of Object.entries(node)) {
        if (property === "globals") continue;
        if (Array.isArray(value)) {
            for (const child of value) if (child?.type) visit(child, callback, node, nested);
        } else if (value?.type) visit(value, callback, node, nested);
    }
}

function checkFactoryContext(chunk) {
    for (const binding of chunk.globals) {
        if (!standardGlobals.has(binding.name)) throw new Error(`Shared ${sharedLuaKey} reads unbound ${binding.name}`);
    }
    visit(chunk, (node, parent, depth) => {
        if (node.type === "VarargLiteral" && depth === 0) throw new Error(`Shared ${sharedLuaKey} reads consumer varargs`);
        if (node.type === "Identifier" && node.name === "_G" && node.isLocal === false &&
            (parent?.type !== "MemberExpression" || parent.base !== node || !globalMembers.has(parent.identifier.name))) {
            throw new Error(`Shared ${sharedLuaKey} reads a non-portable global table member`);
        }
    });
}

function listExports(body) {
    const returned = body.at(-1);
    const table = returned?.type === "ReturnStatement" && returned.arguments.length === 1 && returned.arguments[0];
    if (table?.type !== "TableConstructorExpression") throw new Error(`Shared ${sharedLuaKey} must return a named export table`);
    const bindings = new Map();
    for (const field of table.fields) {
        const name = field.type === "TableKeyString" ? field.key.name : undefined;
        if (!name || field.value.type !== "Identifier" || field.value.isLocal !== true ||
            (bindings.has(name) && bindings.get(name) !== field.value.name)) {
            throw new Error(`Invalid shared ${sharedLuaKey} export ${name ?? "<unnamed>"}`);
        }
        // TSTL 1.37.1 repeats the identical ParseFloat and ParseInt export bindings.
        bindings.set(name, field.value.name);
    }
    if (bindings.size === 0) throw new Error(`Shared ${sharedLuaKey} has no exports`);
    return [...bindings.keys()].sort();
}

export function createSharedLuaRuntime({ parse, library, compiler, target }) {
    if (compiler !== expectedCompiler || target !== "5.1") {
        throw new Error(`Shared Lua requires TSTL ${expectedCompiler} / Lua 5.1; got TSTL ${compiler} / Lua ${target}. Update the pin and rebuild every bundle together.`);
    }
    const normalized = library.replaceAll("\r\n", "\n").trimEnd();
    // TSTL 1.37.1 guards stack collection but not Error stringification. WoW has no debug table.
    const callerLookup = 'local caller = debug.getinfo(3, "f")';
    const callerIndex = normalized.indexOf(callerLookup);
    const factory = normalized.replace(callerLookup,
        `if debug == nil then return description end\n            ${callerLookup}`);
    const chunk = parseChunk(parse, factory);
    checkFactoryContext(chunk);
    const exports = listExports(chunk.body);
    if (exports.includes("Error") && (callerIndex === -1 || normalized.indexOf(callerLookup, callerIndex + callerLookup.length) !== -1)) {
        throw new Error("Pinned TSTL Error stringifier has changed");
    }
    const manifest = { schema, compiler, target, modules: [{ key: sharedLuaKey, exports, hash: sha256(factory) }] };
    const stamp = `kumi-shared/${schema};tstl=${compiler};lua=${target};sha256=${sha256(JSON.stringify(manifest))}`;
    const quotedStamp = JSON.stringify(stamp);
    const source = `local _, addonTable = ...
local function libraryFactory()
${factory}
end
local libraryExports
local function sharedRequire(key)
    if key ~= "${sharedLuaKey}" then error("Unknown shared Lua module " .. tostring(key), 2) end
    if libraryExports == nil then libraryExports = libraryFactory() end
    return libraryExports
end
assert(type(addonTable) == "table", "Shared Lua requires the core addon table")
assert(addonTable.KumiSharedLua == nil, "Duplicate shared Lua registry")
addonTable.KumiSharedLua = {
    Stamp = ${quotedStamp},
    Require = sharedRequire,
}
`;
    return { manifest, stamp, source };
}

function sha256(value) { return createHash("sha256").update(value).digest("hex"); }

function sharedField(field) {
    return field.type === "TableKey" && /^(["'])lualib_bundle\1$/.test(field.key.raw ?? "");
}

export function externalizeSharedLuaBundle(lua, { parse, runtime }) {
    const tree = parseChunk(parse, lua);
    const registry = tree.body.find(node => node.type === "AssignmentStatement" && node.variables[0]?.name === "____modules")?.init[0];
    if (registry?.type !== "TableConstructorExpression") throw new Error("TSTL Lua module registry is missing");
    const shared = registry.fields.filter(sharedField);
    if (shared.length > 1) throw new Error(`Duplicate bundled ${sharedLuaKey}`);
    const [entry] = shared;
    if (!entry) return lua;
    if (entry.value.type !== "FunctionDeclaration") throw new Error(`Invalid bundled ${sharedLuaKey} loader`);
    const available = new Set(runtime.manifest.modules[0].exports);
    for (const name of listExports(entry.value.body)) {
        if (!available.has(name)) throw new Error(`Shared ${sharedLuaKey} is missing ${name}`);
    }
    const [start, end] = entry.range;
    const [, tableEnd] = registry.range;
    const separator = /^\s*[,;]/.exec(lua.slice(end, tableEnd));
    // The preceding field may retain its trailing comma.
    const stop = separator ? end + separator[0].length : end;
    return lua.slice(0, start) + lua.slice(start, stop).replace(/[^\n]/g, "") + lua.slice(stop);
}

export function bindSharedLuaConsumer({ stamp }) {
    return `local __kumiSharedLua = App.KumiSharedLua
local __kumiSharedStamp = ${JSON.stringify(stamp)}
local __kumiActualStamp = type(__kumiSharedLua) == "table" and __kumiSharedLua.Stamp
if __kumiActualStamp ~= __kumiSharedStamp then
    error("Lua runtime mismatch for " .. addonName .. ": expected " .. __kumiSharedStamp .. ", got " .. tostring(__kumiActualStamp or "missing"), 0)
end
local __kumiFallbackRequire = require
local function require(key)
    if key == "${sharedLuaKey}" then return __kumiSharedLua.Require(key) end
    if __kumiFallbackRequire then return __kumiFallbackRequire(key) end
    error("Unknown Lua module " .. tostring(key), 2)
end
`;
}

export function verifySharedLuaConsumer(lua, { parse, stamp }) {
    let stamps = 0;
    visit(parseChunk(parse, lua), node => {
        if (sharedField(node)) throw new Error(`Emitted Lua duplicates shared ${sharedLuaKey}`);
        if (node.type === "StringLiteral" && node.raw === JSON.stringify(stamp)) stamps++;
    });
    if (stamps !== 1) throw new Error(`Emitted Lua expects exactly one shared runtime stamp, found ${stamps}`);
}
