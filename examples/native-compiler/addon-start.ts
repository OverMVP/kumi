import { defineModule, moduleScope } from "../../src/module";
import { serviceToken } from "../../src/providers";
import type { RuntimeScope } from "../../src/runtime";
import { startAddon, type AddonStartOptions } from "../../wow/start-addon";

export function launch(make: (this: void) => object, cleanup: (this: void) => void, options?: AddonStartOptions) {
    const startup = serviceToken<object>("startup witness");
    const descriptor = defineModule({ id: "standalone/startup", providers: [{
        provide: startup,
        inject: [moduleScope],
        useFactory: (scope: RuntimeScope) => {
            scope.onDispose(cleanup);
            return make();
        },
    }], exports: { startup } });
    return startAddon(descriptor, options);
}
