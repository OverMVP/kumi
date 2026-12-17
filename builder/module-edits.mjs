// Offsets always refer to the original source, including edits within decorator arguments.
export function moduleEdits(file, source) {
    const changes = [];

    function preserveLines(start, end, replacement) {
        const breaks = source.slice(start, end).match(/\r\n|\n|\r/g) ?? [];
        const used = replacement.match(/\r\n|\n|\r/g)?.length ?? 0;
        return replacement + breaks.slice(used).join("");
    }

    function change(node, replacement) {
        const start = node.getStart(file);
        changes.push([start, node.end, preserveLines(start, node.end, replacement)]);
    }

    function erase(node) {
        const start = node.getStart(file);
        changes.push([start, node.end, source.slice(start, node.end).replace(/[^\r\n]/g, " ")]);
    }

    function replace(text, offset, replacements) {
        for (const [start, end, replacement] of replacements.sort(([left], [right]) => right - left)) {
            text = text.slice(0, start - offset) + replacement + text.slice(end - offset);
        }
        return text;
    }

    return { changes, preserveLines, change, erase, replace };
}
