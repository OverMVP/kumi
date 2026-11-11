import type { RuntimeScope } from "./runtime";
import type { UIElement } from "./elements";
import type { ModuleContext } from "./module";
import { fail, ok, type Result } from "./result";

export interface RouteContext<Services extends object> extends ModuleContext<Services> {
    path: string;
    scope: RuntimeScope;
    navigate: (this: void, path: string) => void;
    t: (this: void, key: string) => string;
}

type Files<Page, Layout> = {
    pages: Record<string, Page>;
    layouts: Record<string, Layout>;
};

export interface RouteLayoutProps<Context> {
    context: Context;
    children: UIElement;
}

type Routes<Page, Layout> = Map<string, { page: Page; layouts: Layout[] }>;

export function collectRoutes<Page, Layout>(files: Files<Page, Layout>): Result<Routes<Page, Layout>> {
    const routes: Routes<Page, Layout> = new Map();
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
        if (routes.has(path)) return fail(`Duplicate route ${path} from ${file}`);
        routes.set(path, { page, layouts });
    }
    return ok(routes);
}
