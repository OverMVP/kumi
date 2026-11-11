import type { RuntimeScope } from "./runtime";

export interface RouteContext<Services extends object> {
    path: string;
    scope: RuntimeScope;
    services: Services;
    navigate: (this: void, path: string) => void;
    t: (this: void, key: string) => string;
}

type Files<Page, Layout> = {
    pages: Record<string, Page>;
    layouts: Record<string, Layout>;
};

export function collectRoutes<Page, Layout>(files: Files<Page, Layout>) {
    const routes = new Map<string, { page: Page; layouts: Layout[] }>();
    for (const [file, page] of Object.entries(files.pages)) {
        const dirs = (file.startsWith("./") ? file.slice(2) : file).split("/");
        dirs.pop();
        const layouts: Layout[] = [];
        const segments: string[] = [];
        let folder = ".";
        function addLayout() {
            const layout = files.layouts[`${folder}/layout.tsx`];
            if (layout !== undefined) layouts.push(layout);
        }
        addLayout();
        for (const dir of dirs) {
            folder += `/${dir}`;
            if (dir.startsWith("(") && dir.endsWith(")")) {
                addLayout();
                continue;
            }
            segments.push(dir);
            addLayout();
        }
        const path = `/${segments.join("/")}`;
        if (routes.has(path)) throw new Error(`Duplicate route ${path} from ${file}`);
        routes.set(path, { page, layouts });
    }
    return routes;
}
