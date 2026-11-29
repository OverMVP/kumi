import { Module, ModuleType } from "@kumi/core";
import { usePlaytimeStore } from "./model/playtime.store";
import { PlaytimeService } from "./services/playtime.service";
import { PlaytimeBadge } from "./ui/PlaytimeBadge";
import { PlaytimePage } from "./widgets/PlaytimePage";

// A plugin: kumi.config.ts lists this module under plugins, so it builds as its own addon.
@Module({
    id: "playtime",
    providers: [PlaytimeService],
    stores: [usePlaytimeStore],
    extensions: { "hud.footer": PlaytimeBadge },
    pages: [{ path: "/playtime", title: "Playtime", component: PlaytimePage, order: 20 }],
    exports: {},
})
export class PlaytimeModule extends ModuleType {}
