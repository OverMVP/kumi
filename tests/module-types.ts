import { createModuleContainer, defineModule, moduleInput } from "../src";

const Host = moduleInput<{ now(this: void): number }>("tests/host");
const Clock = defineModule({
    id: "tests/clock",
    imports: () => ({ host: Host }),
    providers: ({ services }) => ({ now: services.host.now, internalOffset: 5 }),
    exports: ({ now }) => ({ now }),
});

const Timer = defineModule({
    id: "tests/timer",
    imports: () => ({ clock: Clock }),
    providers: ({ services }) => {
        // @ts-expect-error Private providers are outside the imported module's public API.
        const offset: undefined = services.clock.internalOffset;
        // @ts-expect-error Transitive imports require an explicit re-export or direct import.
        const host: undefined = services.host;
        return { remaining: (end: number) => end - services.clock.now(), offset, host };
    },
    exports: ({ remaining }) => ({ remaining }),
});

const modules = createModuleContainer();
modules.bind(Host, { now: () => 0 });
// @ts-expect-error Host inputs are checked against the token's service type.
modules.bind(Host, { now: () => "now" });
const timer = modules.resolve(Timer);
if (timer.ok) {
    timer.value.remaining(10);
    // @ts-expect-error Public exports are read-only.
    timer.value.remaining = () => 0;
}
