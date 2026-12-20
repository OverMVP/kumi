// Check repository links without a network connection or Markdown rendering dependencies.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = ["README.md", "CONTRIBUTING.md", "MAINTAINING.md", ...readdirSync(join(root, "docs"), { recursive: true })
    .filter(file => file.endsWith(".md")).map(file => join("docs", file))];
const pages = new Map();
function page(file) {
    if (pages.has(file)) return pages.get(file);
    const raw = readFileSync(file, "utf8").replaceAll("\r", "");
    const prose = raw.replace(/^`{3}([^\n]*)\n[^]*?^`{3}\s*$/gm, (_, language) => {
        if (!language.trim()) throw new Error("Missing code language in " + file);
        return "\n";
    });
    const ids = new Set();
    for (const [, title] of prose.matchAll(/^#{1,6} +(.+)$/gm)) {
        const base = title.toLowerCase().replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
            .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").replaceAll(" ", "-");
        let id = base;
        for (let n = 1; ids.has(id); n++) id = base + "-" + n;
        ids.add(id);
    }
    const result = { prose, ids };
    pages.set(file, result);
    return result;
}

let links = 0;
for (const name of files) {
    const file = resolve(root, name);
    const { prose } = page(file);
    for (const [, link] of prose.matchAll(/(?:\]\(|(?:href|src)=")([^\s")]+)/g)) {
        if (/^(?:https?:|mailto:)/.test(link)) continue;
        const [path, anchor] = link.split("#").map(decodeURIComponent);
        const target = path ? resolve(dirname(file), path) : file;
        const missing = relative(root, target).startsWith(".." + sep) || !statSync(target, { throwIfNoEntry: false });
        if (missing || (anchor && target.endsWith(".md") && !page(target).ids.has(anchor))) {
            console.error(name + " -> " + link);
            process.exitCode = 1;
        }
        links++;
    }
}
console.log(files.length, "guides,", links, "local links");
