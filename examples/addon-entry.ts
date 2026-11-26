import { Inject, Injectable, Module, ModuleType, moduleScope, type RuntimeScope } from "@kumi/core";
import { api, startAddon } from "@kumi/wow";

@Injectable()
class SessionService {
    readonly startedAt = api.GetTime();

    constructor(@Inject(moduleScope) private readonly scope: RuntimeScope) {}

    isActive() { return this.scope.isActive(); }
}

const metadata = {
    id: "example/addon",
    providers: [SessionService],
    exports: { session: SessionService },
} as const;

@Module(metadata)
class AppModule extends ModuleType<typeof metadata> {}

export const addon = startAddon(AppModule);
if (!addon.ok) api.geterrorhandler()(addon.reason);
