import { Module, ModuleType } from "@kumi/core";
import { router } from "@kumi/routes";
import { GreetingModule } from "../modules/greeting/greeting.module";
import { useCommands } from "./commands.store";
import { AppWindow } from "./layout/AppWindow";

// The root module: the core features, the addon window and app-wide stores.
@Module({
    id: "app",
    imports: [GreetingModule],
    providers: [],
    stores: [useCommands],
    window: { routes: router, layout: AppWindow, width: 460, height: 360, start: "/home" },
    exports: {},
})
export class AppModule extends ModuleType {}
