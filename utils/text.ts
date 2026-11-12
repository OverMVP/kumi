export function replaceFirst(this: void, text: string, search: string, replacement: string): string {
    if (search === "") return replacement + text;
    const start = text.indexOf(search);
    if (start < 0) return text;
    return text.slice(0, start) + replacement + text.slice(start + search.length);
}
