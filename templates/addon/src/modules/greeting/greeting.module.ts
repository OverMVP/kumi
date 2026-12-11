import { Module, ModuleType, type ModuleMetadata } from "@kumi/core";
import { useGreetingStore } from "./model/greeting.store";
import { GreetingService } from "./services/greeting.service";
import { GreetingHud } from "./widgets/GreetingHud";

// The module file is the feature's public API: what it provides, owns, shows and exports.
export { useGreetingStore } from "./model/greeting.store";
export { GreetingOverview } from "./widgets/GreetingOverview";
export { GreetingSettings } from "./widgets/GreetingSettings";

const metadata = {
    id: "greeting",
    providers: [GreetingService],
    stores: [useGreetingStore],
    views: [GreetingHud],
    exports: { greeting: GreetingService },
} as const satisfies ModuleMetadata;

@Module(metadata)
export class GreetingModule extends ModuleType<typeof metadata> {}
