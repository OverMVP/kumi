import type { UIElement } from "../src/elements";
import { fail, ok } from "@kumi/core";
import { ownedArray, ownedMap } from "../src/owned-collections";
import { collectRoutes, renderRoute, type RouteLayoutProps } from "./routes";

export type { RegisteredPath } from "@kumi/core";
export type { RouteContext, RouteLayoutProps } from "./routes";
export { useNavigation, withNavigation, type Navigation } from "./navigation";
export { Link, type LinkProps } from "./link";
export { RouterView, onActivated, onDeactivated, type RoutePage, type RouterHost } from "./router-view";
export { Suspense, type SuspenseProps } from "./suspense";

type PageFactory<Context> = (this: void, context: Context) => UIElement;
/** A page file: its default export renders the page. `title` and `order` describe its tab. */
type PageModule = { default: PageFactory<never> | { render: PageFactory<never> }; title?: string; order?: number };
type ContextReader<Definition> = Definition extends PageFactory<infer Context> ? PageFactory<Context>
    : Definition extends { render: PageFactory<infer Context> } ? PageFactory<Context> : never;
type PageContext<Page extends PageModule> = ContextReader<Page["default"]> extends PageFactory<infer Context> ? Context : never;
type Layout<Context> = (this: void, props: RouteLayoutProps<Context>) => UIElement;

export function createRouter<Page extends PageModule, Path extends string = string>(files: {
    pages: Record<string, Page>;
    layouts: Record<string, Layout<PageContext<Page>>>;
    paths?: readonly Path[];
}) {
    const registry = collectRoutes(files);
    if (!registry.ok) return registry;
    const routes = ownedMap<Path, NonNullable<ReturnType<typeof registry.value.get>>>();
    const pages = ownedArray<{ readonly path: Path; readonly title?: string; readonly order?: number }>();
    const paths = files.paths ?? Array.from(registry.value.keys()) as Path[];
    for (const path of paths) {
        const route = registry.value.get(path);
        if (!route || routes.has(path)) return fail(`Invalid generated route: ${path}`);
        routes.set(path, route);
        pages.push({ path, title: route.page.title, order: route.page.order });
    }
    if (routes.size !== registry.value.size) return fail("Generated routes are missing paths");

    return ok({
        entries: () => routes.entries(),
        /** The file routes with the `title` and `order` their page files export. */
        pages,
        match: (path: string) => routes.get(path as Path),
        has: (path: string): path is Path => routes.has(path as Path),
        render(this: void, path: Path, context: PageContext<Page>) {
            const route = routes.get(path);
            if (!route) return;
            const definition = route.page.default;
            const page = (typeof definition === "function" ? definition : definition.render) as PageFactory<PageContext<Page>>;
            return renderRoute(page, route.layouts, context);
        },
    });
}
