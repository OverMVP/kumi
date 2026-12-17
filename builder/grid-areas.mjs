// Store the bounding boxes on the parent. A child class can be reused by layouts
// with different area definitions, including a different number of rows.
const identifier = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

export function areaName(source) {
    if (identifier.test(source) && !["auto", "span", "none", "__proto__"].includes(source)) return source;
}

export function gridAreas(source) {
    const slots = Object.create(null);
    const line = /\s*(?:"([^"]+)"|'([^']+)')/y;
    let columns = 0, rows = 0;
    const counts = new Map();
    for (let at = 0; at < source.length;) {
        const match = line.exec(source);
        if (!match || ++rows > 1024) return;
        at = line.lastIndex;
        const cells = (match[1] ?? match[2]).trim().split(/\s+/);
        if (cells.length > 1024 || columns && cells.length !== columns) return;
        columns = cells.length;
        for (const [index, name] of cells.entries()) {
            if (/^\.+$/.test(name)) continue;
            if (!areaName(name)) return;
            const slot = slots[name] ??= { column: index, row: rows - 1, span: 1, rowSpan: 1 };
            if (index < slot.column) return;
            slot.span = Math.max(slot.span, index + 1 - slot.column);
            slot.rowSpan = rows - slot.row;
            counts.set(name, (counts.get(name) ?? 0) + 1);
        }
    }
    for (const [name, count] of counts) {
        const slot = slots[name];
        if (slot.span * slot.rowSpan !== count) return;
    }
    if (rows) return { columns, rows, slots };
}
