import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { createHash } from "node:crypto";

/** Per-entry files keep separate plugin compilations independent. Never include report data in the IR. */
export function jsxReport(ts, checker, root, entry, directory, sourceSites) {
    const sites = [];
    const batches = [];
    const templates = [];
    function template(node, uses, siblings) {
        const file = node.getSourceFile();
        templates.push({ module: local(file.fileName), line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, uses, siblings });
    }
    function batch(node, captures, kind) {
        const file = node.getSourceFile();
        batches.push({ module: local(file.fileName), line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, captures, kind });
    }
    const allocations = [];
    const candidates = new WeakMap();
    function allocation(node, message) {
        const file = node.getSourceFile();
        const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
        const item = { module: local(file.fileName), line: line + 1, column: character + 1, message };
        allocations.push(item);
        candidates.set(node, item);
    }
    function resolved(node, lowering) {
        const item = candidates.get(node);
        if (item) item.lowering = lowering;
    }
    const modules = new Map();
    const local = path => relative(root, path).replaceAll("\\", "/");
    function record(node, plan, reason) {
        const file = node.getSourceFile();
        const module = local(file.fileName);
        const tag = node.tagName;
        const ref = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(tag) ? tag.name : tag);
        const symbol = ref && ref.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(ref) : ref;
        const declaration = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
        const path = plan ? plan.plain ? "direct" : "specialized" : "generic";
        let summary = modules.get(module);
        if (!summary) {
            summary = { direct: 0, specialized: 0, generic: 0, reasons: {} };
            modules.set(module, summary);
        }
        const source = sourceSites.get(file.fileName)?.[summary.direct + summary.specialized + summary.generic];
        const original = source?.tag === tag.getText(file);
        const position = original ? source : file.getLineAndCharacterOfPosition(node.getStart(file));
        summary[path]++;
        if (reason) summary.reasons[reason] = (summary.reasons[reason] ?? 0) + 1;
        sites.push({ module, line: position.line + 1, column: position.character + 1,
            tag: tag.getText(file), symbol: symbol?.name, transformedLocation: original ? undefined : true,
            declaration: declaration && local(declaration.getSourceFile().fileName),
            path, helper: plan?.literal ? "literal" : plan?.spec.helper, checks: plan?.checks,
            staticStyle: plan?.style?.name, keyed: plan?.keyed || undefined, dynamicChildren: !!plan?.dynamic || undefined,
            spread: plan?.spread || undefined, reason });
    }
    function write() {
        mkdirSync(directory, { recursive: true });
        const suffix = createHash("sha256").update(local(entry)).digest("hex").slice(0, 10);
        writeFileSync(join(directory, basename(entry) + "-" + suffix + ".json"),
            JSON.stringify({ entry: local(entry), modules: Object.fromEntries(modules), sites, batches, templates, allocations }, null, 2) + "\n");
    }
    const lists = [sites, batches, templates, allocations];
    function checkpoint() { return lists.map(list => list.length); }
    function snapshot(start, file) {
        const name = local(file.fileName);
        return { name, summary: modules.get(name), lists: lists.map((list, i) => list.slice(start[i])) };
    }
    function replay(data) {
        if (data.summary) modules.set(data.name, data.summary);
        data.lists.forEach((items, i) => { for (const item of items) lists[i].push(item); });
    }
    return { record, allocation, resolved, batch, template, write, checkpoint, snapshot, replay };
}
