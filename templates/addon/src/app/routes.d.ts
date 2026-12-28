import type { RoutePath } from "@kumi/routes/paths";
import "@kumi/core";

declare module "@kumi/core" {
    interface RouteRegistry {
        files: RoutePath;
        plugins: "/playtime";
    }
}
