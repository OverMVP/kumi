import type { RuntimeScope } from "../src/runtime";
import type { UIElement } from "../src/elements";
import type { ModuleContext } from "../src/module";
import { ownedMap, type OwnedMap } from "../src/owned-collections";
import { fail, ok, type Result } from "@kumi/core";

export interface RouteContext<Services extends object, Path extends string = string> extends ModuleContext<Services> {
    path: Path;
    scope: RuntimeScope;
    navigate: (this: void, path: Path) => void;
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

type PageFactory<Context> = (this: void, context: Context) => UIElement;
type LayoutFactory<Context> = (this: void, props: RouteLayoutProps<Context>) => UIElement;

export function renderRoute<Context>(page: PageFactory<Context>, layouts: readonly LayoutFactory<Context>[], context: Context) {
    let children = page(context);
    for (let index = layouts.length - 1; index >= 0; index--) {
        children = layouts[index]({ context, children });
    }
    return children;
}

type Routes<Page, Layout> = OwnedMap<string, { page: Page; layouts: Layout[] }>;

export function collectRoutes<Page, Layout>(files: Files<Page, Layout>): Result<Routes<Page, Layout>> {
    const routes: Routes<Page, Layout> = ownedMap();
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
