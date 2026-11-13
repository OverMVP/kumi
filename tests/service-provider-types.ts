import { createModuleContainer, defineModule, moduleInput, provide, serviceToken } from "../src";

const Source = serviceToken<{ read(): number }>("source");
const PrivateOffset = serviceToken<{ amount: number }>("private offset");
const Clock = serviceToken<{ seconds(): number }>("clock");

const ClockModule = defineModule({
    id: "tests/providers/clock",
    imports: () => ({}),
    providers: () => [
        provide(Source, { useValue: { read: () => 120 } }),
        provide(PrivateOffset, { useValue: { amount: 5 } }),
        provide(Clock, {
            inject: [Source, PrivateOffset],
            useFactory: (source, offset) => ({ seconds: () => source.read() + offset.amount }),
        }),
    ],
    exports: { clock: Clock },
});

const Timer = serviceToken<{ endsAt(duration: number): number }>("timer");
const TimerModule = defineModule({
    id: "tests/providers/timer",
    imports: () => ({ time: ClockModule }),
    providers: ({ services }) => [
        provide(Timer, {
            inject: [],
            useFactory: () => ({
                endsAt: duration => duration + services.time.clock.seconds(),
            }),
        }),
    ],
    exports: { timer: Timer },
});

const result = createModuleContainer().resolve(TimerModule);
if (result.ok) {
    const endsAt: number = result.value.timer.endsAt(10);
    // @ts-expect-error Imports are private unless explicitly exported.
    const time = result.value.time;
}

const clock = createModuleContainer().resolve(ClockModule);
if (clock.ok) {
    // @ts-expect-error A local provider is invisible unless exported.
    const offset = clock.value.privateOffset;
}

// @ts-expect-error A value provider must match its token's service contract.
provide(PrivateOffset, { useValue: { amount: "5" } });

const LegacyInput = moduleInput<{ now(): number }>("tests/providers/legacy");
// @ts-expect-error Service modules import other modules. Host inputs are local value providers.
defineModule({
    id: "tests/providers/invalid",
    imports: () => ({ host: LegacyInput }),
    providers: () => [],
    exports: { timer: Timer },
});
