// Release liveness runs on the checked, lowered program, after dev guards
// and implicit JSX imports have been resolved. Never edit cached input tapes.
const header = /^(module|native-signal|addon-texture|direct-tga)\t/u;
const declaration = /^(import|import-module|re-export|export-binding|module-locals|module-init|binding|function|function-self|class)(?:\t|$)/u;

function pureBinding(lines, start, end) {
    // Creating a closure does not execute its body. Be conservative about
    // calls, property reads (including getters), spreads and constructors.
    if (/^arrow(?:-self)?(?:\t|$)/u.test(lines[start])) return true;
    for (let i = start; i < end; i++) {
        if (!/^(literal|string|number|object|field|array|collection|ref)(?:\t|$)/u.test(lines[i])) return false;
    }
    return true;
}

function readGraph(lines, shared, queue) {
    const modules = new Map(), anchors = new Map();
    const graph = { lines, modules, anchors };
    let key;
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (line.startsWith("linked-module\t")) { key = line; continue; }
        if (/^(entry|addon-core)\t/u.test(line)) {
            const id = line.split("\t")[1];
            anchors.set(i, id);
            pin(modules.get(id), queue);
            continue;
        }
        if (!header.test(line)) throw new Error("Unrecognized module header: " + line.slice(0, 40));
        const [op, id] = line.split("\t");
        const peers = key ? shared.get(key) ?? [] : [];
        const mod = { graph, peers, locals: new Map(), exports: new Map(), units: [], start: i, end: i, key, op, id };
        if (key) shared.set(key, peers);
        key = undefined;
        peers.push(mod);
        modules.set(id, mod);
        if (op !== "module") continue;
        while (lines[i + 1] !== "end-module") {
            const start = ++i;
            if (!declaration.test(lines[i])) throw new Error("Unrecognized IR declaration " + lines[i]);
            const [kind, name, slot, remote] = lines[i].split("\t");
            while (lines[i + 1] !== "end-module" && !declaration.test(lines[i + 1])) i++;
            const unit = { mod, start, end: i + 1, kind, slot, remote };
            mod.units.push(unit);
            if (kind === "import" || kind === "import-module") mod.locals.set(name, unit);
            else if (kind !== "module-init" && kind !== "module-locals") {
                if (name !== "-") mod.exports.set(name, unit);
                if (kind !== "export-binding" && kind !== "re-export") mod.locals.set(slot, unit);
            }
            if (kind === "class" || kind === "module-init" || kind === "module-locals"
                || (kind === "binding" && !pureBinding(lines, start + 1, i + 1))) mark(unit, queue);
        }
        mod.end = ++i;
    }
    return graph;
}

function mark(unit, queue) {
    if (unit && !unit.live) { unit.live = true; queue.push(unit); }
}

function expose(mod, name, queue) {
    for (const peer of mod.peers) {
        if (peer.op !== "module") peer.pinned = true;
        const unit = peer.exports.get(name);
        if (!unit) continue; // native signal and texture modules are opaque
        unit.exposed = true;
        mark(unit, queue);
    }
}

function pin(mod, queue) {
    for (const peer of mod.peers) {
        if (peer.pinned) continue;
        peer.pinned = true;
        for (const unit of peer.exports.values()) {
            unit.exposed = true;
            mark(unit, queue);
        }
    }
}

function follow(unit, queue) {
    const { mod, kind, remote, slot, start, end } = unit;
    if (kind === "import-module") return pin(mod.graph.modules.get(slot), queue);
    if (kind === "import" || kind === "re-export") return expose(mod.graph.modules.get(slot), remote, queue);
    if (kind === "export-binding") return mark(mod.locals.get(slot), queue);
    // Slots are unique within a module, including parameters and nested locals.
    // Count writes as well as reads, to preserve captured mutable bindings.
    for (let i = start + 1; i < end; i++) {
        for (const name of mod.graph.lines[i].match(/\bb\d+\b/gu) ?? []) mark(mod.locals.get(name), queue);
    }
}

function compact({ lines, modules, anchors }) {
    const ids = new Map();
    for (const mod of modules.values()) {
        if (mod.op === "native-signal" || mod.pinned || mod.units.some(unit => unit.live)) ids.set(mod.id, ids.size + 1);
    }
    function remap(line, pos) {
        const fields = line.split("\t");
        const id = ids.get(fields[pos]);
        if (!id) throw new Error("Missing live dependency " + fields[pos]);
        fields[pos] = id;
        return fields.join("\t");
    }
    const result = [lines[0]];
    for (let i = 1; i < lines.length; i++) {
        if (anchors.has(i)) { result.push(remap(lines[i], 1)); continue; }
        if (lines[i].startsWith("linked-module\t")) continue;
        const mod = modules.get(lines[i].split("\t")[1]);
        i = mod.end;
        if (!ids.has(mod.id)) continue;
        if (mod.key) result.push(mod.key);
        result.push(remap(lines[mod.start], 1));
        if (mod.op !== "module") continue;
        for (const { live, kind, start, end, exposed } of mod.units) {
            if (!live) continue;
            const declaration = lines[start];
            if (kind === "import" || kind === "import-module" || kind === "re-export") result.push(remap(declaration, 2));
            else if (!exposed && /^(function|function-self|class|binding)$/u.test(kind)) {
                result.push(declaration.replace(/^([^\t]+)\t[^\t]+/u, "$1\t-"));
            } else result.push(declaration);
            for (let j = start + 1; j < end; j++) result.push(lines[j]);
        }
        result.push("end-module");
    }
    return result;
}

export function shakeIR(entries) {
    const shared = new Map(), queue = [];
    const graphs = entries.map(lines => readGraph(lines, shared, queue));
    // Entry roots can also be dependencies of another graph.
    for (const graph of graphs) for (const id of graph.anchors.values()) pin(graph.modules.get(id), queue);
    for (const unit of queue) follow(unit, queue);
    return graphs.map(compact);
}
