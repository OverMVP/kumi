const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function entry(card, modules) {
    const guide = modules[card.module];
    const aliases = card.aliases.map(alias => `<a id="${escape(alias.key)}" href="#${escape(card.key)}">${escape(alias.key)}</a>`);
    const status = (card.examples.length ? "import " : "") + (card.scenarios.length ? "lua" : "") || "declaration";
    const links = card.examples.map(path => `<li>Example import · <a href="../../${escape(path)}">${escape(path)}</a></li>`);
    for (const { path, line, assertion } of card.scenarios) {
        links.push(`<li>Lua scenario · <a href="../../${escape(path)}">${escape(path)} L${line}</a> · ${escape(assertion)}</li>`);
    }
    const names = [card, ...card.aliases].map(item => item.key).join(" ");
    return `<details id="${escape(card.key)}" data-names="${escape(names)}" data-status="${status}">
<summary><strong>${escape(card.name)}</strong><span>${escape(card.module)}</span><small>${card.examples.length ? "Example import " : ""}${card.scenarios.length ? "Lua scenario" : ""}${!links.length ? "Declaration only" : ""}</small></summary>
${card.summary ? "<p>" + escape(card.summary) + "</p>" : ""}
<pre>${escape(card.signature)}</pre>
<a href="../../${escape(card.source)}">${escape(card.source)} L${card.line}</a> · <a href="#${escape(card.key)}">Permalink</a>
${aliases.length ? "<p>Also exported as " + aliases.join(" · ") + "</p>" : ""}
${links.length ? "<ul>" + links.join("") + "</ul>" : ""}
<section><b>Module example · <a href="../../docs/${escape(guide.href)}">${escape(guide.example)}</a></b>
<p>${escape(guide.inputs)}</p><p>Combat · ${escape(guide.combat)}</p></section>
</details>`;
}

export function renderCatalog({ modules, cards }) {
    return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kumi · SDK reference</title>
<style>
*{box-sizing:border-box}body{max-width:980px;margin:auto;padding:36px 20px 60px;background:#0a0e15;color:#d4deed;font:15px/1.6 system-ui}
a,b{color:#65e8c2}h1{font:600 clamp(22px,4vw,36px) monospace;color:#f0f5ff}nav,form,summary{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
nav a:last-child,small{margin-left:auto}input,select,pre,section{background:#121c2c;color:inherit;padding:12px;border:1px solid #293953;border-radius:6px}
input{flex:1;min-width:180px}select,input{font:inherit}summary{cursor:pointer;padding:14px 0}summary:before{content:"+";color:#65e8c2}details[open] summary:before{content:"−"}
strong{font:600 16px monospace;color:#f0f5ff}small,span,output{color:#a6bad6}details{border-bottom:1px solid #233146;overflow-wrap:anywhere}
pre{white-space:pre-wrap;overflow:auto;max-height:46vh}section{margin:18px 0}section p{margin:6px 0}output{display:block;margin:14px 0}
</style>
<nav><a href="../../docs/reference.md">Module guide</a><a href="api.json">JSON</a></nav>
<h1><b>&gt; kumi</b> / SDK reference</h1>
<p>Choose a symbol to inspect its signature. An example import identifies a source file. Each Lua scenario links to a specific assertion.</p>
<form role="search">
<input type="search" aria-label="Search exports" placeholder="Search names and imports" autocomplete="off">
<select aria-label="Module"><option value="">All modules</option>${Object.keys(modules).map(name => "<option>" + escape(name) + "</option>").join("")}</select>
<select aria-label="Evidence"><option value="">All entries</option><option value="import">Example import</option><option value="lua">Lua scenario</option><option value="declaration">Declaration only</option></select>
</form>
<output aria-live="polite"></output>
<main>${cards.map(card => entry(card, modules)).join("\n")}</main>
<script>
const form = document.querySelector("form");
const [query, group, evidence] = form.elements;
const entries = [...document.querySelectorAll("details")];
function filter() {
    const term = query.value.trim().toLowerCase().replace("@kumi/ui", "kumi/ui");
    let matches = 0;
    for (const item of entries) {
        item.hidden = !item.dataset.names.toLowerCase().includes(term)
            || (group.value !== "" && !item.dataset.names.includes(group.value + ":"))
            || !item.dataset.status.includes(evidence.value);
        if (!item.hidden) matches++;
    }
    document.querySelector("output").value = matches + " of " + entries.length + " declarations";
}
function reveal() {
    const item = document.getElementById(location.hash.slice(1))?.closest("details");
    if (!item) return;
    if (item.hidden) { form.reset(); filter(); }
    item.open = true;
    item.scrollIntoView();
}
form.addEventListener("input", filter);
form.addEventListener("submit", event => event.preventDefault());
window.addEventListener("hashchange", reveal);
filter();
reveal();
</script></html>`;
}
